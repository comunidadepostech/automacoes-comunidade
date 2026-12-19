import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import type { FetchFn } from './http';

const TokenResponse = z.object({
    refresh_token: z.string().min(1).optional(),
    error: z.string().optional(),
});

export interface GoogleOAuthClient {
    authorizationUrl(state: string): string;
    hasRefreshToken(): Promise<boolean>;
    getRefreshToken(): Promise<string>;
    exchangeCode(code: string): Promise<void>;
    /** Substitui o refresh token salvo (ex.: quando o Google faz rotação). */
    storeRefreshToken(token: string): Promise<void>;
}

export function createGoogleOAuthClient(
    cfg: {
        clientId: string;
        clientSecret: string;
        redirectUri: string;
        tokenPath: string;
        /** Escopos pedidos no login (todas as automações que usam a conta). */
        scopes: string[];
    },
    fetchImpl: FetchFn = fetch,
): GoogleOAuthClient {
    const tokenPath = resolve(cfg.tokenPath);

    return {
        authorizationUrl(state) {
            const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
            url.search = new URLSearchParams({
                client_id: cfg.clientId,
                redirect_uri: cfg.redirectUri,
                response_type: 'code',
                scope: cfg.scopes.join(' '),
                access_type: 'offline',
                prompt: 'consent',
                include_granted_scopes: 'true',
                state,
            }).toString();
            return url.toString();
        },

        async hasRefreshToken() {
            return (await readStoredToken(tokenPath)) !== undefined;
        },

        async getRefreshToken() {
            const token = await readStoredToken(tokenPath);
            if (!token) throw new Error('Google Calendar não autorizado. Abra a página inicial para conectar a conta.');
            return token;
        },

        async exchangeCode(code) {
            let response: Response;
            try {
                response = await fetchImpl('https://oauth2.googleapis.com/token', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: new URLSearchParams({
                        code,
                        client_id: cfg.clientId,
                        client_secret: cfg.clientSecret,
                        redirect_uri: cfg.redirectUri,
                        grant_type: 'authorization_code',
                    }),
                    signal: AbortSignal.timeout(10_000),
                });
            } catch (error) {
                throw new Error('Não foi possível conectar ao serviço OAuth do Google.', { cause: error });
            }

            if (!response.ok) {
                throw new Error(`O Google recusou a troca do código OAuth (HTTP ${response.status}).`);
            }

            const parsed = TokenResponse.safeParse(await response.json());
            if (!parsed.success || !parsed.data.refresh_token) {
                throw new Error(
                    'O Google não retornou um refresh token. Revogue o acesso anterior da aplicação e tente autorizar novamente.',
                );
            }

            await storeToken(tokenPath, parsed.data.refresh_token);
        },

        async storeRefreshToken(token) {
            await storeToken(tokenPath, token);
        },
    };
}

async function readStoredToken(path: string): Promise<string | undefined> {
    try {
        const token = (await readFile(path, 'utf8')).trim();
        return token || undefined;
    } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
        throw new Error('Não foi possível ler o refresh token do Google no volume configurado.', { cause: error });
    }
}

async function storeToken(path: string, token: string): Promise<void> {
    const directory = dirname(path);
    const temporaryPath = `${path}.${randomBytes(8).toString('hex')}.tmp`;
    try {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await chmod(directory, 0o700);
        await writeFile(temporaryPath, `${token}\n`, {
            encoding: 'utf8',
            mode: 0o600,
            flag: 'wx',
        });
        await rename(temporaryPath, path);
        await chmod(path, 0o600);
    } catch (error) {
        await unlink(temporaryPath).catch(() => undefined);
        throw new Error('Não foi possível persistir o refresh token do Google no volume configurado.', {
            cause: error,
        });
    }
}
