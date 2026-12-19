import { descrever, IntegrationError } from '@comunidade/shared/errors';
import { faltando } from '@comunidade/shared/escopos';
import { GoogleAuthorizationRevokedError, type TokenProvider } from './tokens';

export type EstadoConexao = 'ok' | 'pendente' | 'erro';

export interface Conexao {
    estado: EstadoConexao;
    mensagem: string;
    /** Escopos concedidos ao último access token. */
    escopos: string[];
}

export interface StatusCredenciais {
    pronto: boolean;
    google: Conexao;
    zoom: Conexao;
    verificadoEm?: string;
}

export interface Monitor {
    status(): StatusCredenciais;
    /** Verifica Google e Zoom de novo; chamadas simultâneas compartilham a mesma verificação. */
    refresh(): Promise<StatusCredenciais>;
    /** O Google recusou o refresh token durante o uso normal. */
    marcarGoogleRevogado(): void;
}

const MSG_REVOGADO = 'A autorização do Google expirou ou foi revogada. Conecte a conta novamente.';

export function createMonitor(opts: {
    google: TokenProvider;
    zoom: TokenProvider;
    temRefreshToken: () => Promise<boolean>;
    escoposGoogle: string[];
    logger?: Pick<Console, 'error' | 'warn' | 'info'>;
    now?: () => Date;
}): Monitor {
    const log = opts.logger ?? console;
    const now = opts.now ?? (() => new Date());
    const inicial: Conexao = { estado: 'pendente', mensagem: 'Ainda não verificado.', escopos: [] };
    let atual: StatusCredenciais = { pronto: false, google: inicial, zoom: inicial };
    let pendente: Promise<StatusCredenciais> | undefined;

    const verificarGoogle = async (): Promise<Conexao> => {
        try {
            if (!(await opts.temRefreshToken())) {
                return { estado: 'pendente', mensagem: 'Conta Google ainda não conectada.', escopos: [] };
            }
            const { escopos } = await opts.google.get();
            const ausentes = faltando(escopos, opts.escoposGoogle);
            if (ausentes.length) {
                // Na próxima verificação busca um token novo: a conta pode ter sido reconectada.
                opts.google.invalidate();
                log.warn('Google: autorização sem todos os escopos exigidos (veja a página de status).');
                return {
                    estado: 'pendente',
                    mensagem: `A conta precisa autorizar também: ${ausentes.map(nomeEscopo).join(', ')}. Conecte a conta novamente.`,
                    escopos,
                };
            }
            return { estado: 'ok', mensagem: 'Conectada; o token é renovado automaticamente.', escopos };
        } catch (err) {
            if (err instanceof GoogleAuthorizationRevokedError) {
                log.warn('Google: refresh token recusado (invalid_grant); é preciso reconectar a conta.');
                return { estado: 'pendente', mensagem: MSG_REVOGADO, escopos: [] };
            }
            log.error(`Google: falha ao renovar o access token: ${descrever(err)}`);
            return {
                estado: 'erro',
                mensagem: 'Não foi possível validar a conta Google. Nova tentativa na próxima verificação.',
                escopos: [],
            };
        }
    };

    const verificarZoom = async (): Promise<Conexao> => {
        try {
            const { escopos } = await opts.zoom.get();
            return { estado: 'ok', mensagem: 'Conectado (Server-to-Server OAuth).', escopos };
        } catch (err) {
            log.error(`Zoom: falha ao gerar access token: ${descrever(err)}`);
            if (err instanceof IntegrationError && err.status && err.status < 500) {
                return {
                    estado: 'erro',
                    mensagem:
                        'O Zoom recusou as credenciais. Confira ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID e ZOOM_CLIENT_SECRET e se o app Server-to-Server está ativado.',
                    escopos: [],
                };
            }
            return {
                estado: 'erro',
                mensagem: 'Não foi possível falar com o Zoom. Nova tentativa na próxima verificação.',
                escopos: [],
            };
        }
    };

    return {
        status: () => atual,
        refresh() {
            pendente ??= (async () => {
                try {
                    const [google, zoom] = await Promise.all([verificarGoogle(), verificarZoom()]);
                    atual = {
                        pronto: google.estado === 'ok' && zoom.estado === 'ok',
                        google,
                        zoom,
                        verificadoEm: now().toISOString(),
                    };
                    return atual;
                } finally {
                    pendente = undefined;
                }
            })();
            return pendente;
        },
        marcarGoogleRevogado() {
            atual = { ...atual, pronto: false, google: { estado: 'pendente', mensagem: MSG_REVOGADO, escopos: [] } };
        },
    };
}

const NOMES_ESCOPOS: Record<string, string> = {
    'https://www.googleapis.com/auth/calendar.events': 'Google Agenda',
    'https://www.googleapis.com/auth/spreadsheets.readonly': 'leitura de planilhas',
    'https://www.googleapis.com/auth/gmail.send': 'envio de e-mail (Gmail)',
};

export const nomeEscopo = (e: string) => NOMES_ESCOPOS[e] ?? e.replace('https://www.googleapis.com/auth/', '');
