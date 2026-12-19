import { AppError, descrever, IntegrationError } from '@comunidade/shared/errors';
import { TIMEZONE, type LiveInput } from './schema';
import type { ZoomClient } from './clients/zoom';
import type { CalendarClient } from './clients/googleCalendar';
import type { DiscordClient } from './clients/discord';

export interface Deps {
    zoom: ZoomClient;
    calendar: CalendarClient;
    discord: DiscordClient;
    /** Sempre adicionado como convidado no calendário. */
    comunidadeEmail: string;
    logger?: Pick<Console, 'error' | 'warn'>;
}

export interface CadastroResultado {
    linkZoom: string;
    zoomMeetingId?: string;
    calendarEventId: string;
    calendarLink?: string;
    discordEventId?: string;
}

/** Detalhes do erro 502: qual integração falhou e o que não deu para desfazer. */
export interface FalhaCadastro {
    servico?: string;
    rollbackIncompleto?: string[];
}

/**
 * Fluxo:
 *  1. Se não veio link do Zoom, cria a reunião (gravação em nuvem, exceto "Grupo de estudos").
 *  2. Cria o evento no Google Calendar com host, convidados, coordenador e a comunidade.
 *  3. Cria o evento no Discord.
 *  Se qualquer passo falhar, desfaz o que foi criado (evento do calendário e reunião do Zoom).
 */
export async function cadastrarLive(input: LiveInput, deps: Deps): Promise<CadastroResultado> {
    const log = deps.logger ?? console;
    const titulo = `[${input.turma}] ${input.tema}`;
    let zoomMeetingId: string | undefined;
    let calendarEventId: string | undefined;

    try {
        let linkZoom = input.linkZoom;
        if (!linkZoom) {
            const meeting = await deps.zoom.createMeeting({
                topic: `${input.turma} - ${input.tema}`,
                startTimeLocal: `${input.data}T${input.horaInicio}:00`,
                timezone: TIMEZONE,
                durationMinutes: input.duracaoMinutos,
                alternativeHosts: [input.emailTurma],
                autoRecording: input.tipoEvento === 'Grupo de estudos' ? 'none' : 'cloud',
            });
            zoomMeetingId = meeting.id;
            linkZoom = meeting.joinUrl;
        }

        const evento = await deps.calendar.createEvent({
            summary: titulo,
            description: linkZoom,
            startIso: input.isoInicio,
            endIso: input.isoFim,
            timezone: TIMEZONE,
            attendees: [...input.emailsHost, ...input.emailsConvidados, input.emailCoordenador, deps.comunidadeEmail],
        });
        calendarEventId = evento.id;

        const discord = await deps.discord.createEvent({
            nome: titulo,
            descricao: input.tema,
            tipoEvento: input.tipoEvento,
            turma: input.turma,
            fase: input.fase,
            inicio: input.isoInicio,
            fim: input.isoFim,
            local: linkZoom,
        });

        return {
            linkZoom,
            zoomMeetingId,
            calendarEventId: evento.id,
            calendarLink: evento.htmlLink,
            discordEventId: discord.id,
        };
    } catch (err) {
        log.error(`cadastro falhou, iniciando rollback: ${descrever(err)}`);
        const falhasRollback = await rollback(deps, { zoomMeetingId, calendarEventId });
        const detalhes: FalhaCadastro = {
            servico: err instanceof IntegrationError ? err.service : undefined,
            ...(falhasRollback.length ? { rollbackIncompleto: falhasRollback } : {}),
        };
        throw new AppError(
            502,
            'INTEGRACAO_FALHOU',
            'Não foi possível cadastrar o evento; as alterações parciais foram desfeitas.',
            detalhes,
            { cause: err },
        );
    }
}

/** Desfaz na ordem inversa da criação. Nunca lança; devolve o que não conseguiu desfazer. */
async function rollback(deps: Deps, created: { zoomMeetingId?: string; calendarEventId?: string }): Promise<string[]> {
    const log = deps.logger ?? console;
    const falhas: string[] = [];

    if (created.calendarEventId) {
        await deps.calendar.deleteEvent(created.calendarEventId).catch((e) => {
            log.error(`rollback: falha ao remover evento ${created.calendarEventId} do calendário: ${descrever(e)}`);
            falhas.push(`calendar:${created.calendarEventId}`);
        });
    }
    if (created.zoomMeetingId) {
        await deps.zoom.deleteMeeting(created.zoomMeetingId).catch((e) => {
            log.error(`rollback: falha ao remover reunião ${created.zoomMeetingId} do Zoom: ${descrever(e)}`);
            falhas.push(`zoom:${created.zoomMeetingId}`);
        });
    }
    return falhas;
}
