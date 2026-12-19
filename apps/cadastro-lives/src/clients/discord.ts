import { z } from 'zod';
import { request, type FetchFn } from '@comunidade/shared/http';

export interface CreateDiscordEventInput {
    nome: string;
    descricao: string;
    tipoEvento: string;
    turma: string;
    fase?: string;
    inicio: string;
    fim: string;
    local: string;
}

export interface DiscordClient {
    createEvent(input: CreateDiscordEventInput): Promise<{ id?: string }>;
}

const DiscordResponse = z
    .object({
        data: z.object({ eventId: z.union([z.string(), z.number()]).optional() }).optional(),
    })
    .loose();

export function createDiscordClient(cfg: { url: string; token?: string }, fetchImpl: FetchFn = fetch): DiscordClient {
    return {
        async createEvent(input) {
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
            const res = await request(fetchImpl, 'discord', cfg.url, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    turma: input.turma,
                    nomeEvento: input.descricao,
                    tipo: input.tipoEvento,
                    data_hora: input.inicio,
                    link: input.local,
                    fim: input.fim,
                }),
            });
            const text = await res.text();
            if (!text) return {};
            try {
                const parsed = DiscordResponse.safeParse(JSON.parse(text));
                const eventId = parsed.success ? parsed.data.data?.eventId : undefined;
                return eventId !== undefined ? { id: String(eventId) } : {};
            } catch {
                return {};
            }
        },
    };
}
