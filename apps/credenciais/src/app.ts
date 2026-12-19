import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { descrever, IntegrationError } from '@comunidade/shared/errors';
import type { Monitor } from './estado';
import type { GoogleOAuthClient } from './googleOAuth';
import { GoogleAuthorizationRevokedError, type TokenProvider } from './tokens';
import { paginaMensagem, paginaStatus, VOLTAR } from './views';

const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });

function html(status: number, page: string, setCookie?: string): Response {
    const headers = new Headers({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
            "default-src 'none'; form-action 'self' https://accounts.google.com; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
    });
    if (setCookie) headers.set('Set-Cookie', setCookie);
    return new Response(page, { status, headers });
}

/** Comparação de tokens em tempo constante (só o tamanho pode vazar, o que não ajuda a adivinhar o segredo). */
export const tokensIguais = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
};

const STATE_VALIDADE_MS = 10 * 60 * 1000;

/**
 * `state` do OAuth: `nonce.expiraEm.assinatura`, assinado (HMAC) com o token de admin. Só o servidor consegue emitir um
 * state válido — e isso exige o token de admin —, então um atacante não consegue forjar um par state/cookie próprio para
 * injetar a conta Google dele no callback.
 */
const assinar = (adminToken: string, corpo: string) =>
    createHmac('sha256', `oauth-state:${adminToken}`).update(corpo).digest('base64url');

export function criarState(adminToken: string, agora = Date.now()): string {
    const corpo = `${randomBytes(24).toString('base64url')}.${agora + STATE_VALIDADE_MS}`;
    return `${corpo}.${assinar(adminToken, corpo)}`;
}

/** Devolve o nonce se o state foi emitido por nós e não expirou; senão `undefined`. */
export function validarState(adminToken: string, state: string, agora = Date.now()): string | undefined {
    const partes = state.split('.');
    if (partes.length !== 3) return undefined;
    const [nonce, expira, assinatura] = partes as [string, string, string];
    if (!tokensIguais(assinatura, assinar(adminToken, `${nonce}.${expira}`))) return undefined;
    return Number(expira) > agora ? nonce : undefined;
}

function readCookie(cookieHeader: string, name: string): string | undefined {
    for (const part of cookieHeader.split(';')) {
        const separator = part.indexOf('=');
        if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
        try {
            return decodeURIComponent(part.slice(separator + 1).trim());
        } catch {
            return undefined;
        }
    }
    return undefined;
}

/** Página pública (pelo túnel): status das contas e login do Google. */
export function createPublicHandler(opts: {
    adminToken: string;
    googleOAuth: GoogleOAuthClient;
    monitor: Monitor;
    /** Chamado depois que uma conta Google nova é salva (descarta o access token em cache). */
    onGoogleConnected?: () => void;
}) {
    const statesUsados = new Map<string, number>(); // nonce -> expiração (uso único)
    const clearStateCookie = 'google_oauth_state=; Path=/auth/google/callback; HttpOnly; SameSite=Lax; Max-Age=0';
    const statusAtual = async () => {
        const s = opts.monitor.status();
        return s.pronto ? s : opts.monitor.refresh();
    };

    return async function handlePublic(req: Request): Promise<Response> {
        const url = new URL(req.url);

        if (url.pathname === '/health') return json(200, { status: 'ok' });

        if (url.pathname === '/' && req.method === 'GET') return html(200, paginaStatus(await statusAtual()));

        if (url.pathname === '/auth/google/start' && req.method === 'POST') {
            // Trocar a conta só é permitido enquanto ela não estiver funcionando.
            if ((await statusAtual()).google.estado === 'ok') {
                return html(
                    409,
                    paginaMensagem(
                        'info',
                        'Conta Google já conectada',
                        'Não é preciso conectar de novo enquanto a conta estiver funcionando.',
                        VOLTAR,
                    ),
                );
            }
            let setupToken: string;
            try {
                setupToken = String((await req.formData()).get('setup_token') ?? '');
            } catch {
                return html(
                    400,
                    paginaMensagem('erro', 'Formulário inválido', 'Envie o formulário da página inicial.', VOLTAR),
                );
            }
            if (!setupToken || !tokensIguais(setupToken, opts.adminToken)) {
                return html(
                    401,
                    paginaMensagem(
                        'erro',
                        'Token de administração inválido',
                        'Confira o CREDENCIAIS_ADMIN_TOKEN no .env do gerenciador.',
                        VOLTAR,
                    ),
                );
            }
            const state = criarState(opts.adminToken);
            const authorizationUrl = opts.googleOAuth.authorizationUrl(state);
            const secure = (new URL(authorizationUrl).searchParams.get('redirect_uri') ?? '').startsWith('https://');
            return new Response(null, {
                status: 302,
                headers: {
                    Location: authorizationUrl,
                    'Set-Cookie': `google_oauth_state=${state}; Path=/auth/google/callback; HttpOnly; SameSite=Lax; Max-Age=600${secure ? '; Secure' : ''}`,
                    'Cache-Control': 'no-store',
                },
            });
        }

        if (url.pathname === '/auth/google/callback' && req.method === 'GET') {
            const state = url.searchParams.get('state') ?? '';
            const cookieState = readCookie(req.headers.get('cookie') ?? '', 'google_oauth_state');
            const nonce = state ? validarState(opts.adminToken, state) : undefined;
            const agora = Date.now();
            for (const [usado, expira] of statesUsados) if (expira < agora) statesUsados.delete(usado);
            if (!nonce || statesUsados.has(nonce) || !cookieState || !tokensIguais(state, cookieState)) {
                return html(
                    400,
                    paginaMensagem(
                        'erro',
                        'Autorização inválida ou expirada',
                        'Comece a conexão de novo pela página inicial.',
                        VOLTAR,
                    ),
                    clearStateCookie,
                );
            }
            if (url.searchParams.has('error')) {
                return html(
                    400,
                    paginaMensagem('aviso', 'Autorização cancelada', 'A conta Google não foi conectada.', VOLTAR),
                    clearStateCookie,
                );
            }
            const code = url.searchParams.get('code');
            if (!code) {
                return html(
                    400,
                    paginaMensagem(
                        'erro',
                        'Autorização incompleta',
                        'O Google não retornou um código de autorização.',
                        VOLTAR,
                    ),
                    clearStateCookie,
                );
            }
            // Só troca a conta enquanto ela não estiver funcionando (mesma regra do início do login).
            if ((await statusAtual()).google.estado === 'ok') {
                return html(
                    409,
                    paginaMensagem(
                        'info',
                        'Conta Google já conectada',
                        'Não é preciso conectar de novo enquanto a conta estiver funcionando.',
                        VOLTAR,
                    ),
                    clearStateCookie,
                );
            }
            statesUsados.set(nonce, agora + STATE_VALIDADE_MS);
            try {
                await opts.googleOAuth.exchangeCode(code);
            } catch (error) {
                console.error(`Falha ao concluir a autorização do Google: ${descrever(error)}`);
                return html(
                    502,
                    paginaMensagem(
                        'erro',
                        'Não foi possível concluir a autorização',
                        'Verifique os logs do serviço e tente novamente.',
                        VOLTAR,
                    ),
                    clearStateCookie,
                );
            }
            opts.onGoogleConnected?.();
            return html(200, paginaStatus(await opts.monitor.refresh()), clearStateCookie);
        }

        return html(404, paginaMensagem('erro', 'Página não encontrada', 'Volte para a página inicial.', VOLTAR));
    };
}

/**
 * API interna (rede do Compose, fora do túnel) que entrega access tokens às automações.
 *
 *   GET /v1/status              → status das contas
 *   GET /v1/google/token        → { access_token, expira_em, escopos }
 *   GET /v1/zoom/token          → idem
 *   ?renovar=1                  → força um token novo (ex.: a API recusou o anterior)
 */
export function createApiHandler(opts: {
    apiToken: string;
    monitor: Monitor;
    google: TokenProvider;
    zoom: TokenProvider;
    temRefreshToken: () => Promise<boolean>;
    logger?: Pick<Console, 'error' | 'warn'>;
}) {
    const log = opts.logger ?? console;

    const entregar = async (provedor: 'google' | 'zoom', renovar: boolean) => {
        if (provedor === 'google' && !(await opts.temRefreshToken())) {
            return json(503, {
                erro: 'NAO_CONECTADO',
                mensagem: 'Conta Google ainda não conectada no gerenciador de credenciais.',
            });
        }
        try {
            const t = await (provedor === 'google' ? opts.google : opts.zoom).get({ renovar });
            return json(200, {
                access_token: t.token,
                expira_em: new Date(t.expiraEm).toISOString(),
                escopos: t.escopos,
            });
        } catch (err) {
            if (err instanceof GoogleAuthorizationRevokedError) {
                return json(503, {
                    erro: 'NAO_CONECTADO',
                    mensagem: 'A autorização do Google expirou ou foi revogada; reconecte a conta.',
                });
            }
            log.error(`${provedor}: falha ao gerar access token: ${descrever(err)}`);
            const recusado = err instanceof IntegrationError && !!err.status && err.status < 500;
            return json(recusado ? 503 : 502, {
                erro: recusado ? 'CREDENCIAIS_RECUSADAS' : 'PROVEDOR_INDISPONIVEL',
                mensagem: recusado
                    ? `O ${provedor === 'google' ? 'Google' : 'Zoom'} recusou as credenciais configuradas.`
                    : `Não foi possível falar com o ${provedor === 'google' ? 'Google' : 'Zoom'}.`,
            });
        }
    };

    return async function handleApi(req: Request): Promise<Response> {
        const url = new URL(req.url);
        if (url.pathname === '/health') return json(200, { status: 'ok' });

        const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
        if (!bearer || !tokensIguais(bearer, opts.apiToken)) {
            return json(401, { erro: 'TOKEN_INVALIDO', mensagem: 'Token inválido' });
        }
        if (req.method !== 'GET') return json(405, { erro: 'METODO_NAO_PERMITIDO', mensagem: 'Use GET.' });

        const renovar = url.searchParams.get('renovar') === '1';
        switch (url.pathname) {
            case '/v1/status': {
                const s = opts.monitor.status();
                return json(200, s.pronto ? s : await opts.monitor.refresh());
            }
            case '/v1/google/token':
                return entregar('google', renovar);
            case '/v1/zoom/token':
                return entregar('zoom', renovar);
            default:
                return json(404, { erro: 'NAO_ENCONTRADO', mensagem: 'Rota inexistente.' });
        }
    };
}
