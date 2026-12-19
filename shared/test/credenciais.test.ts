import { describe, expect, test } from 'bun:test';
import { chamadaAutenticada, createCredenciaisClient, CredencialIndisponivelError } from '../src/credenciais';
import { IntegrationError } from '../src/errors';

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
const expiraEm = (ms: number) => new Date(Date.now() + ms).toISOString();
const cfg = { url: 'http://credenciais:3101', token: 'segredo' };

describe('createCredenciaisClient', () => {
    test('pede o token com o CREDENCIAIS_TOKEN e reaproveita até expirar', async () => {
        const { fn, calls } = fakeFetch(() =>
            ok({ access_token: 'g1', expira_em: expiraEm(3_600_000), escopos: ['a'] }),
        );
        const cred = createCredenciaisClient(cfg, fn);
        expect(await cred.token('google')).toEqual({ token: 'g1', escopos: ['a'] });
        await cred.token('google');
        expect(calls).toHaveLength(1);
        expect(calls[0]!.url).toBe('http://credenciais:3101/v1/google/token');
        expect(new Headers(calls[0]!.init!.headers).get('authorization')).toBe('Bearer segredo');
        await cred.token('google', { renovar: true });
        expect(calls[1]!.url).toBe('http://credenciais:3101/v1/google/token?renovar=1');
    });

    test('o cache é por provedor', async () => {
        const { fn, calls } = fakeFetch(() => ok({ access_token: 't', expira_em: expiraEm(3_600_000) }));
        const cred = createCredenciaisClient(cfg, fn);
        await cred.token('google');
        await cred.token('zoom');
        expect(calls.map((c) => c.url)).toEqual([
            'http://credenciais:3101/v1/google/token',
            'http://credenciais:3101/v1/zoom/token',
        ]);
    });

    test('token perto de expirar (< 60 s) é renovado', async () => {
        const { fn, calls } = fakeFetch(() => ok({ access_token: 't', expira_em: expiraEm(30_000) }));
        const cred = createCredenciaisClient(cfg, fn);
        await cred.token('zoom');
        await cred.token('zoom');
        expect(calls).toHaveLength(2);
    });

    test('conta não conectada (503) vira CredencialIndisponivelError', async () => {
        const { fn } = fakeFetch(
            () =>
                new Response(JSON.stringify({ erro: 'NAO_CONECTADO', mensagem: 'Conta Google ainda não conectada.' }), {
                    status: 503,
                }),
        );
        const err = await createCredenciaisClient(cfg, fn)
            .token('google')
            .catch((e) => e);
        expect(err).toBeInstanceOf(CredencialIndisponivelError);
        expect(err.codigo).toBe('NAO_CONECTADO');
        expect(err.provedor).toBe('google');
    });

    test('401 indica CREDENCIAIS_TOKEN recusado', async () => {
        const { fn } = fakeFetch(() => new Response('{}', { status: 401 }));
        const err = await createCredenciaisClient(cfg, fn)
            .token('google')
            .catch((e) => e);
        expect(err).toBeInstanceOf(IntegrationError);
        expect(err.message).toContain('CREDENCIAIS_TOKEN recusado');
        expect(err.status).toBe(401);
    });

    test('gerenciador fora do ar vira IntegrationError', async () => {
        const fn = async () => {
            throw new Error('ECONNREFUSED');
        };
        const err = await createCredenciaisClient(cfg, fn)
            .token('zoom')
            .catch((e) => e);
        expect(err).toBeInstanceOf(IntegrationError);
        expect(err.message).toContain('inacessível');
    });
});

describe('chamadaAutenticada', () => {
    const novoCliente = () => {
        let n = 0;
        const { fn } = fakeFetch(() => ok({ access_token: `g${++n}`, expira_em: expiraEm(3_600_000) }));
        return createCredenciaisClient(cfg, fn);
    };

    test('401 da API pede token novo e repete uma vez', async () => {
        const usados: string[] = [];
        const res = await chamadaAutenticada(
            novoCliente(),
            'google',
        )(async (t) => {
            usados.push(t);
            if (usados.length === 1) throw new IntegrationError('google-sheets', 'HTTP 401', 401);
            return ok({});
        });
        expect(res.status).toBe(200);
        expect(usados).toEqual(['g1', 'g2']);
    });

    test('só tenta de novo uma vez', async () => {
        let chamadas = 0;
        const falha = chamadaAutenticada(
            novoCliente(),
            'google',
        )(async () => {
            chamadas++;
            throw new IntegrationError('google-sheets', 'HTTP 401', 401);
        });
        await expect(falha).rejects.toBeInstanceOf(IntegrationError);
        expect(chamadas).toBe(2);
    });

    test('outros erros não são repetidos', async () => {
        let chamadas = 0;
        const falha = chamadaAutenticada(
            novoCliente(),
            'google',
        )(async () => {
            chamadas++;
            throw new IntegrationError('google-sheets', 'HTTP 500', 500);
        });
        await expect(falha).rejects.toThrow('HTTP 500');
        expect(chamadas).toBe(1);
    });

    test('401 do próprio gerenciador não é repetido', async () => {
        const { fn, calls } = fakeFetch(() => new Response('{}', { status: 401 }));
        const cred = createCredenciaisClient(cfg, fn);
        await expect(chamadaAutenticada(cred, 'google')(async () => ok({}))).rejects.toThrow('CREDENCIAIS_TOKEN');
        expect(calls).toHaveLength(1);
    });
});
