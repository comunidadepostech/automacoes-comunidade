import { createHash, timingSafeEqual } from 'node:crypto';
import { loadEnv, type Env } from './config';
import { AppError, descrever } from '@comunidade/shared/errors';
import { makeCadastroSchema } from './schema';
import { cadastrarLive, type Deps } from './service';
import { createZoomClient } from './clients/zoom';
import { createGoogleCalendarClient } from './clients/googleCalendar';
import {
    chamadaAutenticada,
    createCredenciaisClient,
    CredencialIndisponivelError,
} from '@comunidade/shared/credenciais';
import { createDiscordClient } from './clients/discord';
import { createConnectionManager, type ConnectionManager, type StatusConexoes } from './connections';
import {
    explicarFalha,
    paginaDadosInvalidos,
    paginaFalhaIntegracao,
    paginaMensagem,
    paginaStatus,
    paginaSucesso,
} from './views';

const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });

const sha = (s: string) => createHash('sha256').update(s).digest();
const tokensIguais = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

/** Parâmetro repetido (`email_host=a&email_host=b`) vira lista separada por vírgula. */
function adicionar(params: Record<string, string>, chave: string, valor: string) {
    params[chave] = chave in params && params[chave] !== '' ? `${params[chave]},${valor}` : valor;
}

/** Lê os parâmetros da query string (compatível com o webhook n8n) e, em POST, também do corpo. */
async function lerParametros(req: Request): Promise<Record<string, string>> {
    const params: Record<string, string> = {};
    for (const [k, v] of new URL(req.url).searchParams) adicionar(params, k, v);
    if (req.method === 'POST') {
        const ct = req.headers.get('content-type') ?? '';
        if (ct.includes('application/json')) {
            const body = await req.json().catch(() => {
                throw new AppError(400, 'JSON_INVALIDO', 'Corpo JSON inválido.');
            });
            if (body && typeof body === 'object' && !Array.isArray(body)) {
                for (const [k, v] of Object.entries(body)) {
                    if (v == null) continue;
                    params[k] = Array.isArray(v)
                        ? v
                              .filter((x) => x != null)
                              .map(String)
                              .join(',')
                        : String(v);
                }
            }
        } else if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
            const form: Record<string, string> = {};
            for (const [k, v] of (await req.formData()).entries()) if (typeof v === 'string') adicionar(form, k, v);
            Object.assign(params, form);
        }
    }
    return params;
}

/**
 * Quem abre o link no navegador recebe uma página; integrações (Accept: application/json,
 * ou `?formato=json`) continuam recebendo JSON.
 */
const querHtml = (req: Request) =>
    new URL(req.url).searchParams.get('formato') !== 'json' && (req.headers.get('accept') ?? '').includes('text/html');

export function createHandler(opts: { env: Pick<Env, 'CADASTRO_TOKEN'>; deps: Deps; now?: () => Date }) {
    const schema = makeCadastroSchema(opts.now);

    return async function handle(req: Request): Promise<Response> {
        const navegador = querHtml(req);
        try {
            if (req.method !== 'GET' && req.method !== 'POST') {
                return json(405, {
                    erro: 'METODO_NAO_PERMITIDO',
                    mensagem: 'Use GET ou POST.',
                });
            }

            const params = await lerParametros(req);
            const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
            const token = bearer || params.token || '';
            if (!token || !tokensIguais(token, opts.env.CADASTRO_TOKEN)) {
                if (navegador)
                    return html(
                        401,
                        paginaMensagem(
                            'erro',
                            'Link de cadastro inválido',
                            'O token de acesso está ausente ou incorreto. Use o link de cadastro oficial da comunidade.',
                        ),
                    );
                return json(401, {
                    erro: 'TOKEN_INVALIDO',
                    mensagem: 'Token inválido',
                });
            }

            const parsed = schema.safeParse(params);
            if (!parsed.success) {
                const detalhes = parsed.error.issues.map((i) => ({
                    campo: i.path.join('.'),
                    mensagem: i.message,
                }));
                if (navegador) return html(422, paginaDadosInvalidos(detalhes));
                return json(422, {
                    erro: 'DADOS_INVALIDOS',
                    mensagem: 'Verifique os campos enviados.',
                    detalhes,
                });
            }

            const resultado = await cadastrarLive(parsed.data, opts.deps);
            if (navegador) return html(201, paginaSucesso(parsed.data, resultado));
            return json(201, { mensagem: 'Evento cadastrado', ...resultado });
        } catch (err) {
            if (err instanceof AppError) {
                if (navegador) {
                    return html(
                        err.status,
                        err.code === 'INTEGRACAO_FALHOU'
                            ? paginaFalhaIntegracao(err)
                            : paginaMensagem('erro', 'Não foi possível cadastrar', err.message),
                    );
                }
                const explicacao = err.code === 'INTEGRACAO_FALHOU' ? explicarFalha(err).titulo : undefined;
                return json(err.status, {
                    erro: err.code,
                    mensagem: explicacao ? `${explicacao}. ${err.message}` : err.message,
                    detalhes: err.details,
                });
            }
            (opts.deps.logger ?? console).error(`erro inesperado: ${descrever(err)}`);
            if (navegador)
                return html(
                    500,
                    paginaMensagem(
                        'erro',
                        'Erro inesperado',
                        'Algo deu errado do nosso lado. Tente de novo em alguns minutos.',
                    ),
                );
            return json(500, { erro: 'ERRO_INTERNO', mensagem: 'Erro inesperado.' });
        }
    };
}

export function createApplicationHandler(opts: {
    env: Pick<Env, 'CADASTRO_TOKEN'>;
    deps: Deps;
    connections: ConnectionManager;
    /** Página pública do gerenciador de credenciais (link na página de status). */
    paginaCredenciais?: string;
}) {
    const apiHandler = createHandler({ env: opts.env, deps: opts.deps });

    /** Status atual; se ainda não estiver pronto, verifica de novo (o usuário pode ter acabado de corrigir algo). */
    const currentStatus = async () => {
        const status = opts.connections.status();
        return status.pronto ? status : opts.connections.refresh();
    };

    return async function handleApplicationRequest(req: Request): Promise<Response> {
        const url = new URL(req.url);

        if (url.pathname === '/' && req.method === 'GET') {
            return html(200, paginaStatus(await currentStatus(), opts.paginaCredenciais));
        }

        if (url.pathname === '/ready' && req.method === 'GET') {
            const status = await currentStatus();
            return json(status.pronto ? 200 : 503, {
                pronto: status.pronto,
                zoom: status.zoom.estado,
                google: status.google.estado,
                verificadoEm: status.verificadoEm,
            });
        }

        // Cadastro só funciona depois que Zoom e Google estiverem conectados.
        const status = await currentStatus();
        if (!status.pronto) {
            if (querHtml(req)) {
                const res = html(
                    503,
                    paginaMensagem(
                        'aviso',
                        'Cadastro temporariamente indisponível',
                        'As contas do Zoom e do Google ainda não estão prontas. Avise a equipe da comunidade.',
                    ),
                );
                res.headers.set('Retry-After', '60');
                return res;
            }
            return new Response(
                JSON.stringify({
                    erro: 'CONTAS_NAO_CONECTADAS',
                    mensagem:
                        'O cadastro ainda não está disponível: as contas do Zoom e do Google precisam estar conectadas no gerenciador de credenciais.',
                    detalhes: { zoom: status.zoom.estado, google: status.google.estado },
                }),
                {
                    status: 503,
                    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '60' },
                },
            );
        }

        return apiHandler(req);
    };
}

function html(status: number, page: string): Response {
    return new Response(page, {
        status,
        headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Security-Policy':
                "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
            'X-Content-Type-Options': 'nosniff',
        },
    });
}

export function buildServices(env: Env, logger: Pick<Console, 'error' | 'warn' | 'info'> = console) {
    const credenciais = createCredenciaisClient({ url: env.CREDENCIAIS_URL, token: env.CREDENCIAIS_TOKEN });
    // `connections` é criado logo abaixo; só é usado depois, quando o gerenciador avisa que uma conta caiu.
    let connections: ConnectionManager | undefined;
    /** Se o gerenciador disser que a conta não está disponível, o cadastro volta a verificar antes do próximo uso. */
    const vigiar = <T>(p: Promise<T>) =>
        p.catch((err) => {
            if (err instanceof CredencialIndisponivelError) connections?.invalidar();
            throw err;
        });
    const zoom = createZoomClient({ token: (o) => vigiar(credenciais.token('zoom', o)) });
    const googleAuthorized = chamadaAutenticada(
        { token: (provedor, o) => vigiar(credenciais.token(provedor, o)) },
        'google',
    );
    const calendar = createGoogleCalendarClient({ authorized: googleAuthorized, calendarId: env.GOOGLE_CALENDAR_ID });
    connections = createConnectionManager({
        zoom,
        google: { token: () => credenciais.token('google') },
        paginaCredenciais: env.CREDENCIAIS_PAGINA,
        logger,
    });
    const deps: Deps = {
        zoom,
        calendar,
        discord: createDiscordClient({ url: env.DISCORD_BOT_URL, token: env.DISCORD_BOT_TOKEN }),
        comunidadeEmail: env.COMUNIDADE_EMAIL,
    };
    const handler = createApplicationHandler({ env, deps, connections, paginaCredenciais: env.CREDENCIAIS_PAGINA });
    return { handler, connections };
}

function logStatus(status: StatusConexoes) {
    const resumo = `Zoom: ${status.zoom.estado} · Google: ${status.google.estado}`;
    if (status.pronto) {
        console.info(`Contas prontas (${resumo}). Cadastro de lives liberado.`);
    } else {
        console.warn(
            `Cadastro de lives bloqueado até as contas estarem prontas (${resumo}). ${status.zoom.estado !== 'ok' ? `Zoom: ${status.zoom.mensagem} ` : ''}${status.google.estado !== 'ok' ? `Google: ${status.google.mensagem}` : ''}`.trim(),
        );
    }
}

/** Revalida as contas periodicamente (detecta cedo uma conta que caiu no gerenciador). */
const VERIFICACAO_PERIODICA_MS = 30 * 60 * 1000;

// Env e clientes são montados uma vez e reaproveitados (inclusive em instâncias serverless quentes).
let app: { handler: (req: Request) => Promise<Response> } | undefined;
let initializing: Promise<{ handler: (req: Request) => Promise<Response> }> | undefined;

function init() {
    initializing ??= (async () => {
        const env = loadEnv();
        const services = buildServices(env);
        logStatus(await services.connections.refresh());
        if (import.meta.main) {
            setInterval(() => {
                const antes = services.connections.status().pronto;
                services.connections
                    .refresh()
                    .then((status) => {
                        if (status.pronto !== antes || !status.pronto) logStatus(status);
                    })
                    .catch((err) => console.error('Falha na verificação periódica das contas.', err));
            }, VERIFICACAO_PERIODICA_MS).unref();
        }
        return services;
    })().catch((error) => {
        initializing = undefined;
        throw error;
    });
    return initializing;
}

// Rodando como servidor: verifica as contas já na subida, sem esperar o primeiro request.
if (import.meta.main) {
    init().catch((error) => console.error('Falha ao iniciar o cadastro de lives.', error));
}

export default {
    port: Number(process.env.PORT ?? 3000),
    hostname: process.env.HOST ?? '0.0.0.0',
    async fetch(req: Request): Promise<Response> {
        // Liveness para Docker/compose: não exige token nem carrega credenciais.
        if (new URL(req.url).pathname === '/health') return json(200, { status: 'ok' });
        app ??= await init();
        return app.handler(req);
    },
};
