import { descrever, IntegrationError } from '@comunidade/shared/errors';
import { atende } from '@comunidade/shared/escopos';
import { CredencialIndisponivelError, type TokenAcesso } from '@comunidade/shared/credenciais';
import { ZoomMissingScopesError } from './clients/zoom';

export type EstadoConexao = 'ok' | 'pendente' | 'erro';

export interface Conexao {
    estado: EstadoConexao;
    mensagem: string;
}

export interface StatusConexoes {
    /** true quando Zoom e Google estão validados e o cadastro pode ser usado. */
    pronto: boolean;
    zoom: Conexao;
    google: Conexao;
    verificadoEm?: string;
}

export interface ConnectionManager {
    /** Último status conhecido (sem chamadas externas). */
    status(): StatusConexoes;
    /** Valida Zoom e Google de novo. Chamadas simultâneas compartilham a mesma verificação. */
    refresh(): Promise<StatusConexoes>;
    /** Força uma nova verificação no próximo uso (ex.: o gerenciador avisou que a conta caiu). */
    invalidar(): void;
}

const ESCOPO_AGENDA = 'https://www.googleapis.com/auth/calendar.events';

export function createConnectionManager(opts: {
    zoom: { checkConnection(): Promise<void> };
    /** Access token do Google, vindo do gerenciador de credenciais. */
    google: { token(): Promise<TokenAcesso> };
    /** Página do gerenciador de credenciais, citada nas mensagens. */
    paginaCredenciais?: string;
    logger?: Pick<Console, 'error' | 'warn' | 'info'>;
    now?: () => Date;
}): ConnectionManager {
    const log = opts.logger ?? console;
    const now = opts.now ?? (() => new Date());
    const ondeConectar = opts.paginaCredenciais
        ? `no gerenciador de credenciais (${opts.paginaCredenciais})`
        : 'no gerenciador de credenciais';
    let current: StatusConexoes = {
        pronto: false,
        zoom: { estado: 'pendente', mensagem: 'Ainda não verificado.' },
        google: { estado: 'pendente', mensagem: 'Ainda não verificado.' },
    };
    let pending: Promise<StatusConexoes> | undefined;

    /** Gerenciador fora do ar ou sem a conta. */
    const semCredencial = (err: unknown, nome: string): Conexao | undefined => {
        if (err instanceof CredencialIndisponivelError) {
            log.warn(`${nome}: ${err.message}`);
            return {
                estado: 'pendente',
                mensagem: `${err.message.replace(/^\[credenciais\] /, '')} Conecte a conta ${ondeConectar}.`,
            };
        }
        if (err instanceof IntegrationError && err.service === 'credenciais') {
            log.error(`${nome}: ${descrever(err)}`);
            return {
                estado: 'erro',
                mensagem:
                    err.status === 401
                        ? 'O gerenciador de credenciais recusou o CREDENCIAIS_TOKEN deste serviço.'
                        : 'O gerenciador de credenciais não respondeu. Nova tentativa na próxima verificação.',
            };
        }
        return undefined;
    };

    const checkZoom = async (): Promise<Conexao> => {
        try {
            await opts.zoom.checkConnection();
            return { estado: 'ok', mensagem: 'Conectado e com permissão para criar reuniões.' };
        } catch (err) {
            if (err instanceof ZoomMissingScopesError) {
                log.warn(`Zoom: o app não tem os escopos ${err.missing.join(', ')}.`);
                return {
                    estado: 'erro',
                    mensagem: `O app do Zoom não tem permissão para criar e apagar reuniões. Adicione os escopos ${err.missing.join(' e ')} em marketplace.zoom.us (Scopes) e recarregue esta página.`,
                };
            }
            return (
                semCredencial(err, 'Zoom') ?? {
                    estado: 'erro',
                    mensagem: `Não foi possível validar o Zoom: ${descrever(err)}`,
                }
            );
        }
    };

    const checkGoogle = async (): Promise<Conexao> => {
        try {
            const { escopos } = await opts.google.token();
            if (escopos.length && !atende(escopos, ESCOPO_AGENDA)) {
                return {
                    estado: 'pendente',
                    mensagem: `A conta Google não autorizou o Google Agenda. Reconecte a conta ${ondeConectar}.`,
                };
            }
            return { estado: 'ok', mensagem: 'Conectada pelo gerenciador de credenciais.' };
        } catch (err) {
            return (
                semCredencial(err, 'Google') ?? {
                    estado: 'erro',
                    mensagem: `Não foi possível validar a conta Google: ${descrever(err)}`,
                }
            );
        }
    };

    return {
        status: () => current,

        refresh() {
            pending ??= (async () => {
                try {
                    const [zoom, google] = await Promise.all([checkZoom(), checkGoogle()]);
                    current = {
                        pronto: zoom.estado === 'ok' && google.estado === 'ok',
                        zoom,
                        google,
                        verificadoEm: now().toISOString(),
                    };
                    return current;
                } finally {
                    pending = undefined;
                }
            })();
            return pending;
        },

        invalidar() {
            current = { ...current, pronto: false };
        },
    };
}
