import { describe, expect, test } from 'bun:test';
import { IntegrationError } from '../src/errors';
import { request, tokenCache } from '../src/http';

describe('request', () => {
    test('devolve a resposta em status 2xx', async () => {
        const res = await request(async () => new Response('ok'), 'svc', 'http://x');
        expect(await res.text()).toBe('ok');
    });

    test('status não-2xx vira IntegrationError com corpo truncado', async () => {
        const err = await request(async () => new Response('e'.repeat(900), { status: 502 }), 'svc', 'http://x').catch(
            (e) => e,
        );
        expect(err).toBeInstanceOf(IntegrationError);
        expect([err.service, err.status, err.body.length]).toEqual(['svc', 502, 500]);
    });

    test('falha de rede vira IntegrationError sem status', async () => {
        const err = await request(
            async () => {
                throw new Error('ECONNRESET');
            },
            'svc',
            'http://x',
        ).catch((e) => e);
        expect(err).toBeInstanceOf(IntegrationError);
        expect(err.status).toBeUndefined();
        expect(err.message).toContain('falha de rede');
    });
});

describe('tokenCache', () => {
    test('reaproveita o token e deduplica chamadas simultâneas', async () => {
        let n = 0;
        const get = tokenCache(async () => ({ token: `t${++n}`, expiresIn: 3600 }));
        expect(await Promise.all([get(), get(), get()])).toEqual(['t1', 't1', 't1']);
        expect(await get()).toBe('t1');
        expect(n).toBe(1);
    });

    test('invalidate força um novo token', async () => {
        let n = 0;
        const get = tokenCache(async () => ({ token: `t${++n}`, expiresIn: 3600 }));
        await get();
        get.invalidate();
        expect(await get()).toBe('t2');
    });

    test('token quase expirado é renovado e uma falha não trava o cache', async () => {
        let n = 0;
        const get = tokenCache(async () => {
            if (++n === 1) throw new Error('falhou');
            return { token: `t${n}`, expiresIn: 10 };
        });
        await expect(get()).rejects.toThrow('falhou');
        expect(await get()).toBe('t2');
        expect(await get()).toBe('t3'); // expiresIn 10 s < margem de 60 s
    });
});
