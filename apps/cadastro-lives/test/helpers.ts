import { mock } from 'bun:test';
import type { Deps } from '../src/service';
import type { CreateMeetingInput } from '../src/clients/zoom';
import type { CreateCalendarEventInput } from '../src/clients/googleCalendar';
import type { CreateDiscordEventInput } from '../src/clients/discord';

export const NOW = new Date('2026-11-03T12:00:00.000-03:00');
export const TOKEN = 'token-de-teste-com-tamanho-ok';

export const validParams = (over: Record<string, string> = {}): Record<string, string> => ({
    fase: '3',
    tema: 'Arquitetura de microsserviços',
    tipo_evento: 'Live',
    email_host: 'host@fiap.com.br, cohost@fiap.com.br',
    email_convidado: 'convidado@empresa.com',
    email_coordenador: 'coord@fiap.com.br',
    email_turma: 'turma1@fiap.com.br',
    turma: '1SOAT',
    ano: '2026',
    mes: '11',
    dia: '10',
    hora_inicio: '19:00',
    hora_fim: '20:30',
    ...over,
});

export function fakeDeps(over: Partial<{ zoomFail: boolean; calendarFail: boolean; discordFail: boolean }> = {}) {
    const deps = {
        zoom: {
            createMeeting: mock(async (_input: CreateMeetingInput) => {
                if (over.zoomFail) throw new Error('zoom down');
                return { id: 'z-1', joinUrl: 'https://zoom.us/j/123' };
            }),
            deleteMeeting: mock(async (_id: string) => {}),
        },
        calendar: {
            createEvent: mock(async (_input: CreateCalendarEventInput): Promise<{ id: string; htmlLink?: string }> => {
                if (over.calendarFail) throw new Error('google down');
                return { id: 'c-1', htmlLink: 'https://calendar.google.com/e/c-1' };
            }),
            deleteEvent: mock(async (_id: string) => {}),
        },
        discord: {
            createEvent: mock(async (_input: CreateDiscordEventInput): Promise<{ id?: string }> => {
                if (over.discordFail) throw new Error('discord down');
                return { id: 'd-1' };
            }),
        },
        comunidadeEmail: 'comunidade.postech@fiap.com.br',
        logger: { error: mock(() => {}), warn: mock(() => {}) },
    } satisfies Deps;
    return deps;
}
