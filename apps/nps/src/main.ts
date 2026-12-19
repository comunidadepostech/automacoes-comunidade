import { loadEnv } from './config';
import { createHandler } from './app';
import { chamadaAutenticada, createCredenciaisClient } from '@comunidade/shared/credenciais';
import { createSheetsClient } from './clients/googleSheets';
import { createGmailClient } from './clients/gmail';
import { createNpsService } from './servico';
import { descrever } from '@comunidade/shared/errors';
import { faltando } from '@comunidade/shared/escopos';

const ESCOPOS = ['https://www.googleapis.com/auth/spreadsheets.readonly', 'https://www.googleapis.com/auth/gmail.send'];

let env: ReturnType<typeof loadEnv>;
try {
    env = loadEnv();
} catch (err) {
    // Sem configuração, fica no ar só com /health (não entra em loop de reinício) e explica o que falta.
    console.error(`NPS desativado: ${descrever(err)}. Preencha nps/.env e reinicie o serviço.`);
    Bun.serve({
        port: Number(process.env.PORT ?? 3200),
        hostname: '0.0.0.0',
        fetch: (req) =>
            new URL(req.url).pathname === '/health'
                ? Response.json({ status: 'ok', configurado: false })
                : Response.json({ erro: 'NPS_NAO_CONFIGURADO', mensagem: descrever(err) }, { status: 503 }),
    });
    await new Promise(() => {});
    throw err;
}
const credenciais = createCredenciaisClient({ url: env.CREDENCIAIS_URL, token: env.CREDENCIAIS_TOKEN });
const authorized = chamadaAutenticada(credenciais, 'google');

let ultimoAviso = '';
/** A conta Google do gerenciador está conectada e autorizou Planilhas e Gmail? */
async function googlePronto(): Promise<boolean> {
    let aviso = '';
    try {
        const { escopos } = await credenciais.token('google');
        const ausentes = faltando(escopos, ESCOPOS);
        if (ausentes.length)
            aviso = `a conta Google não autorizou ${ausentes.join(', ')}; reconecte no gerenciador de credenciais`;
    } catch (err) {
        aviso = descrever(err);
    }
    if (aviso && aviso !== ultimoAviso) console.warn(`NPS: aguardando credenciais: ${aviso}`);
    ultimoAviso = aviso;
    return !aviso;
}

const nps = createNpsService({
    config: {
        spreadsheetId: env.NPS_PLANILHA,
        intervalo: env.NPS_INTERVALO,
        destinatarios: env.NPS_DESTINATARIOS,
        copia: env.NPS_COPIA,
        dias: env.NPS_DIAS,
        hora: env.NPS_HORA,
        diasPeriodo: env.NPS_PERIODO_DIAS,
        estadoPath: env.NPS_ESTADO_PATH,
    },
    sheets: createSheetsClient({ authorized }),
    gmail: createGmailClient({ authorized }),
    googlePronto,
});

Bun.serve({
    port: env.PORT,
    hostname: '0.0.0.0',
    fetch: createHandler({
        adminToken: env.NPS_TOKEN,
        nps,
        googlePronto,
        destinatarios: env.NPS_DESTINATARIOS,
        copia: env.NPS_COPIA,
    }),
});
console.info('NPS: rotas administrativas iniciadas (/previa, /enviar).');
nps.iniciar();
googlePronto().then((ok) => ok && console.info('NPS: conta Google pronta (Planilhas e Gmail).'));
