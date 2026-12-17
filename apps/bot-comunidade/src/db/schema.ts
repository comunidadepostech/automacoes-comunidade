import { jsonb, pgTable, text } from 'drizzle-orm/pg-core';

export const featureFlags = pgTable('featureFlags', {
    guild_id: text('guild_id').primaryKey().notNull(),
    flags: jsonb('flags').$type<Record<string, boolean>>(),
});

export const commandHashes = pgTable('command_hashes', {
    command_name: text('command_name').primaryKey().notNull(),
    file_hash: text('file_hash').notNull(),
});

export const discordEventWarnings = pgTable('discord_event_warnings', {
    message_id: text('message_id').primaryKey().notNull(),
    channel_id: text('channel_id').notNull(),
    event_id: text('event_id').notNull(),
});

export const guilds = pgTable('guilds', {
    guild_id: text('guild_id').notNull(),
    guild_name: text('guild_name').primaryKey().notNull(),
    clusters: text('clusters'),
});
