import { asyncHandler } from '../../../utils/asyncHandler.helper';
import {
    ActionRowBuilder,
    ApplicationCommandType,
    ButtonBuilder,
    ButtonInteraction,
    ButtonStyle,
    ComponentType,
    ContextMenuCommandBuilder,
    InteractionContextType,
    LabelBuilder,
    MessageContextMenuCommandInteraction,
    MessageFlags,
    ModalBuilder,
    PermissionFlagsBits,
    TextInputBuilder,
    TextInputStyle,
    type APIEmbed,
    type Message,
} from 'discord.js';
import type ICommand from '../../../types/interfaces/command.interface.ts';
import type IController from '../../../types/interfaces/controller.interface.ts';
import type IStatusService from '../../../types/services/statusService.interface.ts';
import type { StatusState } from '../../../types/services/statusService.interface.ts';
import type ILoggerService from '../../../types/services/loggerService.interface.ts';
import { MAX_STATUSES, STATUS_TEXT_MAX_LENGTH, StatusUpdateError } from '../../../services/status.service.ts';
import { describeError } from '../../../utils/error.helper.ts';

const BUTTON_ADD = 'status_add';
const BUTTON_CONCLUDE = 'status_conclude';
const BUTTON_TOGGLE_ERROR = 'status_toggle_error';
const BUTTON_REMOVE = 'status_remove';
const BUTTON_REMOVE_CONFIRM = 'status_remove_confirm';
const BUTTON_CANCEL = 'status_cancel';
const TEXT_INPUT_ID = 'status_text';
const MENU_TIMEOUT = 300_000;

type StatusEdit = (embed: APIEmbed) => APIEmbed;

/**
 * Message context menu used to update the messages created by /status.
 * A single entry is used because Discord allows only 5 message context menus per app.
 */
export default class UpdateStatusCommand implements ICommand, IController {
    constructor(
        private statusService: IStatusService,
        private logger: ILoggerService,
    ) {}

    build(): ContextMenuCommandBuilder {
        return new ContextMenuCommandBuilder()
            .setName('Atualizar status')
            .setType(ApplicationCommandType.Message)
            .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
            .setContexts(InteractionContextType.Guild);
    }

    async handle(interaction: MessageContextMenuCommandInteraction): Promise<void> {
        const target = interaction.targetMessage;
        const embed = target.embeds[0]?.toJSON();

        if (target.author.id !== interaction.client.user.id || !this.statusService.isStatusEmbed(embed)) {
            await interaction.reply({
                content: '❌ Essa mensagem não foi criada pelo comando /status.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        const menu = await interaction.reply({
            ...this.renderMenu(this.statusService.getState(embed)),
            flags: MessageFlags.Ephemeral,
            withResponse: true,
        });

        const collector = menu.resource!.message!.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: MENU_TIMEOUT,
        });

        collector.on(
            'collect',
            asyncHandler(
                async (button) => {
                    try {
                        if (await this.handleButton(button, target)) collector.stop('done');
                    } catch (error) {
                        this.logger.error(`Status update failed: ${describeError(error)}`, {
                            stacktrace: error instanceof Error ? error.stack : undefined,
                        });
                        collector.stop('error');
                        await interaction
                            .editReply({ content: '❌ Erro ao atualizar o status, tente novamente.', components: [] })
                            .catch(() => null);
                    }
                },
                this.logger,
                'Falha ao tratar botão do /updatestatus',
            ),
        );

        collector.on('end', (_collected, reason) => {
            if (reason === 'time') interaction.editReply({ components: [] }).catch(() => null);
        });
    }

    /** @returns true when the menu has finished its job */
    private async handleButton(button: ButtonInteraction, target: Message): Promise<boolean> {
        switch (button.customId) {
            case BUTTON_ADD:
                return this.askTextAndApply(button, target, {
                    title: 'Adicionar status',
                    label: 'Novo status',
                    required: true,
                    success: '✅ Status adicionado.',
                    edit: (text) => (embed) => this.statusService.addStatus(embed, text, new Date()),
                });
            case BUTTON_CONCLUDE:
                return this.askTextAndApply(button, target, {
                    title: 'Concluir status',
                    label: 'Observação (opcional)',
                    required: false,
                    success: '✅ Status marcado como concluído.',
                    edit: (text) => (embed) => this.statusService.conclude(embed, text, new Date()),
                });
            case BUTTON_TOGGLE_ERROR: {
                const result = await this.applyEdit(target, (embed) => this.statusService.toggleLastError(embed));
                await button.update({ content: result ?? '✅ Status atualizado.', components: [] });
                return true;
            }
            case BUTTON_REMOVE:
                await this.askRemoveConfirmation(button, target);
                return false;
            case BUTTON_REMOVE_CONFIRM: {
                const result = await this.applyEdit(target, (embed) => this.statusService.removeLastStatus(embed));
                await button.update({ content: result ?? '🗑️ Último status removido.', components: [] });
                return true;
            }
            case BUTTON_CANCEL:
                await button.update({ content: '🚫 Atualização cancelada.', components: [] });
                return true;
            default:
                return false;
        }
    }

    private async askTextAndApply(
        button: ButtonInteraction,
        target: Message,
        options: {
            title: string;
            label: string;
            required: boolean;
            success: string;
            edit: (text: string) => StatusEdit;
        },
    ): Promise<boolean> {
        const modalId = `status_modal_${button.id}`;

        const textInput = new TextInputBuilder()
            .setCustomId(TEXT_INPUT_ID)
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(options.required)
            .setMaxLength(STATUS_TEXT_MAX_LENGTH);

        const modal = new ModalBuilder()
            .setCustomId(modalId)
            .setTitle(options.title)
            .addLabelComponents(new LabelBuilder().setLabel(options.label).setTextInputComponent(textInput));

        await button.showModal(modal);

        const submit = await button
            .awaitModalSubmit({
                filter: (modalSubmit) => modalSubmit.customId === modalId,
                time: MENU_TIMEOUT,
            })
            .catch(() => null);

        // Modal closed: keep the menu open so another option can be chosen
        if (!submit?.isFromMessage()) return false;

        const result = await this.applyEdit(target, options.edit(submit.fields.getTextInputValue(TEXT_INPUT_ID)));
        await submit.update({ content: result ?? options.success, components: [] });
        return true;
    }

    private async askRemoveConfirmation(button: ButtonInteraction, target: Message): Promise<void> {
        const embed = (await target.fetch()).embeds[0]?.toJSON();
        if (!this.statusService.isStatusEmbed(embed)) {
            await button.update({ content: '❌ A mensagem de status não existe mais.', components: [] });
            return;
        }

        const preview = this.statusService
            .getState(embed)
            .lastStatusPreview.split('\n')
            .map((line) => `> ${line}`)
            .join('\n');

        await button.update({
            content: `Remover o último status?\n${preview}`,
            components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                        .setCustomId(BUTTON_REMOVE_CONFIRM)
                        .setLabel('Remover')
                        .setStyle(ButtonStyle.Danger),
                    new ButtonBuilder().setCustomId(BUTTON_CANCEL).setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
                ),
            ],
        });
    }

    /**
     * Fetch the latest version of the message (someone else may have updated it meanwhile) and apply the edit.
     *
     * @returns an error message for the user, or undefined on success
     */
    private async applyEdit(target: Message, edit: StatusEdit): Promise<string | undefined> {
        const message = await target.fetch().catch(() => null);
        const embed = message?.embeds[0]?.toJSON();

        if (!message || !this.statusService.isStatusEmbed(embed)) return '❌ A mensagem de status não existe mais.';

        let updated: APIEmbed;
        try {
            updated = edit(embed);
        } catch (error) {
            if (error instanceof StatusUpdateError) return `❌ ${error.message}`;
            throw error;
        }

        await message.edit({ embeds: [updated] });
        this.logger.log(
            `Status message ${message.id} updated (${this.statusService.getState(updated).totalCount}/${MAX_STATUSES})`,
        );
        return undefined;
    }

    private renderMenu(state: StatusState): { content: string; components: ActionRowBuilder<ButtonBuilder>[] } {
        return {
            content: `**Atualizar status** — ${this.describeState(state)}`,
            components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                        .setCustomId(BUTTON_ADD)
                        .setLabel('Adicionar')
                        .setStyle(ButtonStyle.Primary)
                        .setDisabled(!state.canAdd),
                    new ButtonBuilder()
                        .setCustomId(BUTTON_TOGGLE_ERROR)
                        .setLabel(state.lastIsError ? 'Desmarcar erro' : 'Marcar erro')
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(!state.canToggleError),
                    new ButtonBuilder()
                        .setCustomId(BUTTON_CONCLUDE)
                        .setLabel('Concluir')
                        .setStyle(ButtonStyle.Success)
                        .setDisabled(!state.canConclude),
                    new ButtonBuilder()
                        .setCustomId(BUTTON_REMOVE)
                        .setLabel('Remover último')
                        .setStyle(ButtonStyle.Danger)
                        .setDisabled(!state.canRemoveLast),
                ),
            ],
        };
    }

    private describeState(state: StatusState): string {
        if (state.concluded) return 'já concluído (remova a conclusão para reabrir).';
        if (!state.canAdd)
            return `limite de status atingido (${state.totalCount}/${MAX_STATUSES}), resta apenas concluir.`;
        return `${state.totalCount}/${MAX_STATUSES} status utilizados.\n-# 🔄 em andamento · ✅ concluído · ❌ erro — ao adicionar um novo, o atual vira ✅ (se não estiver marcado com erro).`;
    }
}
