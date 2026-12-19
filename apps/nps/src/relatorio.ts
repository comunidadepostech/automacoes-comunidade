import { TIMEZONE } from './util';
import { escapeHtml } from './util';
import { calcularNps, type DadosNps, type RespostaNps } from './dados';
import { DASHBOARD_TEMPLATE } from './dashboardTemplate';

const DIA_MS = 86_400_000;

/** JSON seguro para ir dentro de <script> (não deixa "</script>" fechar a tag). */
const jsonEmScript = (v: unknown) =>
    JSON.stringify(v)
        .replace(/</g, '\\u003c')
        .replace(/_/g, '\\u005f') // impede que "__MARCADOR__" dentro dos dados seja confundido com um marcador do template
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');

/** "aaaa-mm-dd" no horário de Brasília. */
const dataIso = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
        d,
    );

const dataBr = (d: Date, comHora = false) =>
    new Intl.DateTimeFormat('pt-BR', {
        timeZone: TIMEZONE,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        ...(comHora ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
    })
        .format(d)
        .replace(',', '');

/**
 * Substitui os marcadores `__CHAVE__` numa única passada sobre o template original, então um valor inserido (que pode
 * conter texto vindo do Forms, inclusive outro marcador) nunca é reescaneado. A função de troca também evita que "$&"
 * e similares sejam interpretados (comentários podem conter "$").
 */
export const preencher = (template: string, valores: Record<string, string>) =>
    template.replace(/__([A-Z_]+?)__/g, (marcador, chave: string) =>
        Object.hasOwn(valores, chave) ? valores[chave]! : marcador,
    );

/** Página interativa (a mesma do relatório antigo), com o período padrão dos últimos `diasPadrao` dias. */
export function gerarDashboard(dados: DadosNps, opts: { agora: Date; diasPadrao?: number }): string {
    const dias = opts.diasPadrao ?? 15;
    return preencher(DASHBOARD_TEMPLATE, {
        ALL_DATA: jsonEmScript(dados.respostas),
        ALL_CURSOS: jsonEmScript(dados.cursos),
        ALL_TURMAS: jsonEmScript(dados.turmas),
        ALL_PERGUNTAS: jsonEmScript(dados.perguntas),
        MAX_TIMESTAMP: String(opts.agora.getTime()),
        DATA_INICIO: dataIso(new Date(opts.agora.getTime() - dias * DIA_MS)),
        DATA_FIM: dataIso(opts.agora),
        GERADO_EM: escapeHtml(dataBr(opts.agora, true)),
    });
}

export interface ResumoTurma {
    curso: string;
    turma: string;
    respostas: number;
    media: number;
    nps: number;
}

export interface ResumoPeriodo {
    inicio: Date;
    fim: Date;
    respostas: number;
    nps: number;
    media: number;
    comentarios: number;
    promotores: number;
    passivos: number;
    detratores: number;
    turmas: ResumoTurma[];
}

const media = (ns: number[]) => (ns.length ? Number((ns.reduce((a, b) => a + b, 0) / ns.length).toFixed(1)) : 0);
const notasDe = (rs: RespostaNps[]) => rs.flatMap((r) => r.notas.filter((n): n is number => n !== null));

/** Mesmas contas do dashboard ("Média de Todas"), para o período do e-mail. */
export function resumirPeriodo(dados: DadosNps, inicio: Date, fim: Date): ResumoPeriodo {
    const doPeriodo = dados.respostas.filter((r) => r.timestamp >= inicio.getTime() && r.timestamp <= fim.getTime());
    const notas = notasDe(doPeriodo);
    const geral = calcularNps(notas);

    const porTurma = new Map<string, RespostaNps[]>();
    for (const r of doPeriodo) {
        const chave = `${r.curso}\u0000${r.turma}`;
        porTurma.set(chave, [...(porTurma.get(chave) ?? []), r]);
    }
    const turmas = [...porTurma.values()]
        .map((rs) => {
            const ns = notasDe(rs);
            return {
                curso: rs[0]!.curso,
                turma: rs[0]!.turma,
                respostas: rs.length,
                media: media(ns),
                nps: calcularNps(ns).nps,
            };
        })
        .sort((a, b) => b.nps - a.nps || b.respostas - a.respostas);

    return {
        inicio,
        fim,
        respostas: doPeriodo.length,
        nps: geral.nps,
        media: media(notas),
        comentarios: doPeriodo.filter((r) => r.comentario.length > 1).length,
        promotores: geral.promotores,
        passivos: geral.passivos,
        detratores: geral.detratores,
        turmas,
    };
}

const classificar = (nps: number) =>
    nps >= 75
        ? { rotulo: 'Excelente', cor: '#047857', fundo: '#d1fae5' }
        : nps >= 50
          ? { rotulo: 'Muito bom', cor: '#1d4ed8', fundo: '#dbeafe' }
          : nps >= 0
            ? { rotulo: 'Razoável', cor: '#b45309', fundo: '#fef3c7' }
            : { rotulo: 'Crítico', cor: '#be123c', fundo: '#ffe4e6' };

export const periodoTexto = (r: Pick<ResumoPeriodo, 'inicio' | 'fim'>) => `${dataBr(r.inicio)} a ${dataBr(r.fim)}`;

/** Corpo do e-mail: resumo da quinzena com estilos inline (clientes de e-mail ignoram <style>). */
export function gerarEmail(r: ResumoPeriodo): string {
    const pct = (n: number) =>
        r.promotores + r.passivos + r.detratores
            ? Math.round((n / (r.promotores + r.passivos + r.detratores)) * 100)
            : 0;
    const c = classificar(r.nps);
    const kpi = (rotulo: string, valor: string, extra = '') =>
        `<td style="padding:14px 16px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;vertical-align:top;width:25%">
<div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.04em">${rotulo}</div>
<div style="font-size:26px;font-weight:800;color:#0f172a;margin-top:4px">${valor}</div>${extra}</td>`;

    const linhas = r.turmas
        .map((t) => {
            const ct = classificar(t.nps);
            return `<tr>
<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:13px;color:#1e293b">${escapeHtml(t.curso)}</td>
<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:13px;font-family:monospace;font-weight:700;color:#4f46e5">${escapeHtml(t.turma)}</td>
<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:13px;text-align:center">${t.respostas}</td>
<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:13px;text-align:center;font-weight:700">${t.media.toFixed(1)}</td>
<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;text-align:center"><span style="display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700;color:${ct.cor};background:${ct.fundo}">${t.nps}</span></td>
</tr>`;
        })
        .join('');

    const tabela = r.turmas.length
        ? `<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin-top:8px">
<tr>${['Curso', 'Turma', 'Respostas', 'Média', 'NPS'].map((h, i) => `<th style="padding:8px 10px;font-size:11px;text-transform:uppercase;color:#64748b;text-align:${i > 1 ? 'center' : 'left'};border-bottom:2px solid #e2e8f0">${h}</th>`).join('')}</tr>
${linhas}</table>`
        : `<p style="color:#64748b;font-size:14px">Nenhuma resposta no período.</p>`;

    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"></head>
<body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:Inter,Segoe UI,Roboto,Arial,sans-serif;color:#1e293b">
<table role="presentation" cellspacing="0" cellpadding="0" style="max-width:680px;width:100%;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px">
<tr><td style="padding:28px 28px 8px">
<div style="font-size:12px;font-weight:700;color:#4f46e5;text-transform:uppercase;letter-spacing:.06em">Relatório quinzenal</div>
<h1 style="margin:6px 0 4px;font-size:22px;color:#0f172a">Satisfação &amp; NPS das lives</h1>
<p style="margin:0;color:#64748b;font-size:14px">Período: <strong>${escapeHtml(periodoTexto(r))}</strong></p>
</td></tr>
<tr><td style="padding:16px 22px">
<table role="presentation" cellspacing="6" cellpadding="0" style="width:100%"><tr>
${kpi('Score NPS', String(r.nps), `<span style="display:inline-block;margin-top:6px;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;color:${c.cor};background:${c.fundo}">${c.rotulo}</span>`)}
${kpi('Respostas', String(r.respostas))}
${kpi('Nota média', r.media.toFixed(1), `<div style="font-size:11px;color:#94a3b8">escala 0 a 10</div>`)}
${kpi('Comentários', String(r.comentarios))}
</tr></table>
<p style="margin:10px 6px 0;font-size:13px;color:#475569">
<span style="color:#059669;font-weight:700">● Promotores ${pct(r.promotores)}%</span> &nbsp;
<span style="color:#d97706;font-weight:700">● Passivos ${pct(r.passivos)}%</span> &nbsp;
<span style="color:#e11d48;font-weight:700">● Detratores ${pct(r.detratores)}%</span></p>
</td></tr>
<tr><td style="padding:8px 28px 4px"><h2 style="margin:0;font-size:16px;color:#0f172a">Desempenho por turma no período</h2>${tabela}</td></tr>
<tr><td style="padding:20px 28px 28px">
<div style="padding:14px 16px;border-radius:12px;background:#eef2ff;color:#3730a3;font-size:13px;line-height:1.5">
<strong>Dashboard completo no anexo.</strong> Baixe o arquivo <em>.html</em> e abra no navegador para filtrar por curso, turma, pergunta e período, ver a evolução do NPS e ler os comentários.</div>
</td></tr></table></body></html>`;
}
