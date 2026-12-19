import { describe, expect, mock, test } from 'bun:test';
import { createApiHandler, createPublicHandler, criarState, validarState } from '../src/app';
import { createMonitor } from '../src/estado';
import type { GoogleOAuthClient } from '../src/googleOAuth';
import { IntegrationError } from '@comunidade/shared/errors';
import {
    createGoogleTokenProvider,
    createZoomTokenProvider,
    GoogleAuthorizationRevokedError,
    type AccessToken,
    type TokenProvider,
} from '../src/tokens';

type Call = { url: string; init?: RequestInit };
const fakeFetch = (responder: (c: Call) => Response) => {
    const calls: Call[] = [];
    const fn = async (url: string | URL | Request, init?: RequestInit) => {
        const call = { url: String(url), init };
        calls.push(call);
        return responder(call);
    };
    return { fn, calls };
};
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

const CALENDAR = 'https://www.googleapis.com/auth/calendar.events';
const SHEETS = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const GMAIL = 'https://www.googleapis.com/auth/gmail.send';
const ADMIN = 'token-admin-com-tamanho-ok';
const API = 'token-api-com-tamanho-ok-123';
const silencioso = { error: () => {}, warn: () => {}, info: () => {} };

describe('tokens', () => {
    test('Google: renova com o refresh token, guarda a rotação e reaproveita o cache', async () => {
        const { fn, calls } = fakeFetch(() =>
            ok({ access_token: 'tk', expires_in: 3600, refresh_token: 'novo', scope: `${CALENDAR} ${SHEETS}` }),
        );
        const salvos: string[] = [];
        const google = createGoogleTokenProvider(
            {
                clientId: 'c',
                clientSecret: 's',
                refreshToken: async () => 'antigo',
                onRefreshToken: async (t) => void salvos.push(t),
            },
            fn,
        );
        const t = await google.get();
        expect(t).toMatchObject({ token: 'tk', escopos: [CALENDAR, SHEETS] });
        expect(Object.fromEntries(new URLSearchParams(String(calls[0]!.init!.body)))).toMatchObject({
            grant_type: 'refresh_token',
            refresh_token: 'antigo',
        });
        expect(salvos).toEqual(['novo']);
        await google.get();
        expect(calls).toHaveLength(1);
        await google.get({ renovar: true });
        expect(calls).toHaveLength(2);
    });

    test('Google: invalid_grant vira GoogleAuthorizationRevokedError e avisa', async () => {
        const { fn } = fakeFetch(() => new Response('{"error":"invalid_grant"}', { status: 400 }));
        let revogado = 0;
        const google = createGoogleTokenProvider(
            {
                clientId: 'c',
                clientSecret: 's',
                refreshToken: async () => 'r',
                onAuthorizationRevoked: () => revogado++,
            },
            fn,
        );
        await expect(google.get()).rejects.toBeInstanceOf(GoogleAuthorizationRevokedError);
        expect(revogado).toBe(1);
    });

    test('Zoom: account_credentials com Basic auth e escopos do token', async () => {
        const { fn, calls } = fakeFetch(() =>
            ok({ access_token: 'z', expires_in: 3600, scope: 'meeting:write:meeting:admin' }),
        );
        const zoom = createZoomTokenProvider({ accountId: 'acc', clientId: 'id', clientSecret: 'sec' }, fn);
        expect((await zoom.get()).escopos).toEqual(['meeting:write:meeting:admin']);
        expect(calls[0]!.url).toContain('grant_type=account_credentials&account_id=acc');
        expect(new Headers(calls[0]!.init!.headers).get('authorization')).toBe(`Basic ${btoa('id:sec')}`);
    });
});

const provider = (impl: () => Promise<AccessToken>): TokenProvider & { get: ReturnType<typeof mock> } => ({
    get: mock(impl),
    invalidate: () => {},
});
const token = (escopos: string[]): AccessToken => ({ token: 'tk', expiraEm: Date.now() + 3_600_000, escopos });

describe('monitor', () => {
    test('Google sem algum escopo exigido fica pendente (pede reconexão)', async () => {
        const monitor = createMonitor({
            google: provider(async () => token([CALENDAR])),
            zoom: provider(async () => token([])),
            temRefreshToken: async () => true,
            escoposGoogle: [CALENDAR, SHEETS, GMAIL],
            logger: silencioso,
        });
        const s = await monitor.refresh();
        expect(s.pronto).toBe(false);
        expect(s.google.estado).toBe('pendente');
        expect(s.google.mensagem).toContain('leitura de planilhas');
        expect(s.zoom.estado).toBe('ok');
    });

    test('escopos mais amplos atendem aos exigidos', async () => {
        const G = 'https://www.googleapis.com/auth/';
        const monitor = createMonitor({
            google: provider(async () => token([`${G}calendar`, `${G}spreadsheets`, `${G}gmail.modify`])),
            zoom: provider(async () => token([])),
            temRefreshToken: async () => true,
            escoposGoogle: [CALENDAR, SHEETS, GMAIL],
            logger: silencioso,
        });
        expect((await monitor.refresh()).google.estado).toBe('ok');
    });

    test('Zoom com credenciais recusadas fica em erro', async () => {
        const monitor = createMonitor({
            google: provider(async () => token([CALENDAR])),
            zoom: provider(async () => {
                throw new IntegrationError('zoom', 'HTTP 400', 400, 'invalid_client');
            }),
            temRefreshToken: async () => true,
            escoposGoogle: [CALENDAR],
            logger: silencioso,
        });
        const s = await monitor.refresh();
        expect(s).toMatchObject({ pronto: false, google: { estado: 'ok' }, zoom: { estado: 'erro' } });
    });
});

const setup = (over: { conectado?: boolean; escopos?: string[] } = {}) => {
    const estado = { conectado: over.conectado ?? false, escopos: over.escopos ?? [CALENDAR, SHEETS, GMAIL] };
    const googleOAuth: GoogleOAuthClient = {
        authorizationUrl: (s) =>
            `https://accounts.google.com/o/oauth2/v2/auth?state=${s}&redirect_uri=https%3A%2F%2Fcred.example.com%2Fauth%2Fgoogle%2Fcallback`,
        hasRefreshToken: mock(async () => estado.conectado),
        getRefreshToken: mock(async () => 'refresh'),
        exchangeCode: mock(async () => {
            estado.conectado = true;
        }),
        storeRefreshToken: mock(async () => {}),
    };
    const google = provider(async () => token(estado.escopos));
    const zoom = provider(async () => token(['meeting:write:meeting:admin']));
    const monitor = createMonitor({
        google,
        zoom,
        temRefreshToken: () => googleOAuth.hasRefreshToken(),
        escoposGoogle: [CALENDAR, SHEETS, GMAIL],
        logger: silencioso,
    });
    const publico = createPublicHandler({ adminToken: ADMIN, googleOAuth, monitor });
    const api = createApiHandler({
        apiToken: API,
        monitor,
        google,
        zoom,
        temRefreshToken: () => googleOAuth.hasRefreshToken(),
        logger: silencioso,
    });
    return { estado, googleOAuth, google, monitor, publico, api };
};

const iniciarLogin = (publico: (r: Request) => Promise<Response>, setupToken = ADMIN) =>
    publico(
        new Request('https://cred.example.com/auth/google/start', {
            method: 'POST',
            body: new URLSearchParams({ setup_token: setupToken }),
        }),
    );

describe('página pública', () => {
    test('login do Google protegido pelo token de admin e pelo state', async () => {
        const { googleOAuth, publico } = setup();
        expect(await (await publico(new Request('https://cred.example.com/'))).text()).toContain(
            'Conectar conta Google',
        );
        expect((await iniciarLogin(publico, 'errado')).status).toBe(401);

        const started = await iniciarLogin(publico);
        expect(started.status).toBe(302);
        expect(started.headers.get('set-cookie')).toContain('Secure');
        const state = new URL(started.headers.get('location')!).searchParams.get('state')!;
        const cookie = started.headers.get('set-cookie')!.split(';')[0]!;

        const ruim = await publico(
            new Request('https://cred.example.com/auth/google/callback?code=c&state=outro', {
                headers: { Cookie: cookie },
            }),
        );
        expect(ruim.status).toBe(400);
        expect(googleOAuth.exchangeCode).not.toHaveBeenCalled();

        const cb = await publico(
            new Request(`https://cred.example.com/auth/google/callback?code=codigo&state=${state}`, {
                headers: { Cookie: cookie },
            }),
        );
        expect(cb.status).toBe(200);
        expect(await cb.text()).toContain('Tudo conectado');
        expect(googleOAuth.exchangeCode).toHaveBeenCalledWith('codigo');
        expect((await iniciarLogin(publico)).status).toBe(409);
    });

    test('rejeita state forjado mesmo com cookie igual (conta do atacante)', async () => {
        const { googleOAuth, publico } = setup();
        for (const forjado of ['abc', 'abc.9999999999999.assinatura', criarState('outro-token-de-admin-qualquer')]) {
            const res = await publico(
                new Request(`https://cred.example.com/auth/google/callback?code=do-atacante&state=${forjado}`, {
                    headers: { Cookie: `google_oauth_state=${forjado}` },
                }),
            );
            expect(res.status).toBe(400);
        }
        expect(googleOAuth.exchangeCode).not.toHaveBeenCalled();
    });

    test('state expirado ou já usado é recusado', async () => {
        expect(validarState(ADMIN, criarState(ADMIN, Date.now() - 11 * 60 * 1000))).toBeUndefined();
        expect(validarState(ADMIN, criarState(ADMIN))).toBeString();

        const { googleOAuth, publico } = setup();
        const started = await iniciarLogin(publico);
        const state = new URL(started.headers.get('location')!).searchParams.get('state')!;
        const headers = { Cookie: started.headers.get('set-cookie')!.split(';')[0]! };
        const callback = () =>
            publico(new Request(`https://cred.example.com/auth/google/callback?code=c&state=${state}`, { headers }));
        expect((await callback()).status).toBe(200);
        expect(googleOAuth.exchangeCode).toHaveBeenCalledTimes(1);
        expect((await callback()).status).not.toBe(200); // reuso
        expect(googleOAuth.exchangeCode).toHaveBeenCalledTimes(1);
    });

    test('callback não troca a conta enquanto ela está funcionando', async () => {
        const { googleOAuth, publico, estado } = setup();
        const started = await iniciarLogin(publico);
        const state = new URL(started.headers.get('location')!).searchParams.get('state')!;
        const headers = { Cookie: started.headers.get('set-cookie')!.split(';')[0]! };
        estado.conectado = true; // outra aba concluiu a conexão
        const res = await publico(
            new Request(`https://cred.example.com/auth/google/callback?code=c&state=${state}`, { headers }),
        );
        expect(res.status).toBe(409);
        expect(googleOAuth.exchangeCode).not.toHaveBeenCalled();
    });

    test('permite reconectar quando faltam escopos', async () => {
        const { publico } = setup({ conectado: true, escopos: [CALENDAR] });
        expect((await iniciarLogin(publico)).status).toBe(302);
    });
});

describe('API interna', () => {
    const get = (api: (r: Request) => Promise<Response>, path: string, auth = API) =>
        api(new Request(`http://credenciais:3101${path}`, { headers: { Authorization: `Bearer ${auth}` } }));

    test('exige o token da API', async () => {
        const { api } = setup({ conectado: true });
        expect((await get(api, '/v1/google/token', 'errado')).status).toBe(401);
    });

    test('entrega access tokens com escopos e expiração', async () => {
        const { api, google } = setup({ conectado: true });
        const res = await get(api, '/v1/google/token');
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ access_token: 'tk', escopos: [CALENDAR, SHEETS, GMAIL] });
        await get(api, '/v1/google/token?renovar=1');
        expect(google.get.mock.calls[1]![0]).toEqual({ renovar: true });
        expect((await get(api, '/v1/zoom/token')).status).toBe(200);
    });

    test('Google não conectado → 503 NAO_CONECTADO', async () => {
        const { api } = setup({ conectado: false });
        const res = await get(api, '/v1/google/token');
        expect(res.status).toBe(503);
        expect(await res.json()).toMatchObject({ erro: 'NAO_CONECTADO' });
    });

    test('status das contas', async () => {
        const { api } = setup({ conectado: true });
        expect(await (await get(api, '/v1/status')).json()).toMatchObject({
            pronto: true,
            google: { estado: 'ok' },
            zoom: { estado: 'ok' },
        });
    });
});
