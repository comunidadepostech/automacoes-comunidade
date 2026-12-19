import { describe, expect, test } from 'bun:test';
import { createZoomClient, ZoomMissingScopesError } from '../src/clients/zoom';
import { createGoogleCalendarClient } from '../src/clients/googleCalendar';
import { chamadaAutenticada, createCredenciaisClient } from '@comunidade/shared/credenciais';
import { createDiscordClient } from '../src/clients/discord';
import { IntegrationError } from '@comunidade/shared/errors';

type Call = { url: string; init?: RequestInit };
const fakeFetch = (responder: (c: Call) => Response) => {
    const calls: Call[] = [];
    const fn = async (url: string | URL | Request, init?: RequestInit) => {
        const call = { url: String(url), init };
        calls.push(call);
        return responder(call);
    };
    return { fn, calls };
};
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

const zoomToken = (escopos: string[] = []) => {
    let n = 0;
    const pedidos: (boolean | undefined)[] = [];
    const token = async (o?: { renovar?: boolean }) => {
        pedidos.push(o?.renovar);
        return { token: `tk${++n}`, escopos };
    };
    return { token, pedidos };
};
const meetingInput = {
    topic: 't',
    startTimeLocal: '2026-11-10T19:00:00',
    timezone: 'America/Sao_Paulo',
    durationMinutes: 60,
    alternativeHosts: ['x@y.com'],
    autoRecording: 'cloud' as const,
};

describe('zoom client', () => {
    test('cria reunião com o token do gerenciador', async () => {
        const { fn, calls } = fakeFetch(() => ok({ id: 123, join_url: 'https://zoom.us/j/123' }));
        const zoom = createZoomClient({ token: zoomToken().token }, fn);
        expect(await zoom.createMeeting(meetingInput)).toEqual({ id: '123', joinUrl: 'https://zoom.us/j/123' });
        expect(new Headers(calls[0]!.init!.headers).get('authorization')).toBe('Bearer tk1');
        expect(JSON.parse(String(calls[0]!.init!.body))).toMatchObject({
            type: 2,
            duration: 60,
            settings: { auto_recording: 'cloud' },
        });
    });

    test('erro HTTP vira IntegrationError', async () => {
        const { fn } = fakeFetch(() => new Response('nope', { status: 404 }));
        const zoom = createZoomClient({ token: zoomToken().token }, fn);
        expect(zoom.deleteMeeting('1')).rejects.toBeInstanceOf(IntegrationError);
    });

    test('acusa escopos faltando e pede token novo na próxima verificação', async () => {
        const t = zoomToken(['user:read:user:admin']);
        const zoom = createZoomClient({ token: t.token }, fakeFetch(() => ok({})).fn);
        const err = await zoom.checkConnection().catch((e) => e);
        expect(err).toBeInstanceOf(ZoomMissingScopesError);
        expect(err.missing).toEqual(['meeting:write:meeting:admin', 'meeting:delete:meeting:admin']);
        await zoom.checkConnection().catch(() => {});
        expect(t.pedidos).toEqual([false, true]);
    });

    test('aceita escopos granulares', async () => {
        const t = zoomToken(['meeting:write:meeting:admin', 'meeting:delete:meeting:admin']);
        await createZoomClient({ token: t.token }, fakeFetch(() => ok({})).fn).checkConnection();
    });

    test('token sem escopo (4711) é renovado e a criação repetida', async () => {
        let meetings = 0;
        const { fn } = fakeFetch(() =>
            ++meetings === 1
                ? new Response('{"code":4711,"message":"Invalid access token, does not contain scopes"}', {
                      status: 400,
                  })
                : ok({ id: 9, join_url: 'https://zoom.us/j/9' }),
        );
        const t = zoomToken();
        const zoom = createZoomClient({ token: t.token }, fn);
        expect((await zoom.createMeeting(meetingInput)).id).toBe('9');
        expect(t.pedidos).toEqual([undefined, true]);
    });
});

describe('google calendar client', () => {
    const input = {
        summary: 's',
        description: 'd',
        startIso: '2026-11-10T19:00:00.000-03:00',
        endIso: '2026-11-10T20:00:00.000-03:00',
        timezone: 'America/Sao_Paulo',
        attendees: ['a@b.com', 'A@b.com', 'c@d.com'],
    };

    test('cria evento com sendUpdates=all e convidados sem duplicatas', async () => {
        const { fn, calls } = fakeFetch(() => ok({ id: 'ev1' }));
        const cal = createGoogleCalendarClient(
            { authorized: (call) => call('tk'), calendarId: 'comunidade.postech@gmail.com' },
            fn,
        );
        await cal.createEvent(input);
        expect(calls[0]!.url).toContain('comunidade.postech%40gmail.com/events?sendUpdates=all');
        expect(new Headers(calls[0]!.init!.headers).get('authorization')).toBe('Bearer tk');
        expect(JSON.parse(String(calls[0]!.init!.body)).attendees).toEqual([
            { email: 'a@b.com' },
            { email: 'c@d.com' },
        ]);
    });

    test('access token recusado (401) pede outro ao gerenciador e repete uma vez', async () => {
        let eventos = 0;
        const { fn } = fakeFetch(() =>
            ++eventos === 1 ? new Response('unauthorized', { status: 401 }) : ok({ id: 'ev1' }),
        );
        const pedidos: (boolean | undefined)[] = [];
        const cred = {
            token: async (_p: 'google' | 'zoom', o?: { renovar?: boolean }) => {
                pedidos.push(o?.renovar);
                return { token: `tk${pedidos.length}`, escopos: [] };
            },
        };
        const cal = createGoogleCalendarClient(
            { authorized: chamadaAutenticada(cred, 'google'), calendarId: 'cal' },
            fn,
        );
        expect((await cal.createEvent(input)).id).toBe('ev1');
        expect(pedidos).toEqual([undefined, true]);
    });
});

describe('discord client', () => {
    test('envia o contrato do webhook do bot e extrai o ID do evento', async () => {
        const { fn, calls } = fakeFetch(() => ok({ status: 'success', data: { eventId: 'event-1' } }));
        const d = createDiscordClient({ url: 'http://bot:9996/api/v3/event', token: 'webhook-token' }, fn);
        await expect(
            d.createEvent({
                nome: '[1SOAT] Arquitetura',
                descricao: 'Arquitetura',
                tipoEvento: 'Live',
                turma: '1SOAT',
                inicio: '2026-11-10T19:00:00.000-03:00',
                fim: '2026-11-10T20:30:00.000-03:00',
                local: 'https://zoom.us/j/123',
            }),
        ).resolves.toEqual({ id: 'event-1' });

        expect(calls[0]!.url).toBe('http://bot:9996/api/v3/event');
        expect(calls[0]!.init!.headers).toMatchObject({ Authorization: 'Bearer webhook-token' });
        expect(JSON.parse(String(calls[0]!.init!.body))).toEqual({
            turma: '1SOAT',
            nomeEvento: 'Arquitetura',
            tipo: 'Live',
            data_hora: '2026-11-10T19:00:00.000-03:00',
            link: 'https://zoom.us/j/123',
            fim: '2026-11-10T20:30:00.000-03:00',
        });
    });

    test('aceita resposta vazia', async () => {
        const { fn } = fakeFetch(() => new Response(null, { status: 204 }));
        const d = createDiscordClient({ url: 'http://bot:9996/api/v3/event', token: 'webhook-token' }, fn);
        expect(
            await d.createEvent({
                nome: 'n',
                descricao: 'd',
                tipoEvento: 'Live',
                turma: 't',
                inicio: 'i',
                fim: 'f',
                local: 'l',
            }),
        ).toEqual({});
    });
});
