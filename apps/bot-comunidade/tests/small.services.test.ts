import { describe, expect, mock, test } from 'bun:test';
import ChannelService from '../src/services/channel.service';
import RoleService from '../src/services/role.service';

describe('RoleService', () => {
    test('busca o id do cargo pelo nome', async () => {
        const roles = { getRoleIdByName: mock(async () => 'id') };
        const service = new RoleService(roles as any);

        expect(await service.getRoleIdByName('g', 'x')).toBe('id');
        expect(roles.getRoleIdByName).toHaveBeenCalledWith('g', 'x');
    });
});

describe('ChannelService', () => {
    test('lista canais, com filtro opcional por nome', async () => {
        const all = [{ name: 'avisos' }, { name: 'vagas' }];
        const service = new ChannelService({ getChannelsByGuildId: async () => all } as any);
        expect((await service.getAllChannelsByGuildId('g')).length).toBe(2);
        expect((await service.getAllChannelsByGuildId('g', { filterByName: 'vag' })).length).toBe(1);
    });
});
