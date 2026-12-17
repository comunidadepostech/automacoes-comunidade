import { describe, expect, mock, test } from 'bun:test';
import GuildService from '../src/services/guild.service';
import { InvalidCourseNameError } from '../src/types/errors.types';

function setup() {
    const stored = [
        { guild_id: '1', guild_name: 'ADJT', clusters: 'a, b' },
        { guild_id: '2', guild_name: 'SOAT', clusters: null },
    ];
    const guilds = {
        getAllGuilds: mock(async () => [...stored]),
        addGuild: mock(async (guild_id: string) => void stored.push({ guild_id, guild_name: '', clusters: '' })),
        getGuildIdByCourse: mock(async (name: string) => stored.find((g) => g.guild_name === name)),
    };
    const flags = { saveDefaultFeatureFlags: mock(async () => {}) };
    return { guilds, flags, service: new GuildService(guilds as any, flags as any) };
}

describe('GuildService', () => {
    test('filtra servidores e clusters pelo cache', async () => {
        const { service } = setup();
        await service.syncGuilds();
        expect(await service.getGuildIdsByClusters(['b'])).toEqual(['1']);
        expect(await service.getClustersByGuildId('1')).toBe('a, b');
    });

    test('saveNewGuild grava o servidor e as flags padrão', async () => {
        const { service, flags } = setup();
        await service.saveNewGuild('3');
        expect(flags.saveDefaultFeatureFlags).toHaveBeenCalledWith('3');
        expect(await service.getClustersByGuildId('3')).toBe('');
    });

    test('registerMissingGuilds cadastra só os que faltam', async () => {
        const { service, guilds } = setup();
        expect(await service.registerMissingGuilds(['1', '3'])).toEqual(['3']);
        expect(await service.registerMissingGuilds(['1'])).toEqual([]);
        expect(guilds.addGuild).toHaveBeenCalledTimes(1);
    });

    test('getGuildIdByCourseName falha para curso desconhecido', async () => {
        const { service } = setup();
        expect(await service.getGuildIdByCourseName('ADJT')).toBe('1');
        expect(service.getGuildIdByCourseName('X')).rejects.toThrow(InvalidCourseNameError);
    });
});
