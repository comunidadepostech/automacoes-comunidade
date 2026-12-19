import type ILoggerService from '../types/services/loggerService.interface';
import { describeError } from './error.helper';

/**
 * Adapta um handler assíncrono para callbacks que esperam retorno `void`
 * (eventos, coletores, timers). Falhas são registradas em vez de virarem
 * rejeições não tratadas.
 */
export function asyncHandler<A extends unknown[]>(
    handler: (...args: A) => Promise<unknown>,
    logger: Pick<ILoggerService, 'error'>,
    context: string,
): (...args: A) => void {
    return (...args) => {
        handler(...args).catch((error: unknown) => {
            logger.error(`${context}: ${describeError(error)}`, {
                stacktrace: error instanceof Error ? error.stack : undefined,
            });
        });
    };
}
