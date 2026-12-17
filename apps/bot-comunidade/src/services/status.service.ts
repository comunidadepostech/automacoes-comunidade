import type { APIEmbed } from 'discord.js';
import type IStatusService from '../types/services/statusService.interface.ts';
import type { StatusEntry, StatusEntryState, StatusState } from '../types/services/statusService.interface.ts';
import { AppError } from '../types/errors.types.ts';

/** Total of statuses in a message, the last one is reserved for the conclusion */
export const MAX_STATUSES = 10;
export const MAX_REGULAR_STATUSES = MAX_STATUSES - 1;
export const STATUS_TEXT_MAX_LENGTH = 300;
export const STATUS_TITLE_MAX_LENGTH = 100;
export const DEFAULT_STATUS_TITLE = 'Status';

const CONCLUDED_LABEL = 'Concluído';
const DESCRIPTION_MAX_LENGTH = 4096;

const ICONS: Record<StatusEntryState, string> = { done: '✅', error: '❌', running: '🔄' };
const STATES = Object.fromEntries(Object.entries(ICONS).map(([state, icon]) => [icon, state])) as Record<
    string,
    StatusEntryState
>;
// The color is what tells if a status message is concluded (and helps to identify it), don't change these values
// or the existing messages will stop working
const COLORS = { running: 0xf1c40f, error: 0xe74c3c, concluded: 0x2ecc71 };
const STATUS_COLORS = new Set<number>(Object.values(COLORS));

// The title is a heading in the first line of the description
const TITLE_PREFIX = '## ';
// Tree drawing: each status is a branch with its checkpoint beside it, its extra lines are indented below it
const BRANCH = '├─';
const LAST_BRANCH = '└─';
const INDENT = '│\u2003';
const LAST_INDENT = '\u2003\u2003';
const BRANCH_REGEX = /^[├└]─ ([✅❌🔄]) (.*?)(?: - <t:(\d+):f>)?$/u;
// The second space is optional because Discord may trim the indent of empty lines
const INDENT_REGEX = /^[│\u2003]\u2003?/u;
// Previous format, with the title in the embed title and the checkpoint in its own line below the status
const LEGACY_CHECKPOINT_REGEX = /^🕒 <t:(\d+):f>$/u;

interface StatusModel {
    title: string;
    entries: StatusEntry[];
    /** The last entry is the reserved conclusion */
    concluded: boolean;
}

/** Thrown when an update is not allowed, the message is shown to the user */
export class StatusUpdateError extends AppError {}

export default class StatusService implements IStatusService {
    createStatusEmbed(title: string, firstStatus: string, date: Date): APIEmbed {
        return this.render({
            title: title.trim() || DEFAULT_STATUS_TITLE,
            entries: [{ state: 'running', text: firstStatus.trim(), timestamp: this.toTimestamp(date) }],
            concluded: false,
        });
    }

    isStatusEmbed(embed: APIEmbed | undefined): embed is APIEmbed {
        if (!embed?.description || embed.color === undefined || !STATUS_COLORS.has(embed.color)) return false;
        const lines = embed.description.split('\n');
        const firstBranch = lines[0]!.startsWith(TITLE_PREFIX) ? lines[1] : lines[0];
        if (!firstBranch || !BRANCH_REGEX.test(firstBranch)) return false;

        const { entries } = this.parse(embed);
        return entries.length > 0 && entries.every((entry) => entry.timestamp > 0);
    }

    getState(embed: APIEmbed): StatusState {
        const { entries, concluded } = this.parse(embed);
        const regularCount = concluded ? entries.length - 1 : entries.length;
        const last = entries.at(-1);

        return {
            regularCount,
            totalCount: entries.length,
            concluded,
            lastIsError: !concluded && last?.state === 'error',
            canAdd: !concluded && regularCount < MAX_REGULAR_STATUSES,
            canConclude: !concluded,
            canToggleError: !concluded,
            canRemoveLast: entries.length > 1,
            lastStatusPreview: concluded ? `Concluído ${last?.text ?? ''}`.trim() : (last?.text ?? ''),
        };
    }

    addStatus(embed: APIEmbed, text: string, date: Date): APIEmbed {
        const model = this.parse(embed);
        const state = this.getState(embed);

        if (state.concluded) throw new StatusUpdateError('O status já foi concluído, remova a conclusão primeiro.');
        if (!state.canAdd)
            throw new StatusUpdateError(`O limite de ${MAX_REGULAR_STATUSES} status foi atingido, resta concluir.`);

        this.finishLast(model);
        model.entries.push({ state: 'running', text: text.trim(), timestamp: this.toTimestamp(date) });
        return this.render(model);
    }

    toggleLastError(embed: APIEmbed): APIEmbed {
        const model = this.parse(embed);
        const last = model.entries.at(-1);

        if (model.concluded || !last) throw new StatusUpdateError('O status já foi concluído.');

        last.state = last.state === 'error' ? 'running' : 'error';
        return this.render(model);
    }

    conclude(embed: APIEmbed, note: string | undefined, date: Date): APIEmbed {
        const model = this.parse(embed);

        if (model.concluded) throw new StatusUpdateError('O status já foi concluído.');

        this.finishLast(model);
        model.entries.push({ state: 'done', text: note?.trim() ?? '', timestamp: this.toTimestamp(date) });
        model.concluded = true;
        return this.render(model);
    }

    removeLastStatus(embed: APIEmbed): APIEmbed {
        const model = this.parse(embed);

        if (model.entries.length <= 1) throw new StatusUpdateError('O primeiro status não pode ser removido.');

        model.entries.pop();
        model.concluded = false;

        // A regular status is only "done" because the next one was added, so it is in progress again
        const last = model.entries.at(-1)!;
        if (last.state === 'done') last.state = 'running';

        return this.render(model);
    }

    private finishLast(model: StatusModel): void {
        const last = model.entries.at(-1);
        if (last?.state === 'running') last.state = 'done';
    }

    private render(model: StatusModel): APIEmbed {
        const tree = model.entries
            .map((entry, index) => {
                const isLast = index === model.entries.length - 1;
                const isConclusion = model.concluded && isLast;
                const indent = isLast ? LAST_INDENT : INDENT;
                const lines = entry.text ? entry.text.split('\n') : [];
                // The text of a status is bold, on the conclusion only its label is (the note stays regular)
                const [first = '', ...rest] = isConclusion
                    ? [this.bold(CONCLUDED_LABEL), ...lines]
                    : lines.map((line) => this.bold(line));

                return [
                    `${isLast ? LAST_BRANCH : BRANCH} ${ICONS[entry.state]} ${first} - <t:${entry.timestamp}:f>`,
                    ...rest.map((line) => indent + line),
                ].join('\n');
            })
            .join('\n');
        const description = `${TITLE_PREFIX}${model.title}\n${tree}`;

        if (description.length > DESCRIPTION_MAX_LENGTH)
            throw new StatusUpdateError('A mensagem ficaria grande demais para o Discord, use um texto menor.');

        let color = model.entries.at(-1)?.state === 'error' ? COLORS.error : COLORS.running;
        if (model.concluded) color = COLORS.concluded;

        return { description, color };
    }

    // Empty lines are kept as they are, "****" would be shown literally
    private bold(line: string): string {
        return line.trim() ? `**${line}**` : line;
    }

    private unbold(line: string): string {
        return line.length > 4 && line.startsWith('**') && line.endsWith('**') ? line.slice(2, -2) : line;
    }

    private parse(embed: APIEmbed): StatusModel {
        const groups: { state: StatusEntryState; timestamp: number; lines: string[] }[] = [];
        const descriptionLines = (embed.description ?? '').split('\n');
        const hasTitle = descriptionLines[0]?.startsWith(TITLE_PREFIX) ?? false;
        const title = hasTitle ? descriptionLines[0]!.slice(TITLE_PREFIX.length) : embed.title;

        for (const line of hasTitle ? descriptionLines.slice(1) : descriptionLines) {
            const branch = BRANCH_REGEX.exec(line);

            if (branch)
                groups.push({ state: STATES[branch[1]!]!, timestamp: Number(branch[3] ?? 0), lines: [branch[2]!] });
            else groups.at(-1)?.lines.push(line.replace(INDENT_REGEX, ''));
        }

        const concluded = embed.color === COLORS.concluded;

        const entries = groups.map(({ state, timestamp, lines }, index) => {
            // Messages in the previous format have the checkpoint in the last line of the status
            const legacyTimestamp = timestamp ? 0 : Number(LEGACY_CHECKPOINT_REGEX.exec(lines.at(-1) ?? '')?.[1] ?? 0);
            const textLines = legacyTimestamp ? lines.slice(0, -1) : lines;
            const isConclusion = concluded && index === groups.length - 1;
            const text = isConclusion ? textLines.slice(1) : textLines.map((line) => this.unbold(line));

            return { state, text: text.join('\n'), timestamp: timestamp || legacyTimestamp };
        });

        return { title: title?.trim() || DEFAULT_STATUS_TITLE, entries, concluded };
    }

    private toTimestamp(date: Date): number {
        return Math.floor(date.getTime() / 1000);
    }
}
