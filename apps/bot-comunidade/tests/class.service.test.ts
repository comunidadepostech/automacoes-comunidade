import { describe, expect, mock, test } from 'bun:test';
import ClassService from '../src/services/class.service';
import { ChannelNotFoundError } from '../src/types/errors.types';
import { CLASS_CHANNELS, INITIAL_FORUM_POSTS, RULES_CHANNEL_NAME } from '../src/utils/constants/discordConstants';

function setup(rename = (name: string) => name) {
    const roles = {
        createRole: mock(async () => ({ id: 'cargo' })),
        getRoleIdByName: mock(async (_: string, name: string) => name),
    };
    const channels = {
        updateChannelPermissions: mock(async () => {}),
        getChannelByName: mock(async (_: string, name: string) => ({ id: name })),
        createChannel: mock(async (dto: any) => ({ id: dto.name, name: rename(dto.name) })),
    };
    const threads = { createThread: mock(async (..._: string[]) => {}) };
    const invites = { createInvite: mock(async () => 'https://discord.gg/x') };
    return {
        channels,
        threads,
        invites,
        service: new ClassService(roles as any, channels as any, threads as any, invites as any),
    };
}

describe('ClassService', () => {
    test('cria categoria, canais, tópicos e devolve o convite', async () => {
        const { service, channels, threads } = setup();
        expect(await service.createClass('1', '1ADJT', 'faq')).toBe('https://discord.gg/x');
        expect(channels.createChannel).toHaveBeenCalledTimes(CLASS_CHANNELS.length + 1);
        expect(threads.createThread).toHaveBeenCalledTimes(INITIAL_FORUM_POSTS.length);
        for (const [, , content] of threads.createThread.mock.calls) expect(content).not.toContain('{mention}');
    });

    test('anexa a imagem da composição de notas ao tópico correspondente', async () => {
        const { service, threads } = setup();
        await service.createClass('1', '1ADJT', 'faq');
        const calls = threads.createThread.mock.calls as unknown as [
            string,
            string,
            string,
            { name: string; data: Buffer }[] | undefined,
        ][];
        const notas = calls.find(([, title]) => title === 'Composição da Nota')!;
        expect(notas[3]).toHaveLength(1);
        expect(notas[3]![0]!.name).toBe('compos-notas.png');
        // assinatura de um PNG válido
        expect([...notas[3]![0]!.data.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
        // os demais tópicos não levam arquivo
        expect(calls.filter(([, title]) => title !== 'Composição da Nota').every((call) => call[3] === undefined)).toBe(
            true,
        );
    });

    test('cria o convite no canal de regras', async () => {
        const { service, channels, invites } = setup();
        await service.createClass('1', '1ADJT', 'faq');
        expect(channels.getChannelByName).toHaveBeenCalledWith('1', RULES_CHANNEL_NAME);
        expect(invites.createInvite).toHaveBeenCalledWith(0, 0, RULES_CHANNEL_NAME, 'cargo', {
            temporary: false,
            unique: true,
        });
    });

    test('falha se o canal de dúvidas não for criado', async () => {
        const { service } = setup(() => 'outro');
        expect(service.createClass('1', '1ADJT', 'faq')).rejects.toThrow(ChannelNotFoundError);
    });

    test('deleteClass ainda não remove nada', async () => {
        const { service, channels } = setup();
        await service.deleteClass('1', '1ADJT');
        expect(channels.createChannel).not.toHaveBeenCalled();
    });
});
