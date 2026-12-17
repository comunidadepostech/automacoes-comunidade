import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'guilds-'));
const sqlitePath = join(dir, 'sub', 'slim.sqlite');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function guilds(...args: string[]) {
    const proc = Bun.spawn(['bun', 'run', 'scripts/guilds.ts', ...args], {
        cwd: join(import.meta.dir, '..'),
        env: { PATH: process.env['PATH'] ?? '', SLIM: 'true', SQLITE_PATH: sqlitePath },
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [out, err, code] = await Promise.all([proc.stdout.text(), proc.stderr.text(), proc.exited]);

    return { out, err, code };
}

describe('scripts/guilds.ts (SQLite)', () => {
    test('cria o arquivo do banco se ele não existir', async () => {
        expect(existsSync(sqlitePath)).toBe(false);
        const res = await guilds('list');
        expect(res.code).toBe(0);
        expect(res.out).toContain('Nenhum servidor');
        expect(existsSync(sqlitePath)).toBe(true);
    });

    test('add cria e depois atualiza o mesmo servidor', async () => {
        expect((await guilds('add', '123456789012345678', 'ADJT', 'cluster-a, cluster-b')).code).toBe(0);
        expect((await guilds('add', '123456789012345678', 'ADJT2')).code).toBe(0);
        const res = await guilds('list');
        expect(res.out).toContain('ADJT2');
        expect(res.out).not.toContain('cluster-a');
    });

    test('remove apaga o servidor', async () => {
        expect((await guilds('remove', '123456789012345678')).code).toBe(0);
        expect((await guilds('list')).out).toContain('Nenhum servidor');
    });

    test('valida os argumentos', async () => {
        expect((await guilds('add', 'abc', 'X')).code).toBe(2);
        expect((await guilds('add')).code).toBe(2);
        expect((await guilds('nada')).code).toBe(2);
    });
});
