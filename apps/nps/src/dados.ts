import type { CellValue } from './clients/googleSheets';
import { TIMEZONE } from './util';

/** Uma resposta da enquete, no mesmo formato que o dashboard original (n8n) usava. */
export interface RespostaNps {
    id: number;
    dataISO: string;
    dataFormatted: string;
    timestamp: number;
    curso: string;
    turma: string;
    live: string;
    notas: (number | null)[];
    mediaNota: number;
    comentario: string;
    contatoCoordenacao: string;
}

export interface DadosNps {
    /** Da mais recente para a mais antiga. */
    respostas: RespostaNps[];
    cursos: string[];
    turmas: { curso: string; turma: string }[];
    perguntas: string[];
}

export interface MapaColunas {
    data: number;
    curso: number[];
    turma: number[];
    live: number[];
    comentario: number[];
    contato: number[];
    perguntas: number[];
}

const normalizar = (s: unknown) =>
    String(s ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

const texto = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v).trim());

/** Nota de 0 a 10 (aceita número ou texto como "9" / "9,5"). */
function nota(v: CellValue | undefined): number | null {
    if (typeof v === 'number') return v >= 0 && v <= 10 ? v : null;
    if (typeof v !== 'string' || !v.trim()) return null;
    const n = Number(v.trim().replace(',', '.'));
    return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null;
}

/** Fuso de Brasília sem horário de verão (desde 2019): UTC-3 fixo. */
const OFFSET_BRASILIA_MS = 3 * 60 * 60 * 1000;

/**
 * Carimbo de data/hora do Forms → epoch (ms). Aceita o "serial" do Sheets (dias desde 30/12/1899,
 * no horário de Brasília) ou texto "dd/mm/aaaa hh:mm[:ss]".
 */
export function lerCarimbo(v: CellValue | undefined): number | undefined {
    if (typeof v === 'number' && v > 0) {
        return Math.round((v - 25569) * 86_400_000) + OFFSET_BRASILIA_MS;
    }
    const m = texto(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!m) return undefined;
    const [, d, mo, a, h = '0', mi = '0', s = '0'] = m;
    return Date.UTC(+a!, +mo! - 1, +d!, +h, +mi, +s) + OFFSET_BRASILIA_MS;
}

const FORMATO_DATA = new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
});

/** Identifica as colunas pelo cabeçalho e pelo conteúdo (colunas de nota são as numéricas de 0 a 10). */
export function mapearColunas(cabecalho: CellValue[], linhas: CellValue[][]): MapaColunas {
    const nomes = cabecalho.map(normalizar);
    const livres = new Set(nomes.map((_, i) => i));
    const tomar = (teste: (n: string) => boolean) => {
        const idx = [...livres].filter((i) => teste(nomes[i]!));
        idx.forEach((i) => livres.delete(i));
        return idx;
    };

    const dataIdx = tomar((n) => /carimbo|data\/hora|data e hora|timestamp/.test(n))[0] ?? 0;
    livres.delete(dataIdx);

    // Notas primeiro: colunas em que quase todos os valores preenchidos são números de 0 a 10
    // (o texto das perguntas pode conter "curso", "live" etc., ex.: "recursos de apoio").
    const perguntas = [...livres]
        .filter((i) => {
            const preenchidos = linhas.map((l) => l[i]).filter((v) => texto(v) !== '');
            if (!preenchidos.length) return false;
            return preenchidos.filter((v) => nota(v) !== null).length / preenchidos.length >= 0.9;
        })
        .sort((a, b) => a - b);
    perguntas.forEach((i) => livres.delete(i));

    const contato = tomar((n) => /\bcontat|\bcoordenac/.test(n));
    const comentario = tomar((n) => /\bcoment|\bsugest|\bfeedback|\belogio|\bobserva/.test(n));
    const turma = tomar((n) => /\bturma\b/.test(n));
    const curso = tomar((n) => /\bcurso\b/.test(n));
    let live = tomar((n) => /\blive\b|\bpalestra|\btema\b|\baula\b|\bevento\b/.test(n));
    if (!live.length) live = tomar((n) => /\bnome\b/.test(n));
    return { data: dataIdx, curso, turma, live, comentario, contato, perguntas };
}

/** Converte as linhas da planilha (com cabeçalho na primeira) nos dados do dashboard. */
export function lerRespostas(rows: CellValue[][]): DadosNps {
    const [cabecalho = [], ...linhas] = rows;
    const col = mapearColunas(cabecalho, linhas);
    const primeiro = (linha: CellValue[], idx: number[]) => idx.map((i) => texto(linha[i])).find(Boolean) ?? '';

    const brutas = linhas
        .map((linha) => {
            const timestamp = lerCarimbo(linha[col.data]);
            const notas = col.perguntas.map((i) => nota(linha[i]));
            const validas = notas.filter((n): n is number => n !== null);
            if (timestamp === undefined || !validas.length) return undefined;
            return {
                timestamp,
                curso: primeiro(linha, col.curso) || '(não informado)',
                turma: primeiro(linha, col.turma).toUpperCase() || '(não informada)',
                live: primeiro(linha, col.live),
                notas,
                mediaNota: Number((validas.reduce((a, b) => a + b, 0) / validas.length).toFixed(1)),
                comentario: primeiro(linha, col.comentario),
                contatoCoordenacao: primeiro(linha, col.contato),
            };
        })
        .filter((r) => r !== undefined)
        .sort((a, b) => a.timestamp - b.timestamp);

    const respostas: RespostaNps[] = brutas
        .map((r, i) => ({
            id: i + 1,
            dataISO: new Date(r.timestamp).toISOString(),
            dataFormatted: FORMATO_DATA.format(new Date(r.timestamp)).replace(',', ''),
            ...r,
        }))
        .reverse();

    const cursos = [...new Set(respostas.map((r) => r.curso))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const pares = new Map(respostas.map((r) => [`${r.turma}\u0000${r.curso}`, { curso: r.curso, turma: r.turma }]));
    const turmas = [...pares.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v);

    return { respostas, cursos, turmas, perguntas: col.perguntas.map((i) => texto(cabecalho[i])) };
}

/** NPS clássico sobre notas individuais: promotores 9–10, detratores 0–6. */
export function calcularNps(notas: number[]) {
    if (!notas.length) return { nps: 0, promotores: 0, passivos: 0, detratores: 0, total: 0 };
    const promotores = notas.filter((n) => n >= 9).length;
    const detratores = notas.filter((n) => n <= 6).length;
    return {
        nps: Number((((promotores - detratores) / notas.length) * 100).toFixed(1)),
        promotores,
        passivos: notas.length - promotores - detratores,
        detratores,
        total: notas.length,
    };
}
