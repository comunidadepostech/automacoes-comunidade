import { z } from 'zod';
import { request, type FetchFn } from './http';
import { IntegrationError } from '@comunidade/shared/errors';

/** Access token entregue às automações. */
export interface AccessToken {
    token: string;
    /** epoch ms */
    expiraEm: number;
    escopos: string[];
}

export interface TokenProvider {
    /** Token válido por pelo menos mais 1 minuto; `renovar` força buscar um novo. */
    get(opts?: { renovar?: boolean }): Promise<AccessToken>;
    invalidate(): void;
}

/** Cache com renovação compartilhada entre chamadas simultâneas. */
function cacheDeToken(buscar: () => Promise<AccessToken>): TokenProvider {
    let atual: AccessToken | undefined;
    let pendente: Promise<AccessToken> | undefined;
    return {
        async get(opts) {
            if (!opts?.renovar && atual && atual.expiraEm - 60_000 > Date.now()) return atual;
            pendente ??= buscar()
                .then((t) => (atual = t))
                .finally(() => {
                    pendente = undefined;
                });
            return pendente;
        },
        invalidate() {
            atual = undefined;
        },
    };
}

const escopos = (s?: string) => (s ? s.split(/\s+/).filter(Boolean) : []);

// ---------- Google ----------

/** O Google recusou o refresh token: a conta precisa ser conectada de novo. */
export class GoogleAuthorizationRevokedError extends IntegrationError {
    constructor(status?: number, body?: string) {
        super('google', 'autorização do Google expirada ou revogada; conecte a conta novamente', status, body);
        this.name = 'GoogleAuthorizationRevokedError';
    }
}

const GoogleTokenResponse = z.object({
    access_token: z.string(),
    expires_in: z.number(),
    refresh_token: z.string().min(1).optional(),
    scope: z.string().optional(),
});

export function createGoogleTokenProvider(
    cfg: {
        clientId: string;
        clientSecret: string;
        refreshToken: () => Promise<string>;
        /** Chamado quando o Google devolve um refresh token novo (rotação). */
        onRefreshToken?: (token: string) => Promise<void>;
        /** Chamado quando o Google recusa o refresh token (invalid_grant). */
        onAuthorizationRevoked?: () => void;
    },
    fetchImpl: FetchFn = fetch,
): TokenProvider {
    return cacheDeToken(async () => {
        const refreshToken = await cfg.refreshToken();
        let res: Response;
        try {
            res = await request(fetchImpl, 'google', 'https://oauth2.googleapis.com/token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                    grant_type: 'refresh_token',
                    client_id: cfg.clientId,
                    client_secret: cfg.clientSecret,
                    refresh_token: refreshToken,
                }),
            });
        } catch (err) {
            if (err instanceof IntegrationError && err.status === 400 && err.body?.includes('invalid_grant')) {
                cfg.onAuthorizationRevoked?.();
                throw new GoogleAuthorizationRevokedError(err.status, err.body);
            }
            throw err;
        }
        const data = GoogleTokenResponse.parse(await res.json());
        if (data.refresh_token && data.refresh_token !== refreshToken) await cfg.onRefreshToken?.(data.refresh_token);
        return {
            token: data.access_token,
            expiraEm: Date.now() + data.expires_in * 1000,
            escopos: escopos(data.scope),
        };
    });
}

// ---------- Zoom (Server-to-Server OAuth) ----------

const ZoomTokenResponse = z.object({
    access_token: z.string(),
    expires_in: z.number(),
    scope: z.string().optional(),
});

export function createZoomTokenProvider(
    cfg: { accountId: string; clientId: string; clientSecret: string },
    fetchImpl: FetchFn = fetch,
): TokenProvider {
    return cacheDeToken(async () => {
        const basic = btoa(`${cfg.clientId}:${cfg.clientSecret}`);
        const url = `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(cfg.accountId)}`;
        const res = await request(fetchImpl, 'zoom', url, {
            method: 'POST',
            headers: { Authorization: `Basic ${basic}` },
        });
        const data = ZoomTokenResponse.parse(await res.json());
        return {
            token: data.access_token,
            expiraEm: Date.now() + data.expires_in * 1000,
            escopos: escopos(data.scope),
        };
    });
}
