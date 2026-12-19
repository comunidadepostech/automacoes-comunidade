import { loadEnv } from './config';
import { createApiHandler, createPublicHandler } from './app';
import { createMonitor, type Monitor, type StatusCredenciais } from './estado';
import { createGoogleOAuthClient } from './googleOAuth';
import { createGoogleTokenProvider, createZoomTokenProvider } from './tokens';
import { descrever } from '@comunidade/shared/errors';

/** Revalida as contas periodicamente para manter o refresh token do Google em uso e detectar revogações cedo. */
const VERIFICACAO_PERIODICA_MS = 6 * 60 * 60 * 1000;

function logStatus(s: StatusCredenciais, paginaUrl: string) {
    const resumo = `Google: ${s.google.estado} · Zoom: ${s.zoom.estado}`;
    if (s.pronto) console.info(`Contas conectadas (${resumo}).`);
    else console.warn(`Contas pendentes (${resumo}). Abra ${paginaUrl} para conectar.`);
}

const env = loadEnv();
const paginaUrl = new URL('/', env.GOOGLE_REDIRECT_URI).toString();

const googleOAuth = createGoogleOAuthClient({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: env.GOOGLE_REDIRECT_URI,
    tokenPath: env.GOOGLE_TOKEN_PATH,
    scopes: env.GOOGLE_ESCOPOS,
});

// `monitor` é criado logo abaixo; o callback só roda depois, numa renovação de token.
let monitor: Monitor | undefined;
const google = createGoogleTokenProvider({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    refreshToken: () => googleOAuth.getRefreshToken(),
    onRefreshToken: (token) => googleOAuth.storeRefreshToken(token),
    onAuthorizationRevoked: () => monitor?.marcarGoogleRevogado(),
});
const zoom = createZoomTokenProvider({
    accountId: env.ZOOM_ACCOUNT_ID,
    clientId: env.ZOOM_CLIENT_ID,
    clientSecret: env.ZOOM_CLIENT_SECRET,
});
monitor = createMonitor({
    google,
    zoom,
    temRefreshToken: () => googleOAuth.hasRefreshToken(),
    escoposGoogle: env.GOOGLE_ESCOPOS,
});
const m = monitor;

Bun.serve({
    port: env.PORT,
    hostname: '0.0.0.0',
    fetch: createPublicHandler({
        adminToken: env.CREDENCIAIS_ADMIN_TOKEN,
        googleOAuth,
        monitor: m,
        onGoogleConnected: () => google.invalidate(),
    }),
});
Bun.serve({
    port: env.API_PORT,
    hostname: '0.0.0.0',
    fetch: createApiHandler({
        apiToken: env.CREDENCIAIS_TOKEN,
        monitor: m,
        google,
        zoom,
        temRefreshToken: () => googleOAuth.hasRefreshToken(),
    }),
});
console.info('Credenciais: página pública e API interna iniciadas.');

m.refresh()
    .then((s) => logStatus(s, paginaUrl))
    .catch((err) => console.error(`Falha na verificação inicial: ${descrever(err)}`));
setInterval(() => {
    const antes = m.status().pronto;
    m.refresh()
        .then((s) => {
            if (s.pronto !== antes || !s.pronto) logStatus(s, paginaUrl);
        })
        .catch((err) => console.error(`Falha na verificação periódica: ${descrever(err)}`));
}, VERIFICACAO_PERIODICA_MS).unref();
