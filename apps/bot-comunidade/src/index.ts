import { WinstonLogger } from './services/logger.service.ts';
import env from './config/env.ts';
import { Client, Events, GatewayIntentBits } from 'discord.js';
import CreateclassCommand from './controllers/discord/commands/createClass.command.ts';
import EchoCommand from './controllers/discord/commands/echo.command.ts';
import EditCommand from './controllers/discord/commands/edit.command.ts';
import EndPollCommand from './controllers/discord/commands/endPoll.command.ts';
import EventCommand from './controllers/discord/commands/event.command.ts';
import ExecCommand from './controllers/discord/commands/exec.command.ts';
import HelpCommand from './controllers/discord/commands/help.command.ts';
import PingCommand from './controllers/discord/commands/ping.command.ts';
import PollCommand from './controllers/discord/commands/poll.command.ts';
import ViewFlagsCommand from './controllers/discord/commands/flags.command.ts';
import EventMessageDeleteController from './controllers/scheduler/eventMessageDelete.controller.ts';
import EventVerificationController from './controllers/scheduler/eventVerification.controller.ts';
import DiscordAdapter from './infrastructure/adapters/discord.adapter.ts';
import WebhookLiveFormsController from './controllers/webhook/liveForms.controller.ts';
import GuildCreateEventController from './controllers/discord/events/guildCreate.controller.ts';
import GuildDeleteEventController from './controllers/discord/events/guildDelete.controller.ts';
import InteractionCreateEventController from './controllers/discord/events/interactionCreate.controller.ts';
import WebhookMessageController from './controllers/webhook/message.controller.ts';
import WebhookEventController from './controllers/webhook/event.controller.ts';
import WebhookVacancyController from './controllers/webhook/vacancy.controller.ts';
import { AppError } from './types/errors.types.ts';
import { describeError } from './utils/error.helper.ts';
import MessageService from './services/message.service.ts';
import FeatureFlagsService from './services/featureFlags.service.ts';
import ClassService from './services/class.service.ts';
import GuildService from './services/guild.service.ts';
import EventService from './services/event.service.ts';
import InviteCommand from './controllers/discord/commands/invite.command.ts';
import createPersistence from './infrastructure/persistence.factory.ts';
import ChannelService from './services/channel.service.ts';
import RoleService from './services/role.service.ts';
import ReplyCommand from './controllers/discord/commands/reply.command.ts';
import StatusCommand from './controllers/discord/commands/status.command.ts';
import UpdateStatusCommand from './controllers/discord/commands/updateStatus.command.ts';
import StatusService from './services/status.service.ts';

// Create logger
const logger = new WinstonLogger();

async function bootstrap(): Promise<void> {
    // Create Discord client and connect to it
    const discordClient = new Client({
        intents: [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.GuildScheduledEvents,
        ],
    });
    await discordClient.login(env.DISCORD_BOT_TOKEN).then(() => logger.info('Connected to Discord'));

    // Create the repositories (PostgreSQL, or SQLite when SLIM=true)
    const {
        featureFlagsRepository,
        guildsRepository,
        commandHashRepository,
        warningRepository,
        disconnect: disconnectPersistence,
    } = await createPersistence(logger);

    // Create Adapters
    const discordAdapter = new DiscordAdapter(discordClient);

    // Create Services
    const featureFlagsService = new FeatureFlagsService(featureFlagsRepository, guildsRepository);
    const messageService = new MessageService(
        discordAdapter,
        guildsRepository,
        discordAdapter,
        discordAdapter,
        logger,
        warningRepository,
        discordAdapter,
        discordAdapter,
    );
    const classService = new ClassService(discordAdapter, discordAdapter, discordAdapter, discordAdapter);
    const guildService = new GuildService(guildsRepository, featureFlagsRepository);
    const eventService = new EventService(discordAdapter, featureFlagsService);
    const channelService = new ChannelService(discordAdapter);
    const roleService = new RoleService(discordAdapter);
    const statusService = new StatusService();

    // SLIM starts with an empty SQLite and GuildCreate is not emitted for the guilds the bot was already in,
    // so the current guilds are registered here (the flags are created by fillFlags() below)
    if (env.SLIM) {
        const joinedGuilds = await discordClient.guilds.fetch();
        const registeredGuildIds = await guildService.registerMissingGuilds([...joinedGuilds.keys()]);

        if (registeredGuildIds.length > 0) {
            logger.warn(
                `${registeredGuildIds.length} guild(s) registered in the SLIM database, ` +
                    'set the abbreviation and the clusters if they are needed',
                { guildIds: registeredGuildIds },
            );
        }
    }

    // Sync the cache and check the flags
    await guildService.syncGuilds();
    await featureFlagsService.fillFlags();
    await featureFlagsService.checkFlags();
    await featureFlagsService.syncFlags();
    await warningRepository.syncWarningMessages();

    // Create controllers
    // Scheduler
    const eventMessageDeleteController = new EventMessageDeleteController(messageService);
    const eventVerificationController = new EventVerificationController(
        eventService,
        featureFlagsService,
        messageService,
    );
    // Slash commands
    const createClassCommand = new CreateclassCommand(featureFlagsService, classService);
    const echoCommand = new EchoCommand(messageService, logger);
    const editCommand = new EditCommand(logger);
    const endPollCommand = new EndPollCommand(logger);
    const eventCommand = new EventCommand(eventService);
    const execCommand = new ExecCommand(
        featureFlagsService,
        eventVerificationController,
        eventMessageDeleteController,
    );
    const helpCommand = new HelpCommand();
    const pingCommand = new PingCommand();
    const pollCommand = new PollCommand(messageService, logger);
    const viewFlagsCommand = new ViewFlagsCommand(featureFlagsService, logger);
    const inviteCommand = new InviteCommand();
    const replyCommand = new ReplyCommand(messageService, logger);
    const statusCommand = new StatusCommand(statusService, logger);
    const updateStatusCommand = new UpdateStatusCommand(statusService, logger);

    const commands = [
        createClassCommand,
        echoCommand,
        editCommand,
        endPollCommand,
        eventCommand,
        execCommand,
        helpCommand,
        pingCommand,
        pollCommand,
        viewFlagsCommand,
        inviteCommand,
        replyCommand,
        statusCommand,
        updateStatusCommand,
    ];

    // Webhook
    const webhookEventController = new WebhookEventController(logger, eventService, guildService, channelService);
    const webhookWarningController = new WebhookMessageController(
        logger,
        guildService,
        channelService,
        messageService,
        roleService,
    );
    const webhookLiveFormsController = new WebhookLiveFormsController(
        logger,
        guildService,
        channelService,
        messageService,
        roleService,
        featureFlagsService,
    );
    const webhookVacancyController = new WebhookVacancyController(logger, messageService, channelService, guildService);

    // Discord
    const discordGuildCreateEventController = new GuildCreateEventController(guildService, logger);
    const discordGuildDeleteEventController = new GuildDeleteEventController(logger);
    const discordInteractionCreateEventController = new InteractionCreateEventController(commands, logger);
    // Register event handlers
    discordClient.on(Events.ClientReady, (_client) =>
        logger.info(`Bot online - User ID: ${discordClient.user!.id} - Username: ${discordClient.user!.tag}`),
    );
    discordClient.on(Events.GuildCreate, (guild) =>
        discordGuildCreateEventController
            .handle(guild)
            .catch((error) => logger.error(error.message, { stacktrace: error.stack })),
    );
    discordClient.on(Events.Error, (error) => logger.error(`Discord error: ${error}\n${error.stack}`));
    discordClient.on(
        Events.InteractionCreate,
        (interaction) => discordInteractionCreateEventController.handle(interaction), // Error handling inside controller
    );
    discordClient.on(Events.GuildDelete, (guild) =>
        discordGuildDeleteEventController
            .handle(guild)
            .catch((error) => logger.error(error.message, { stacktrace: error.stack })),
    );

    // Clear and Register slash commands
    {
        const currentCommandNames = new Set(commands.map((cmd) => cmd.build().name));

        const allStoredCommands = await commandHashRepository.getAllCommands();

        const commandsToDelete = allStoredCommands.filter((stored) => !currentCommandNames.has(stored.command_name));

        for (const orphanedCommand of commandsToDelete) {
            const name = orphanedCommand.command_name;

            await discordAdapter.deleteCommand(name);
            await commandHashRepository.deleteCommand(name);
        }

        for (const command of commands) {
            const commandHash = Bun.SHA256.hash(JSON.stringify(command.build().toJSON()), 'hex');

            const storedCommand = await commandHashRepository.getCommandByName(command.build().name);

            // The hash is only saved after Discord accepts the command, so a failed registration is retried on the next start
            if (!storedCommand) {
                await discordAdapter.registerCommand(command);
                await commandHashRepository.saveCommand(command.build().name, commandHash);
                continue;
            }

            if (commandHash !== storedCommand.file_hash) {
                await discordAdapter.updateCommand(command);
                await commandHashRepository.updateCommand(command.build().name, commandHash);
            }
        }
    }

    // Start scheduler
    Bun.cron(`*/${env.DISCORD_EVENTS_CHECK_TIME_IN_MINUTES} * * * *`, async () => {
        logger.info('Event Verification executed by scheduler');
        await eventVerificationController
            .handle()
            .catch((error) => logger.error(error.message, { stacktrace: error.stack }));
    });
    Bun.cron(`0 0 */${env.CLEAR_WARNING_MESSAGES_EVENT_DELAY_IN_HOURS} * *`, async () => {
        logger.info('Event messages clear executed by scheduler');
        await eventMessageDeleteController
            .handle()
            .catch((error) => logger.error(error.message, { stacktrace: error.stack }));
    });

    // Start webhook server
    const webhook = Bun.serve({
        port: env.PRIMARY_WEBHOOK_PORT,
        routes: {
            '/api/v3/event': (req) =>
                webhookEventController.handle(req).catch((error) => {
                    logger.error(error.message, { stacktrace: error.stack });
                    return new Response(JSON.stringify({ status: 'error', error: 'Internal server error' }), {
                        status: 500,
                    });
                }),
            '/api/v3/message': (req) =>
                webhookWarningController.handle(req).catch((error) => {
                    logger.error(error.message, { stacktrace: error.stack });
                    return new Response(JSON.stringify({ status: 'error', error: 'Internal server error' }), {
                        status: 500,
                    });
                }),
            '/api/v3/message/liveForms': (req) =>
                webhookLiveFormsController.handle(req).catch((error) => {
                    logger.error(error.message, { stacktrace: error.stack });
                    return new Response(JSON.stringify({ status: 'error', error: 'Internal server error' }), {
                        status: 500,
                    });
                }),
            '/api/v3/message/vacancy': (req) =>
                webhookVacancyController.handle(req).catch((error) => {
                    logger.error(error.message, { stacktrace: error.stack });
                    return new Response(JSON.stringify({ status: 'error', error: 'Internal server error' }), {
                        status: 500,
                    });
                }),
            '/healthcheck': () => new Response("", { status: 200 }),
            '/': () => new Response(JSON.stringify({ status: 'error', error: 'Not Found' }), { status: 404 }),
        },
    });
    logger.info('Webhook server started');

    // Graceful Shutdown (create a funtion to remove the duplicated code? nah, it's just 6 lines :p)
    process.on('SIGINT', async () => {
        discordClient.removeAllListeners();
        await discordClient.destroy();
        await disconnectPersistence();
        await webhook.stop();
        logger.info('Process terminated gracefully!');
        process.exit(0);
    });
    process.on('SIGTERM', async () => {
        discordClient.removeAllListeners();
        await discordClient.destroy();
        await disconnectPersistence();
        await webhook.stop();
        logger.info('Process terminated gracefully!');
        process.exit(0);
    });
}

// Start the application
bootstrap().catch((error) => {
    if (error instanceof AppError) {
        logger.error(`Fatal error: ${error.message} ${error.stack}`);
    } else {
        logger.error(`Fatal unknown error: ${describeError(error)}`, {
            stacktrace: error instanceof Error ? error.stack : undefined,
        });
        process.exit(1);
    }
});
