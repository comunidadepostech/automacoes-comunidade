export class AppError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly details?: unknown,
        options?: { cause?: unknown },
    ) {
        super(message, options);
        this.name = 'AppError';
    }
}

/** Falha numa chamada a serviço externo (Zoom, Google, Discord). */
export class IntegrationError extends Error {
    constructor(
        readonly service: string,
        message: string,
        readonly status?: number,
        readonly body?: string,
    ) {
        super(`[${service}] ${message}`);
        this.name = 'IntegrationError';
    }
}

/** Resumo curto do erro para log (sem stack, que no bundle minificado só polui). */
export const descrever = (err: unknown): string =>
    err instanceof IntegrationError
        ? `${err.message}${err.body ? ` — ${err.body.slice(0, 300)}` : ''}`
        : err instanceof Error
          ? err.message
          : String(err);
