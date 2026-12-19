import { z } from 'zod';
import { IntegrationError } from './errors';
import type { FetchFn } from './http';

// Cliente do gerenciador de credenciais (serviço `credenciais`). O mesmo arquivo existe em cada
// automação; os segredos do Google e do Zoom ficam só no gerenciador.

export type Provedor = 'google' | 'zoom';

export interface TokenAcesso {
    token: string;
    escopos: string[];
}

/** O gerenciador não tem a conta conectada (ou o provedor recusou as credenciais). */
export class CredencialIndisponivelError extends IntegrationError {
    constructor(
        readonly provedor: Provedor,
        readonly codigo: string,
        mensagem: string,
        status?: number,
    ) {
        super('credenciais', mensagem, status);
        this.name = 'CredencialIndisponivelError';
    }
}

const TokenResponse = z.object({
    access_token: z.string(),
    expira_em: z.string(),
    escopos: z.array(z.string()).default([]),
});
const ErroResponse = z.object({ erro: z.string(), mensagem: z.string() }).partial();

export interface CredenciaisClient {
    /** Access token do provedor; `renovar` pede um novo ao gerenciador (ex.: a API recusou o anterior). */
    token(provedor: Provedor, opts?: { renovar?: boolean }): Promise<TokenAcesso>;
}

export function createCredenciaisClient(
    cfg: { url: string; token: string },
    fetchImpl: FetchFn = fetch,
): CredenciaisClient {
    const cache = new Map<Provedor, { valor: TokenAcesso; expiraEm: number }>();

    return {
        async token(provedor, opts) {
            const atual = cache.get(provedor);
            if (!opts?.renovar && atual && atual.expiraEm - 60_000 > Date.now()) return atual.valor;

            const url = new URL(`/v1/${provedor}/token`, cfg.url);
            if (opts?.renovar) url.searchParams.set('renovar', '1');
            let res: Response;
            try {
                res = await fetchImpl(url.toString(), {
                    headers: { Authorization: `Bearer ${cfg.token}` },
                    signal: AbortSignal.timeout(15_000),
                });
            } catch (err) {
                throw new IntegrationError(
                    'credenciais',
                    `gerenciador de credenciais inacessível: ${(err as Error).message}`,
                );
            }
            if (!res.ok) {
                const corpo = ErroResponse.safeParse(await res.json().catch(() => ({})));
                const erro = corpo.success ? corpo.data : {};
                if (res.status === 503) {
                    throw new CredencialIndisponivelError(
                        provedor,
                        erro.erro ?? 'INDISPONIVEL',
                        erro.mensagem ?? 'credencial indisponível',
                        503,
                    );
                }
                throw new IntegrationError(
                    'credenciais',
                    res.status === 401 ? 'CREDENCIAIS_TOKEN recusado pelo gerenciador' : `HTTP ${res.status}`,
                    res.status,
                    erro.mensagem,
                );
            }
            const data = TokenResponse.parse(await res.json());
            const valor = { token: data.access_token, escopos: data.escopos };
            cache.set(provedor, { valor, expiraEm: Date.parse(data.expira_em) });
            return valor;
        },
    };
}

/** Executa uma chamada autenticada; se a API recusar o token (401), pede um novo e tenta uma vez mais. */
export function chamadaAutenticada(cred: CredenciaisClient, provedor: Provedor) {
    return async (call: (token: string) => Promise<Response>): Promise<Response> => {
        try {
            return await call((await cred.token(provedor)).token);
        } catch (err) {
            if (!(err instanceof IntegrationError) || err.status !== 401 || err.service === 'credenciais') throw err;
            return call((await cred.token(provedor, { renovar: true })).token);
        }
    };
}
