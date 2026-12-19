// Verificações de higiene do repositório (rodam no CI e em `bun run check`):
//  1. todo serviço em apps/ e o deploy/ têm um .env.example;
//  2. nenhum .env.example traz valor em variável de segredo (evita vazar credenciais no GitHub);
//  3. nenhum arquivo de segredo/dados locais está versionado.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const raiz = join(import.meta.dir, '..');
const problemas: string[] = [];

const dirs = [
    ...readdirSync(join(raiz, 'apps'))
        .map((d) => join('apps', d))
        .filter((d) => statSync(join(raiz, d)).isDirectory()),
    'deploy',
];

const SEGREDO = /(TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY|DATABASE_URL)/;
for (const dir of dirs) {
    const exemplo = join(raiz, dir, '.env.example');
    if (!existsSync(exemplo)) {
        problemas.push(`${dir}: falta .env.example`);
        continue;
    }
    for (const [i, linha] of readFileSync(exemplo, 'utf8').split('\n').entries()) {
        const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(linha.trim());
        if (m && SEGREDO.test(m[1]!) && m[2]!.trim() !== '') {
            problemas.push(`${dir}/.env.example:${i + 1}: ${m[1]} não pode ter valor no exemplo`);
        }
    }
}

const versionados = Bun.spawnSync(['git', 'ls-files'], { cwd: raiz }).stdout.toString().split('\n');
for (const f of versionados) {
    if (/(^|\/)\.env(\..+)?$/.test(f) && !f.endsWith('.env.example'))
        problemas.push(`${f}: arquivo de segredo versionado`);
    if (/\.(sqlite|sqlite3|db|pem|key)$/.test(f)) problemas.push(`${f}: dados/segredo local versionado`);
}

if (problemas.length) {
    console.error(problemas.map((p) => `✗ ${p}`).join('\n'));
    process.exit(1);
}
console.log(`✓ ${dirs.length} diretórios com .env.example e sem segredos versionados`);
