import { describe, expect, mock, test } from 'bun:test';
import FeatureFlagsService from '../src/services/featureFlags.service';
import { FlagNotFoundError, GuildNotFoundError } from '../src/types/errors.types';
import { DEFAULT_FEATURE_FLAGS } from '../src/utils/constants/flagsConstants';

function setup({ guilds = [] as string[], records = [] as any[], cache = {} as any } = {}) {
    const flags = {
        getAllFeatureFlagsRaw: mock(async () => records),
        getAllFeatureFlags: mock(async () => cache),
        updateManyFeatureFlags: mock(async (_: any) => {}),
        updateFlagByGuildId: mock(async () => {}),
        deleteFeatureFlag: mock(async () => {}),
        saveDefaultFeatureFlags: mock(async () => {}),
    };
    const guildsRepo = { getAllGuilds: mock(async () => guilds.map((guild_id) => ({ guild_id }))) };
    return { flags, service: new FeatureFlagsService(flags as any, guildsRepo as any) };
}

describe('FeatureFlagsService', () => {
    test('fillFlags cria as flags padrão só para servidores sem registro', async () => {
        const { service, flags } = setup({ guilds: ['1', '2'], records: [{ guild_id: '1', flags: {} }] });
        await service.fillFlags();
        expect(flags.updateManyFeatureFlags).toHaveBeenCalledWith([
            { guildId: '2', flags: { ...DEFAULT_FEATURE_FLAGS } },
        ]);
    });

    test('fillFlags não grava quando não falta nenhum servidor', async () => {
        const { service, flags } = setup({ guilds: ['1'], records: [{ guild_id: '1', flags: {} }] });
        await service.fillFlags();
        expect(flags.updateManyFeatureFlags).not.toHaveBeenCalled();
    });

    test('checkFlags adiciona flags novas, remove obsoletas e preserva valores', async () => {
        const { service, flags } = setup({
            records: [{ guild_id: '1', flags: { comando_exec: true, flag_antiga: true } }],
        });
        await service.checkFlags();
        expect(flags.updateManyFeatureFlags).toHaveBeenCalledWith([
            { guildId: '1', flags: { ...DEFAULT_FEATURE_FLAGS, comando_exec: true } },
        ]);
    });

    test('checkFlags não grava sem registros ou sem mudanças', async () => {
        for (const records of [[], [{ guild_id: '1', flags: { ...DEFAULT_FEATURE_FLAGS } }]]) {
            const { service, flags } = setup({ records });
            await service.checkFlags();
            expect(flags.updateManyFeatureFlags).not.toHaveBeenCalled();
        }
    });

    test('setFlag atualiza o cache e o repositório', async () => {
        const { service, flags } = setup({ cache: { '1': { comando_exec: false } } });
        await service.syncFlags();
        await service.setFlag('1', 'comando_exec', true);
        expect(service.isEnabled('1', 'comando_exec')).toBe(true);
        expect(await service.getFlagsByGuildId('1')).toEqual({ comando_exec: true });
        expect(flags.updateFlagByGuildId).toHaveBeenCalledWith('1', 'comando_exec', true);
    });

    test('rejeita servidor ou flag desconhecidos', async () => {
        const { service } = setup({ cache: { '1': {} } });
        await service.syncFlags();
        expect(() => service.isEnabled('9', 'x')).toThrow(GuildNotFoundError);
        expect(() => service.isEnabled('1', 'x')).toThrow(FlagNotFoundError);
        expect(service.setFlag('9', 'x', true)).rejects.toThrow(GuildNotFoundError);
        expect(service.setFlag('1', 'x', true)).rejects.toThrow(FlagNotFoundError);
        expect(service.getFlagsByGuildId('9')).rejects.toThrow(GuildNotFoundError);
        expect(service.deleteFlag('x')).rejects.toThrow(FlagNotFoundError);
    });

    test('deleteFlag remove a flag de todos os servidores', async () => {
        const { service, flags } = setup({ cache: { '1': { comando_exec: true }, '2': {} } });
        await service.syncFlags();
        await service.deleteFlag('comando_exec');
        expect(await service.getAllFlags()).toEqual({ '1': {}, '2': {} });
        expect(flags.deleteFeatureFlag).toHaveBeenCalledWith('comando_exec');
    });

    test('saveDefaultFeatureFlags popula o cache do servidor novo', async () => {
        const { service, flags } = setup();
        await service.saveDefaultFeatureFlags('1');
        expect(await service.getFlagsByGuildId('1')).toEqual({ ...DEFAULT_FEATURE_FLAGS });
        expect(flags.saveDefaultFeatureFlags).toHaveBeenCalledWith('1');
    });
});
