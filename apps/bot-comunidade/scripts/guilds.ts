/**
 * Cadastro dos servidores (guilds) do Discord, direto no banco que o bot usa.
 *
 *   bun run guilds list
 *   bun run guilds add <guild_id> <sigla> [clusters]     # cria ou atualiza (ex.: add 123456789 ADJT "cluster-a, cluster-b")
 *   bun run guilds remove <guild_id>
 *
 * O banco é o mesmo do bot: `SLIM=true` usa o SQLite de `SQLITE_PATH` (padrão ./data/slim.sqlite, criado se não
 * existir); caso contrário usa o PostgreSQL de `DATABASE_URL`. No Docker:
 *   docker compose exec bot bun run guilds list
 * O bot lê os servidores na inicialização: reinicie-o depois de alterar.
 */
import { eq } from 'drizzle-orm';
import SqliteConnection from '../src/infrastructure/database/sqlite.client.ts';
import { createPostgresDatabase } from '../src/db/index.ts';
import { guilds as pgGuilds } from '../src/db/schema.ts';
import { guilds as sqliteGuilds } from '../src/db/sqlite.schema.ts';
import type ILoggerService from '../src/types/services/loggerService.interface.ts';

type Guild = { guild_id: string; guild_name: string; clusters: string | null };
type Store = {
    list(): Promise<Guild[]>;
    upsert(guild: Guild): Promise<void>;
    remove(guildId: string): Promise<void>;
    close(): Promise<void>;
};

const quiet = { info: () => {}, warn: () => {}, debug: () => {}, error: console.error } as unknown as ILoggerService;

async function openStore(): Promise<Store> {
    if (process.env['SLIM'] === 'true') {
        const connection = new SqliteConnection(quiet, process.env['SQLITE_PATH'] || './data/slim.sqlite');
        const db = await connection.connect();

        return {
            list: async () => db.select().from(sqliteGuilds).all(),
            upsert: async (guild) => {
                db.insert(sqliteGuilds)
                    .values(guild)
                    .onConflictDoUpdate({
                        target: sqliteGuilds.guild_id,
                        set: { guild_name: guild.guild_name, clusters: guild.clusters },
                    })
                    .run();
            },
            remove: async (id) => {
                db.delete(sqliteGuilds).where(eq(sqliteGuilds.guild_id, id)).run();
            },
            close: () => connection.disconnect(),
        };
    }

    const url = process.env['DATABASE_URL'];
    if (!url) throw new Error('Defina SLIM=true (SQLite) ou DATABASE_URL (PostgreSQL).');
    const { db, pool } = createPostgresDatabase(url);

    return {
        list: () => db.select().from(pgGuilds),
        upsert: async (guild) => {
            // No PostgreSQL a chave primária é a sigla (guild_name), então atualiza pelo guild_id antes de inserir
            const updated = await db
                .update(pgGuilds)
                .set({ guild_name: guild.guild_name, clusters: guild.clusters })
                .where(eq(pgGuilds.guild_id, guild.guild_id))
                .returning({ guild_id: pgGuilds.guild_id });
            if (updated.length > 0) return;

            await db
                .insert(pgGuilds)
                .values(guild)
                .onConflictDoUpdate({
                    target: pgGuilds.guild_name,
                    set: { guild_id: guild.guild_id, clusters: guild.clusters },
                });
        },
        remove: async (id) => {
            await db.delete(pgGuilds).where(eq(pgGuilds.guild_id, id));
        },
        close: () => pool.end(),
    };
}

const [command, ...args] = process.argv.slice(2);
const usage = 'Uso: guilds list | add <guild_id> <sigla> [clusters] | remove <guild_id>';

async function main(): Promise<number> {
    if (!['list', 'add', 'remove'].includes(command ?? '')) {
        console.error(usage);
        return 2;
    }
    if (command === 'add' && (!args[0] || !args[1])) {
        console.error(usage);
        return 2;
    }
    if (command === 'remove' && !args[0]) {
        console.error(usage);
        return 2;
    }
    if (command === 'add' && !/^\d{15,25}$/.test(args[0]!)) {
        console.error(
            `guild_id inválido: "${args[0]}" (é o ID numérico do servidor, com o modo desenvolvedor do Discord ativo).`,
        );
        return 2;
    }

    const store = await openStore();
    try {
        if (command === 'add') {
            await store.upsert({ guild_id: args[0]!, guild_name: args[1]!, clusters: args[2] ?? '' });
            console.log(`Servidor ${args[0]} salvo como ${args[1]}. Reinicie o bot para aplicar.`);
        } else if (command === 'remove') {
            await store.remove(args[0]!);
            console.log(`Servidor ${args[0]} removido.`);
        } else {
            const rows = await store.list();
            if (rows.length === 0) console.log('Nenhum servidor cadastrado.');
            else console.table(rows);
        }
        return 0;
    } finally {
        await store.close();
    }
}

process.exit(await main().catch((error) => (console.error(error instanceof Error ? error.message : error), 1)));
