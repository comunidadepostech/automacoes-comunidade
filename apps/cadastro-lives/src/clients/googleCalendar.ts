import { z } from 'zod';
import { request, type FetchFn } from '@comunidade/shared/http';
import { IntegrationError } from '@comunidade/shared/errors';

export interface CreateCalendarEventInput {
    summary: string;
    description: string;
    startIso: string;
    endIso: string;
    timezone: string;
    attendees: string[];
}

export interface CalendarClient {
    createEvent(input: CreateCalendarEventInput): Promise<{ id: string; htmlLink?: string }>;
    deleteEvent(id: string): Promise<void>;
}

const EventResponse = z.object({
    id: z.string(),
    htmlLink: z.string().optional(),
});

export function createGoogleCalendarClient(
    cfg: {
        /** Executa a chamada com o access token do Google (vindo do gerenciador de credenciais). */
        authorized: (call: (token: string) => Promise<Response>) => Promise<Response>;
        calendarId: string;
    },
    fetchImpl: FetchFn = fetch,
): CalendarClient {
    const authorized = cfg.authorized;

    const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cfg.calendarId)}/events`;

    return {
        async createEvent(input) {
            const body = JSON.stringify({
                summary: input.summary,
                description: input.description,
                start: { dateTime: input.startIso, timeZone: input.timezone },
                end: { dateTime: input.endIso, timeZone: input.timezone },
                attendees: [...new Set(input.attendees.map((e) => e.toLowerCase()))].map((email) => ({ email })),
            });
            const res = await authorized((accessToken) =>
                request(fetchImpl, 'google-calendar', `${base}?sendUpdates=all`, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${accessToken}`,
                        'Content-Type': 'application/json',
                    },
                    body,
                }),
            );
            const parsed = EventResponse.safeParse(await res.json());
            if (!parsed.success) throw new IntegrationError('google-calendar', 'resposta inesperada ao criar evento');
            return parsed.data;
        },

        async deleteEvent(id) {
            await authorized((accessToken) =>
                request(fetchImpl, 'google-calendar', `${base}/${encodeURIComponent(id)}?sendUpdates=all`, {
                    method: 'DELETE',
                    headers: { Authorization: `Bearer ${accessToken}` },
                }),
            );
        },
    };
}
