import './env.mock';
import { describe, expect, mock, test } from 'bun:test';

const { default: EventService } = await import('../src/services/event.service');

const HOUR = 60 * 60 * 1000;

function setup(status = 'scheduled', enabled = true) {
    const provider = {
        listEvents: mock(async () => []),
        createEvent: mock(async (dto: any) => `evento-${dto.guildId}`),
        removeEvent: mock(async () => {}),
        getEventStatus: mock(async () => status),
        setEventStatus: mock(async () => {}),
    };
    const flags = { isEnabled: () => enabled };
    return { provider, service: new EventService(provider as any, flags as any) };
}

const event = (topic: string, startedAgo: number) =>
    ({ guildId: '1', topic, scheduledStart: new Date(Date.now() - startedAgo) }) as any;

describe('EventService', () => {
    test('cria o evento em cada servidor', async () => {
        const { service } = setup();
        expect(await service.createEvent({ guilds: ['1', '2'] } as any)).toEqual(['evento-1', 'evento-2']);
        expect(await service.listEvents()).toEqual([]);
    });

    test('remove o evento pelo provider', async () => {
        const { service, provider } = setup();
        await service.removeEvent('1', 'e');
        expect(provider.removeEvent).toHaveBeenCalledWith('1', 'e');
    });

    test('inicia grupo de estudos que já passou do horário', async () => {
        const { service, provider } = setup('scheduled');
        const started = event('1ADJT - Grupo de estudos', HOUR);
        await service.autoStart([started]);
        expect(provider.setEventStatus).toHaveBeenCalledWith(started, 'active');
    });

    test('encerra grupo de estudos após a duração máxima', async () => {
        const { service, provider } = setup('active');
        const old = event('1ADJT - Grupo de estudos', 3 * HOUR);
        await service.autoStart([old]);
        expect(provider.setEventStatus).toHaveBeenCalledWith(old, 'completed');
    });

    test('ignora flag desligada, outros eventos e tópico sem nome', async () => {
        for (const [enabled, topic] of [
            [false, '1ADJT - Grupo de estudos'],
            [true, '1ADJT - Live'],
            [true, 'sem separador'],
        ] as const) {
            const { service, provider } = setup('scheduled', enabled);
            await service.autoStart([event(topic, HOUR)]);
            expect(provider.setEventStatus).not.toHaveBeenCalled();
        }
    });
});
