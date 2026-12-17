import './env.mock';
import { describe, expect, test } from 'bun:test';
import z from 'zod';
import * as errors from '../src/types/errors.types';
import { describeError } from '../src/utils/error.helper';

const { validateWebhookRequest } = await import('../src/utils/webhook.helper');

const logger = { http: () => {} } as any;
const schema = z.object({ turma: z.string() });
const request = (body: unknown, token = 'segredo') =>
    new Request('http://bot', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
    });

describe('validateWebhookRequest', () => {
    test('devolve o corpo validado', async () => {
        expect(await validateWebhookRequest(request({ turma: '1ADJT' }), schema, logger)).toEqual({ turma: '1ADJT' });
    });

    test('responde 401 para token errado e 400 para corpo inválido', async () => {
        expect(validateWebhookRequest(request({}, 'x'), schema, logger)).rejects.toMatchObject({ statusCode: 401 });
        expect(validateWebhookRequest(request({}), schema, logger)).rejects.toMatchObject({ statusCode: 400 });
    });
});

describe('describeError', () => {
    test('encadeia as causas', () => {
        const error = new Error('fora', { cause: new TypeError('dentro') });
        expect(describeError(error)).toBe('Error: fora <- TypeError: dentro');
        expect(describeError('texto')).toBe('texto');
    });
});

describe('erros de domínio', () => {
    test('cada erro mantém o próprio nome e é um AppError', () => {
        const classes = Object.entries(errors).filter(([name]) => name !== 'AppError');
        for (const [name, ErrorClass] of classes) {
            const error = new (ErrorClass as any)('a', 'b', 'c');
            expect(error).toBeInstanceOf(errors.AppError);
            expect(error.name).toBe(name);
        }
    });
});
