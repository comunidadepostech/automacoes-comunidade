import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGoogleOAuthClient } from '../src/googleOAuth';
import type { FetchFn } from '../src/http';

describe('Google OAuth client', () => {
    test('solicita consentimento offline e persiste o refresh token com permissões restritas', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'cadastro-google-oauth-'));
        const tokenPath = join(directory, 'private', 'refresh-token');
        let tokenRequest: { input: string | URL | Request; init?: RequestInit } | undefined;
        const fetchImpl: FetchFn = async (input, init) => {
            tokenRequest = { input, init };
            return new Response(
                JSON.stringify({
                    access_token: 'access',
                    refresh_token: 'refresh-secret',
                    expires_in: 3600,
                }),
            );
        };
        const oauth = createGoogleOAuthClient(
            {
                clientId: 'client-id',
                clientSecret: 'client-secret',
                redirectUri: 'https://lives.example.com/auth/google/callback',
                tokenPath,
                scopes: [
                    'https://www.googleapis.com/auth/calendar.events',
                    'https://www.googleapis.com/auth/spreadsheets.readonly',
                    'https://www.googleapis.com/auth/gmail.send',
                ],
            },
            fetchImpl,
        );

        try {
            const authorization = new URL(oauth.authorizationUrl('state-value'));
            expect(authorization.origin + authorization.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
            expect(Object.fromEntries(authorization.searchParams)).toEqual({
                client_id: 'client-id',
                redirect_uri: 'https://lives.example.com/auth/google/callback',
                response_type: 'code',
                scope: 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/spreadsheets.readonly https://www.googleapis.com/auth/gmail.send',
                access_type: 'offline',
                prompt: 'consent',
                include_granted_scopes: 'true',
                state: 'state-value',
            });

            expect(await oauth.hasRefreshToken()).toBe(false);
            await oauth.exchangeCode('authorization-code');
            expect(tokenRequest?.input).toBe('https://oauth2.googleapis.com/token');
            expect(Object.fromEntries(new URLSearchParams(String(tokenRequest?.init?.body)))).toEqual({
                code: 'authorization-code',
                client_id: 'client-id',
                client_secret: 'client-secret',
                redirect_uri: 'https://lives.example.com/auth/google/callback',
                grant_type: 'authorization_code',
            });
            expect(await oauth.getRefreshToken()).toBe('refresh-secret');
            expect(await readFile(tokenPath, 'utf8')).toBe('refresh-secret\n');
            expect((await stat(tokenPath)).mode & 0o777).toBe(0o600);
            expect((await stat(join(directory, 'private'))).mode & 0o777).toBe(0o700);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });

    test('não persiste resposta sem refresh token', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'cadastro-google-oauth-'));
        const tokenPath = join(directory, 'refresh-token');
        const fetchImpl: FetchFn = async (_input, _init) =>
            new Response(JSON.stringify({ access_token: 'access', expires_in: 3600 }));
        const oauth = createGoogleOAuthClient(
            {
                clientId: 'client-id',
                clientSecret: 'client-secret',
                redirectUri: 'http://localhost:3000/auth/google/callback',
                tokenPath,
                scopes: [
                    'https://www.googleapis.com/auth/calendar.events',
                    'https://www.googleapis.com/auth/spreadsheets.readonly',
                    'https://www.googleapis.com/auth/gmail.send',
                ],
            },
            fetchImpl,
        );

        try {
            await expect(oauth.exchangeCode('authorization-code')).rejects.toThrow('não retornou um refresh token');
            expect(await oauth.hasRefreshToken()).toBe(false);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });
});
