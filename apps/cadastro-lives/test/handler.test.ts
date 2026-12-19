import { describe, expect, test } from 'bun:test';
import { createApplicationHandler, createHandler } from '../src/handler';
import { CredencialIndisponivelError } from '@comunidade/shared/credenciais';
import { ZoomMissingScopesError } from '../src/clients/zoom';
import { createConnectionManager } from '../src/connections';
import { IntegrationError } from '@comunidade/shared/errors';
import { fakeDeps, NOW, TOKEN, validParams } from './helpers';

const setup = (over?: Parameters<typeof fakeDeps>[0]) => {
    const deps = fakeDeps(over);
    const handle = createHandler({
        env: { CADASTRO_TOKEN: TOKEN },
        deps,
        now: () => NOW,
    });
    return { deps, handle };
};
const get = (params: Record<string, string>) =>
    new Request(`https://x.test/cadastrarLive?${new URLSearchParams(params)}`);

describe('handler', () => {
    test('token ausente ou errado → 401', async () => {
        const { handle, deps } = setup();
        expect((await handle(get(validParams()))).status).toBe(401);
        expect((await handle(get(validParams({ token: 'errado' })))).status).toBe(401);
        expect(deps.zoom.createMeeting).not.toHaveBeenCalled();
    });

    test('token via Authorization: Bearer também é aceito', async () => {
        const { handle } = setup();
        const req = new Request(`https://x.test/?${new URLSearchParams(validParams())}`, {
            headers: { Authorization: `Bearer ${TOKEN}` },
        });
        expect((await handle(req)).status).toBe(201);
    });

    test('dados inválidos → 422 com a lista de campos', async () => {
        const { handle } = setup();
        const res = await handle(get(validParams({ token: TOKEN, tema: '', tipo_evento: 'X' })));
        expect(res.status).toBe(422);
        const body = (await res.json()) as { detalhes: { campo: string }[] };
        expect(body.detalhes.map((d) => d.campo)).toEqual(expect.arrayContaining(['tema', 'tipo_evento']));
    });

    test('sem link do zoom: cria reunião, calendário e discord', async () => {
        const { handle, deps } = setup();
        const res = await handle(get(validParams({ token: TOKEN })));
        expect(res.status).toBe(201);
        expect(await res.json()).toMatchObject({
            linkZoom: 'https://zoom.us/j/123',
            zoomMeetingId: 'z-1',
            calendarEventId: 'c-1',
            discordEventId: 'd-1',
        });

        expect(deps.zoom.createMeeting).toHaveBeenCalledWith({
            topic: '1SOAT - Arquitetura de microsserviços',
            startTimeLocal: '2026-11-10T19:00:00',
            timezone: 'America/Sao_Paulo',
            durationMinutes: 90,
            alternativeHosts: ['turma1@fiap.com.br'],
            autoRecording: 'cloud',
        });
        expect(deps.calendar.createEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                summary: '[1SOAT] Arquitetura de microsserviços',
                description: 'https://zoom.us/j/123',
                attendees: [
                    'host@fiap.com.br',
                    'cohost@fiap.com.br',
                    'convidado@empresa.com',
                    'coord@fiap.com.br',
                    'comunidade.postech@fiap.com.br',
                ],
            }),
        );
    });

    test('grupo de estudos não grava', async () => {
        const { handle, deps } = setup();
        await handle(get(validParams({ token: TOKEN, tipo_evento: 'Grupo de estudos' })));
        expect(deps.zoom.createMeeting.mock.calls[0]![0]).toMatchObject({
            autoRecording: 'none',
        });
    });

    test('com link do zoom: não cria reunião e usa o link no calendário', async () => {
        const { handle, deps } = setup();
        const res = await handle(get(validParams({ token: TOKEN, link_do_zoom: 'https://zoom.us/j/999' })));
        expect(res.status).toBe(201);
        expect(deps.zoom.createMeeting).not.toHaveBeenCalled();
        expect(deps.calendar.createEvent.mock.calls[0]![0]).toMatchObject({
            description: 'https://zoom.us/j/999',
        });
    });

    test('POST com JSON funciona igual', async () => {
        const { handle } = setup();
        const req = new Request('https://x.test/cadastrarLive', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(validParams({ token: TOKEN })),
        });
        expect((await handle(req)).status).toBe(201);
    });
});

const setupApp = (over: { zoomOk?: boolean; googleToken?: boolean } = {}) => {
    const state = { connected: over.googleToken ?? false, zoomOk: over.zoomOk ?? true };
    const connections = createConnectionManager({
        zoom: {
            checkConnection: async () => {
                if (!state.zoomOk) throw new ZoomMissingScopesError(['meeting:write:meeting:admin']);
            },
        },
        google: {
            token: async () => {
                if (!state.connected) {
                    throw new CredencialIndisponivelError(
                        'google',
                        'NAO_CONECTADO',
                        'Conta Google ainda não conectada.',
                        503,
                    );
                }
                return { token: 'tk', escopos: ['https://www.googleapis.com/auth/calendar.events'] };
            },
        },
        paginaCredenciais: 'https://credenciais.example.com/',
        logger: { error: () => {}, warn: () => {}, info: () => {} },
    });
    const deps = fakeDeps();
    const handle = createApplicationHandler({
        env: { CADASTRO_TOKEN: TOKEN },
        deps,
        connections,
        paginaCredenciais: 'https://credenciais.example.com/',
    });
    return { state, connections, deps, handle };
};

describe('página de status', () => {
    test('mostra o que falta e aponta para o gerenciador de credenciais', async () => {
        const { handle, state } = setupApp();
        const pendente = await (await handle(new Request('https://lives.example.com/'))).text();
        expect(pendente).toContain('Conta Google ainda não conectada.');
        expect(pendente).toContain('href="https://credenciais.example.com/"');
        state.connected = true;
        expect(await (await handle(new Request('https://lives.example.com/'))).text()).toContain('Tudo pronto');
    });

    test('conta que cai no gerenciador volta a bloquear depois de invalidar', async () => {
        const { handle, state, connections } = setupApp({ googleToken: true });
        expect((await connections.refresh()).pronto).toBe(true);
        state.connected = false;
        connections.invalidar();
        expect((await handle(new Request('https://x.test/ready'))).status).toBe(503);
    });
});

describe('contas conectadas antes do cadastro', () => {
    test('bloqueia o cadastro com 503 até Zoom e Google estarem conectados', async () => {
        const { state, deps, handle } = setupApp({ googleToken: false });
        const req = () =>
            new Request(
                `https://x.test/cadastrarLive?${new URLSearchParams({ ...validParams({ ano: '2099' }), token: TOKEN })}`,
            );

        const blocked = await handle(req());
        expect(blocked.status).toBe(503);
        expect(await blocked.json()).toMatchObject({
            erro: 'CONTAS_NAO_CONECTADAS',
            detalhes: { zoom: 'ok', google: 'pendente' },
        });
        expect((await handle(new Request('https://x.test/ready'))).status).toBe(503);
        expect(deps.zoom.createMeeting).not.toHaveBeenCalled();

        state.connected = true;
        expect((await handle(new Request('https://x.test/ready'))).status).toBe(200);
        expect((await handle(req())).status).toBe(201);
    });

    test('app do Zoom sem permissão mantém o cadastro bloqueado', async () => {
        const { handle } = setupApp({ googleToken: true, zoomOk: false });
        const home = await handle(new Request('https://lives.example.com/'));
        const text = await home.text();
        expect(text).toContain('não tem permissão para criar e apagar reuniões');
        const ready = await handle(new Request('https://x.test/ready'));
        expect(await ready.json()).toMatchObject({ pronto: false, zoom: 'erro', google: 'ok' });
    });
});

describe('respostas para o navegador', () => {
    const browser = (params: Record<string, string>) =>
        new Request(`https://x.test/cadastrarLive?${new URLSearchParams(params)}`, {
            headers: { Accept: 'text/html,application/xhtml+xml' },
        });

    test('sucesso vira página com resumo e links', async () => {
        const { handle } = setup();
        const res = await handle(browser({ ...validParams(), token: TOKEN }));
        expect(res.status).toBe(201);
        expect(res.headers.get('content-type')).toContain('text/html');
        const page = await res.text();
        expect(page).toContain('Evento cadastrado');
        expect(page).toContain('Arquitetura de microsserviços');
        expect(page).toContain('terça-feira, 10 de novembro de 2026');
        expect(page).toContain('href="https://zoom.us/j/123"');
        expect(page).toContain('href="https://calendar.google.com/e/c-1"');
    });

    test('dados inválidos listam os campos com nomes legíveis', async () => {
        const { handle } = setup();
        const res = await handle(browser({ ...validParams({ email_host: 'nao-e-email', tema: '' }), token: TOKEN }));
        expect(res.status).toBe(422);
        const page = await res.text();
        expect(page).toContain('E-mail do(s) host(s)');
        expect(page).toContain('Tema');
    });

    test('falta de escopo no Zoom explica como resolver', async () => {
        const { handle, deps } = setup();
        deps.zoom.createMeeting.mockImplementationOnce(async () => {
            throw new IntegrationError(
                'zoom',
                'HTTP 400',
                400,
                '{"code":4711,"message":"Invalid access token, does not contain scopes"}',
            );
        });
        const res = await handle(browser({ ...validParams(), token: TOKEN }));
        expect(res.status).toBe(502);
        const page = await res.text();
        expect(page).toContain('O Zoom não deixou criar a reunião');
        expect(page).toContain('meeting:write:meeting:admin');
    });

    test('tema com HTML é escapado', async () => {
        const { handle } = setup();
        const page = await (
            await handle(browser({ ...validParams({ tema: '<script>x</script>' }), token: TOKEN }))
        ).text();
        expect(page).not.toContain('<script>x');
        expect(page).toContain('&lt;script&gt;');
    });

    test('integrações continuam recebendo JSON', async () => {
        const { handle } = setup();
        const res = await handle(
            new Request(
                `https://x.test/cadastrarLive?${new URLSearchParams({ ...validParams(), token: TOKEN, formato: 'json' })}`,
                {
                    headers: { Accept: 'text/html' },
                },
            ),
        );
        expect(res.headers.get('content-type')).toContain('application/json');
    });
});

describe('hosts e convidados', () => {
    test('convidado vazio ou ausente é aceito; vários hosts viram convites', async () => {
        const { handle, deps } = setup();
        const params = validParams({ email_host: 'a@fiap.com.br; b@fiap.com.br\nc@fiap.com.br', email_convidado: '' });
        expect((await handle(get({ ...params, token: TOKEN }))).status).toBe(201);
        const { email_convidado: _, ...semConvidado } = validParams();
        expect((await handle(get({ ...semConvidado, token: TOKEN }))).status).toBe(201);
        expect(deps.calendar.createEvent.mock.calls[0]![0].attendees).toEqual([
            'a@fiap.com.br',
            'b@fiap.com.br',
            'c@fiap.com.br',
            'coord@fiap.com.br',
            'comunidade.postech@fiap.com.br',
        ]);
    });

    test('parâmetro email_host repetido soma os hosts', async () => {
        const { handle, deps } = setup();
        const qs = new URLSearchParams({ ...validParams({ email_host: 'a@fiap.com.br' }), token: TOKEN });
        qs.append('email_host', 'b@fiap.com.br');
        expect((await handle(new Request(`https://x.test/cadastrarLive?${qs}`))).status).toBe(201);
        expect(deps.calendar.createEvent.mock.calls[0]![0].attendees).toContain('b@fiap.com.br');
        expect(deps.calendar.createEvent.mock.calls[0]![0].attendees).toContain('a@fiap.com.br');
    });

    test('JSON com lista de hosts', async () => {
        const { handle, deps } = setup();
        const res = await handle(
            new Request('https://x.test/cadastrarLive', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
                body: JSON.stringify({
                    ...validParams(),
                    email_host: ['a@fiap.com.br', 'b@fiap.com.br'],
                    email_convidado: null,
                }),
            }),
        );
        expect(res.status).toBe(201);
        expect(deps.calendar.createEvent.mock.calls[0]![0].attendees.slice(0, 2)).toEqual([
            'a@fiap.com.br',
            'b@fiap.com.br',
        ]);
    });
});

describe('rollback', () => {
    test('zoom falha → nada a desfazer', async () => {
        const { handle, deps } = setup({ zoomFail: true });
        const res = await handle(get(validParams({ token: TOKEN })));
        expect(res.status).toBe(502);
        expect(deps.calendar.createEvent).not.toHaveBeenCalled();
        expect(deps.zoom.deleteMeeting).not.toHaveBeenCalled();
    });

    test('calendário falha → apaga a reunião criada', async () => {
        const { handle, deps } = setup({ calendarFail: true });
        expect((await handle(get(validParams({ token: TOKEN })))).status).toBe(502);
        expect(deps.zoom.deleteMeeting).toHaveBeenCalledWith('z-1');
        expect(deps.calendar.deleteEvent).not.toHaveBeenCalled();
    });

    test('discord falha → apaga evento e reunião', async () => {
        const { handle, deps } = setup({ discordFail: true });
        expect((await handle(get(validParams({ token: TOKEN })))).status).toBe(502);
        expect(deps.calendar.deleteEvent).toHaveBeenCalledWith('c-1');
        expect(deps.zoom.deleteMeeting).toHaveBeenCalledWith('z-1');
    });

    test('discord falha com link próprio → apaga só o evento', async () => {
        const { handle, deps } = setup({ discordFail: true });
        await handle(get(validParams({ token: TOKEN, link_do_zoom: 'https://zoom.us/j/999' })));
        expect(deps.calendar.deleteEvent).toHaveBeenCalledWith('c-1');
        expect(deps.zoom.deleteMeeting).not.toHaveBeenCalled();
    });

    test('falha no rollback é reportada sem esconder o erro original', async () => {
        const { handle, deps } = setup({ discordFail: true });
        deps.calendar.deleteEvent.mockImplementation(async () => {
            throw new Error('não deu');
        });
        const res = await handle(get(validParams({ token: TOKEN })));
        expect(res.status).toBe(502);
        expect(await res.json()).toMatchObject({
            detalhes: { rollbackIncompleto: ['calendar:c-1'] },
        });
        expect(deps.zoom.deleteMeeting).toHaveBeenCalledWith('z-1');
    });
});
