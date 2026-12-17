import {
    ChatInputCommandInteraction,
    InteractionContextType,
    MessageFlags,
    PermissionFlagsBits,
    SlashCommandBuilder,
    type SlashCommandOptionsOnlyBuilder,
} from 'discord.js';
import type ICommand from '../../../types/interfaces/command.interface.ts';
import type IController from '../../../types/interfaces/controller.interface.ts';
import type IStatusService from '../../../types/services/statusService.interface.ts';
import type ILoggerService from '../../../types/services/loggerService.interface.ts';
import { STATUS_TEXT_MAX_LENGTH, STATUS_TITLE_MAX_LENGTH } from '../../../services/status.service.ts';

export default class StatusCommand implements ICommand, IController {
    constructor(
        private statusService: IStatusService,
        private logger: ILoggerService,
    ) {}

    build(): SlashCommandOptionsOnlyBuilder {
        return new SlashCommandBuilder()
            .setName('status')
            .setDescription('Cria uma mensagem de acompanhamento de status neste canal.')
            .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
            .setContexts(InteractionContextType.Guild)
            .addStringOption((option) =>
                option
                    .setName('mensagem')
                    .setDescription('Texto do primeiro status')
                    .setRequired(true)
                    .setMaxLength(STATUS_TEXT_MAX_LENGTH),
            )
            .addStringOption((option) =>
                option
                    .setName('titulo')
                    .setDescription('Título da mensagem de status (padrão: Status)')
                    .setRequired(false)
                    .setMaxLength(STATUS_TITLE_MAX_LENGTH),
            );
    }

    async handle(interaction: ChatInputCommandInteraction): Promise<void> {
        const firstStatus = interaction.options.getString('mensagem', true);
        const title = interaction.options.getString('titulo') ?? '';

        if (!interaction.channel?.isSendable()) {
            await interaction.reply({
                content: '❌ Não é possível enviar mensagens neste canal.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        const embed = this.statusService.createStatusEmbed(title, firstStatus, new Date());
        const message = await interaction.channel.send({ embeds: [embed] });

        await interaction.reply({
            content:
                `✅ [Status criado](${message.url}).\n` +
                '-# Para atualizar, clique com o botão direito na mensagem > **Apps** > **Atualizar status**.',
            flags: MessageFlags.Ephemeral,
        });
        this.logger.log(`${interaction.user.username} created a status message (${message.id})`);
    }
}
