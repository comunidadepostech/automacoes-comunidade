import env from '../config/env.ts';
import type ILoggerService from '../types/services/loggerService.interface.ts';
import type IFeatureFlagsRepository from '../types/repositories/featureFlagsRepository.interface.ts';
import type IGuildsRepository from '../types/repositories/guildsRepository.interface.ts';
import type ICommandHashRepository from '../types/repositories/commandHashRepository.interface.ts';
import type IWarningRepository from '../types/repositories/warningRepository.interface.ts';
import DatabaseConnection from './database/drizzle.client.ts';
import SqliteConnection from './database/sqlite.client.ts';
import FeatureFlagsRepository from './database/repositories/featureFlags.repository.ts';
import GuildsRepository from './database/repositories/guilds.repository.ts';
import CommandHashRepository from './database/repositories/commandHash.repository.ts';
import WarningRepository from './database/repositories/warning.repository.ts';
import SqliteFeatureFlagsRepository from './database/repositories/sqlite/featureFlags.repository.ts';
import SqliteGuildsRepository from './database/repositories/sqlite/guilds.repository.ts';
import SqliteCommandHashRepository from './database/repositories/sqlite/commandHash.repository.ts';
import SqliteWarningRepository from './database/repositories/sqlite/warning.repository.ts';

export type Persistence = {
    featureFlagsRepository: IFeatureFlagsRepository;
    guildsRepository: IGuildsRepository;
    commandHashRepository: ICommandHashRepository;
    warningRepository: IWarningRepository;
    disconnect: () => Promise<void>;
};

/**
 * Monta o banco de dados do bot (servidores, feature flags, hashes dos comandos e avisos de eventos).
 *
 * - SLIM: SQLite local, criado sozinho na primeira execução.
 * - Normal: PostgreSQL (DATABASE_URL).
 */
export default async function createPersistence(logger: ILoggerService): Promise<Persistence> {
    if (env.SLIM) {
        logger.info('SLIM mode enabled: using the local SQLite database');

        const connection = new SqliteConnection(logger, env.SQLITE_PATH);
        const database = await connection.connect();

        return {
            featureFlagsRepository: new SqliteFeatureFlagsRepository(database),
            guildsRepository: new SqliteGuildsRepository(database),
            commandHashRepository: new SqliteCommandHashRepository(database),
            warningRepository: new SqliteWarningRepository(database),
            disconnect: () => connection.disconnect(),
        };
    }

    const connection = new DatabaseConnection(logger, env.DATABASE_URL);
    const database = await connection.connect();

    return {
        featureFlagsRepository: new FeatureFlagsRepository(database),
        guildsRepository: new GuildsRepository(database),
        commandHashRepository: new CommandHashRepository(database),
        warningRepository: new WarningRepository(database),
        disconnect: () => connection.disconnect(),
    };
}
