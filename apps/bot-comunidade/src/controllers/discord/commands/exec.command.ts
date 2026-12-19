import {
    ChatInputCommandInteraction,
    PermissionFlagsBits,
    SlashCommandBuilder,
    InteractionContextType,
    type SlashCommandOptionsOnlyBuilder,
    MessageFlags,
} from 'discord.js';
import type ICommand from '../../../types/interfaces/command.interface.ts';
import type IController from '../../../types/interfaces/controller.interface.ts';
import type IFeatureFlagsService from '../../../types/services/featureFlagsService.interface.ts';
import type EventVerificationController from '../../scheduler/eventVerification.controller.ts';
import type EventMessageDeleteController from '../../scheduler/eventMessageDelete.controller.ts';

export default class ExecCommand implements ICommand, IController {
    constructor(
        private featureFlagsService: IFeatureFlagsService,
        private eventVerification: EventVerificationController,
        private eventMessageDelete: EventMessageDeleteController,
    ) {}

    build(): SlashCommandOptionsOnlyBuilder {
        return new SlashCommandBuilder()
            .setName('exec')
            .setDescription('Executa um comando do scheduler')
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
            .addStringOption((option) =>
                option
                    .setName('comando')
                    .setDescription('Qual comando deve ser executado')
                    .setRequired(true)
                    .addChoices(
                        {
                            name: 'Checagem de eventos do servidor',
                            value: 'Checagem de eventos do servidor',
                        },
                        {
                            name: 'Limpeza de mensagens de aviso',
                            value: 'Limpeza de mensagens de aviso',
                        },
                    ),
            )
            .setContexts(InteractionContextType.Guild);
    }

    async handle(interaction: ChatInputCommandInteraction): Promise<void> {
        if (!this.featureFlagsService.isEnabled(interaction.guildId!, 'comando_exec')) {
            await interaction.reply({
                content: 'Comando desabilitado',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        const command = interaction.options.getString('comando');

        switch (command) {
            case 'Checagem de eventos do servidor':
                await this.eventVerification.handle();
                break;
            case 'Limpeza de mensagens de aviso':
                await this.eventMessageDelete.handle();
                break;
        }

        await interaction.reply({
            content: 'Comando executado',
            flags: MessageFlags.Ephemeral,
        });
    }
}
