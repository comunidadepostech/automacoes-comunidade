import type { APIEmbed } from 'discord.js';

export type StatusEntryState = 'done' | 'error' | 'running';

export interface StatusEntry {
    state: StatusEntryState;
    /** Text of the status (the note, possibly empty, when it is the conclusion) */
    text: string;
    /** Unix timestamp in seconds of the checkpoint */
    timestamp: number;
}

export interface StatusState {
    /** Number of regular (non-concluded) statuses */
    regularCount: number;
    /** Total of statuses, including the concluded one */
    totalCount: number;
    concluded: boolean;
    /** The last regular status is marked as error */
    lastIsError: boolean;
    canAdd: boolean;
    canConclude: boolean;
    canToggleError: boolean;
    canRemoveLast: boolean;
    /** Text shown in the last status (used to confirm its removal) */
    lastStatusPreview: string;
}

export default interface IStatusService {
    /**
     * Build the embed of a new status message with its first status (in progress).
     *
     * @param title The title shown at the top of the status message
     * @param firstStatus The text of the first status
     * @param date The checkpoint date of the first status
     */
    createStatusEmbed(title: string, firstStatus: string, date: Date): APIEmbed;

    /**
     * Check if an embed was created by the status command.
     *
     * @param embed The embed to be checked
     */
    isStatusEmbed(embed: APIEmbed | undefined): embed is APIEmbed;

    /**
     * Read the current state of a status embed.
     *
     * @param embed A status embed
     */
    getState(embed: APIEmbed): StatusState;

    /**
     * Return a copy of the embed with a new status (in progress) appended.
     * The previous status is marked as done, unless it was marked as error.
     *
     * @param embed A status embed
     * @param text The text of the new status
     * @param date The checkpoint date of the new status
     */
    addStatus(embed: APIEmbed, text: string, date: Date): APIEmbed;

    /**
     * Return a copy of the embed with the last status switched between "in progress" and "error".
     *
     * @param embed A status embed
     */
    toggleLastError(embed: APIEmbed): APIEmbed;

    /**
     * Return a copy of the embed with the reserved "concluded" status appended.
     * The previous status is marked as done, unless it was marked as error.
     *
     * @param embed A status embed
     * @param note An optional note shown in the concluded status
     * @param date The checkpoint date of the conclusion
     */
    conclude(embed: APIEmbed, note: string | undefined, date: Date): APIEmbed;

    /**
     * Return a copy of the embed without its last status (the first one can't be removed).
     * The status that becomes the last one goes back to "in progress", unless it was marked as error.
     *
     * @param embed A status embed
     */
    removeLastStatus(embed: APIEmbed): APIEmbed;
}
