import { describe, expect, test } from 'bun:test';
import { AppError, descrever, IntegrationError } from '../src/errors';

describe('errors', () => {
    test('AppError guarda status, código e detalhes', () => {
        const err = new AppError(422, 'INVALIDO', 'dados inválidos', { campo: 'x' });
        expect(err).toBeInstanceOf(Error);
        expect([err.status, err.code, err.message, err.details]).toEqual([
            422,
            'INVALIDO',
            'dados inválidos',
            { campo: 'x' },
        ]);
    });

    test('IntegrationError prefixa o serviço na mensagem', () => {
        const err = new IntegrationError('zoom', 'HTTP 500', 500, 'corpo');
        expect(err.message).toBe('[zoom] HTTP 500');
        expect([err.service, err.status, err.body]).toEqual(['zoom', 500, 'corpo']);
    });

    test('descrever resume o erro para log', () => {
        expect(descrever(new IntegrationError('g', 'falhou', 400, 'x'.repeat(500)))).toBe(
            `[g] falhou — ${'x'.repeat(300)}`,
        );
        expect(descrever(new IntegrationError('g', 'falhou'))).toBe('[g] falhou');
        expect(descrever(new Error('boom'))).toBe('boom');
        expect(descrever('texto')).toBe('texto');
    });
});
