import { z } from 'zod';
import { request, type FetchFn } from '@comunidade/shared/http';
import { IntegrationError } from '@comunidade/shared/errors';

export interface CreateMeetingInput {
    topic: string;
    /** Horário local, sem offset: "2026-11-10T19:00:00" */
    startTimeLocal: string;
    timezone: string;
    durationMinutes: number;
    alternativeHosts: string[];
    autoRecording: 'none' | 'cloud' | 'local';
}

export interface ZoomClient {
    createMeeting(input: CreateMeetingInput): Promise<{ id: string; joinUrl: string }>;
    deleteMeeting(id: string): Promise<void>;
}

export interface ZoomApiClient extends ZoomClient {
    /** Gera (ou reaproveita) o access token Server-to-Server e confere os escopos necessários. */
    checkConnection(): Promise<void>;
}

/** O app do Zoom autenticou, mas não tem as permissões para criar/apagar reuniões. */
export class ZoomMissingScopesError extends IntegrationError {
    constructor(readonly missing: string[]) {
        super('zoom', `app sem os escopos: ${missing.join(', ')}`, 403);
        this.name = 'ZoomMissingScopesError';
    }
}

/** Para cada permissão, qualquer um dos escopos aceitos pelo Zoom (granulares ou clássicos). */
const REQUIRED_SCOPES: { label: string; anyOf: string[] }[] = [
    {
        label: 'meeting:write:meeting:admin',
        anyOf: ['meeting:write:meeting:admin', 'meeting:write:meeting', 'meeting:write:admin', 'meeting:write'],
    },
    {
        label: 'meeting:delete:meeting:admin',
        anyOf: ['meeting:delete:meeting:admin', 'meeting:delete:meeting', 'meeting:write:admin', 'meeting:write'],
    },
];

const MeetingResponse = z.object({ id: z.union([z.number(), z.string()]), join_url: z.url() });

const API = 'https://api.zoom.us/v2';

/** Token vencido (401) ou emitido antes de os escopos serem adicionados (400, código 4711). */
const tokenRecusado = (err: unknown) =>
    err instanceof IntegrationError &&
    err.service === 'zoom' &&
    (err.status === 401 || (err.status === 400 && !!err.body?.includes('4711')));

export function createZoomClient(
    cfg: {
        /** Access token Server-to-Server, vindo do gerenciador de credenciais. */
        token: (opts?: { renovar?: boolean }) => Promise<{ token: string; escopos: string[] }>;
    },
    fetchImpl: FetchFn = fetch,
): ZoomApiClient {
    /** Executa a chamada; se o token for recusado, pede outro e tenta uma vez mais. */
    const authorized = async (call: (token: string) => Promise<Response>) => {
        try {
            return await call((await cfg.token()).token);
        } catch (err) {
            if (!tokenRecusado(err)) throw err;
            return call((await cfg.token({ renovar: true })).token);
        }
    };
    let renovarNaProxima = false;

    return {
        async checkConnection() {
            const { escopos } = await cfg.token({ renovar: renovarNaProxima });
            const concedidos = new Set(escopos);
            const faltando = escopos.length
                ? REQUIRED_SCOPES.filter((r) => !r.anyOf.some((e) => concedidos.has(e))).map((r) => r.label)
                : [];
            // Os escopos podem ser adicionados no Marketplace a qualquer momento: na próxima verificação, token novo.
            renovarNaProxima = faltando.length > 0;
            if (faltando.length) throw new ZoomMissingScopesError(faltando);
        },

        async createMeeting(input) {
            const body = JSON.stringify({
                topic: input.topic.slice(0, 200),
                type: 2, // reunião agendada
                start_time: input.startTimeLocal,
                timezone: input.timezone,
                duration: input.durationMinutes,
                settings: {
                    alternative_hosts: input.alternativeHosts.join(';'),
                    auto_recording: input.autoRecording,
                },
            });
            const res = await authorized((token) =>
                request(fetchImpl, 'zoom', `${API}/users/me/meetings`, {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                    body,
                }),
            );
            const parsed = MeetingResponse.safeParse(await res.json());
            if (!parsed.success) throw new IntegrationError('zoom', 'resposta inesperada ao criar reunião');
            return { id: String(parsed.data.id), joinUrl: parsed.data.join_url };
        },

        async deleteMeeting(id) {
            await authorized((token) =>
                request(fetchImpl, 'zoom', `${API}/meetings/${encodeURIComponent(id)}`, {
                    method: 'DELETE',
                    headers: { Authorization: `Bearer ${token}` },
                }),
            );
        },
    };
}
