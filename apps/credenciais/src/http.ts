import { IntegrationError } from '@comunidade/shared/errors';

export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** fetch com timeout que lança IntegrationError em status não-2xx. */
export async function request(
    fetchImpl: FetchFn,
    service: string,
    url: string,
    init: RequestInit = {},
    timeoutMs = 10_000,
): Promise<Response> {
    let res: Response;
    try {
        res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
        throw new IntegrationError(service, `falha de rede: ${(err as Error).message}`);
    }
    if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new IntegrationError(service, `HTTP ${res.status}`, res.status, body.slice(0, 500));
    }
    return res;
}

/** Cache simples de access token, reaproveitado entre invocações "quentes". */
export function tokenCache(fetchToken: () => Promise<{ token: string; expiresIn: number }>) {
    let cached: { token: string; expiresAt: number } | undefined;
    let pending: Promise<string> | undefined;
    const get = async () => {
        if (cached && cached.expiresAt - 60_000 > Date.now()) return cached.token;
        // Requisições simultâneas compartilham a mesma renovação.
        pending ??= (async () => {
            try {
                const { token, expiresIn } = await fetchToken();
                cached = { token, expiresAt: Date.now() + expiresIn * 1000 };
                return token;
            } finally {
                pending = undefined;
            }
        })();
        return pending;
    };
    return Object.assign(get, {
        /** Descarta o token em cache; a próxima chamada busca um novo. */
        invalidate() {
            cached = undefined;
        },
    });
}
