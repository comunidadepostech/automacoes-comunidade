import { AppError, IntegrationError } from '@comunidade/shared/errors';
import { TIMEZONE, type LiveInput } from './schema';
import type { CadastroResultado, FalhaCadastro } from './service';
import type { Conexao, StatusConexoes } from './connections';
import { CredencialIndisponivelError } from '@comunidade/shared/credenciais';
import { ZoomMissingScopesError } from './clients/zoom';

export const escapeHtml = (s: string) =>
    s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Tom = 'sucesso' | 'erro' | 'aviso' | 'info';

const STYLE = `
:root{--bg:#f4f5f8;--card:#fff;--text:#1b1d24;--muted:#5d6273;--border:#e3e5ec;
--ok:#137a4b;--ok-bg:#e5f5ec;--err:#b3261e;--err-bg:#fbe9e7;--warn:#8a5a00;--warn-bg:#fdf1d8;
--info:#2f4fb5;--info-bg:#e8edfb;--accent:#ed145b;--accent-text:#fff;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#111318;--card:#1b1e25;--text:#eceef3;--muted:#a2a7b6;
--border:#2c303a;--ok:#5fd39a;--ok-bg:#143326;--err:#ff8a80;--err-bg:#3a1916;--warn:#f4c15d;
--warn-bg:#382b10;--info:#9db2ff;--info-bg:#1c2547}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--text);
font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;
align-items:flex-start;justify-content:center;padding:48px 16px}
main{width:100%;max-width:560px;background:var(--card);border:1px solid var(--border);
border-radius:16px;padding:32px;box-shadow:0 8px 30px rgb(0 0 0 / .06)}
.badge{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;
border-radius:999px;padding:4px 12px;margin-bottom:16px}
.badge.sucesso{color:var(--ok);background:var(--ok-bg)}.badge.erro{color:var(--err);background:var(--err-bg)}
.badge.aviso{color:var(--warn);background:var(--warn-bg)}.badge.info{color:var(--info);background:var(--info-bg)}
h1{font-size:24px;line-height:1.25;margin:0 0 8px}h2{font-size:17px;margin:28px 0 8px}
p{margin:0 0 12px;color:var(--muted)}
dl{display:grid;grid-template-columns:max-content 1fr;gap:10px 20px;margin:24px 0;
padding:20px;border:1px solid var(--border);border-radius:12px}
dt{color:var(--muted);font-size:14px}dd{margin:0;font-weight:500;overflow-wrap:anywhere}
ul.lista{list-style:none;margin:20px 0;padding:0;border:1px solid var(--border);border-radius:12px}
ul.lista li{padding:12px 16px;border-top:1px solid var(--border)}ul.lista li:first-child{border-top:0}
ul.lista strong{display:block;font-size:14px}ul.lista span{color:var(--muted);font-size:14px}
.status{display:flex;gap:12px;align-items:flex-start}
.dot{flex:none;width:10px;height:10px;border-radius:50%;margin-top:7px}
.dot.ok{background:var(--ok)}.dot.pendente{background:var(--warn)}.dot.erro{background:var(--err)}
.acoes{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}
.btn{display:inline-block;padding:11px 18px;border-radius:10px;font-weight:600;text-decoration:none;
border:1px solid var(--border);color:var(--text);background:transparent;font-size:15px;cursor:pointer}
.btn.primario{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}
.dica{margin-top:20px;padding:14px 16px;border-radius:12px;background:var(--info-bg);color:var(--text);font-size:15px}
.dica code,p code{font-size:13px;background:var(--bg);padding:1px 6px;border-radius:6px}
form{display:grid;gap:12px;margin-top:12px}label{font-size:14px;color:var(--muted);display:grid;gap:6px}
input{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid var(--border);
background:var(--bg);color:var(--text)}
small{display:block;margin-top:24px;color:var(--muted);font-size:13px}
@media (max-width:480px){main{padding:24px 20px}dl{grid-template-columns:1fr;gap:2px}dd{margin-bottom:10px}}
`;

const ROTULO_BADGE: Record<Tom, string> = {
    sucesso: '✓ Concluído',
    erro: '✕ Não foi possível concluir',
    aviso: '! Atenção',
    info: 'Cadastro de lives',
};

export function layout(opts: { titulo: string; tom: Tom; badge?: string; corpo: string }): string {
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(opts.titulo)} · Cadastro de lives</title><style>${STYLE}</style></head>
<body><main><span class="badge ${opts.tom}">${escapeHtml(opts.badge ?? ROTULO_BADGE[opts.tom])}</span>
${opts.corpo}</main></body></html>`;
}

// ---------- cadastro ----------

const dataExtenso = (iso: string) =>
    new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeZone: TIMEZONE }).format(new Date(iso));

export function paginaSucesso(input: LiveInput, r: CadastroResultado): string {
    const linhas: [string, string][] = [
        ['Tipo', input.tipoEvento],
        ['Turma', input.turma],
        ...(input.fase ? ([['Fase', input.fase]] as [string, string][]) : []),
        ['Data', dataExtenso(input.isoInicio)],
        ['Horário', `${input.horaInicio} às ${input.horaFim} (Brasília)`],
        ['Zoom', r.zoomMeetingId ? 'Reunião criada' : 'Link informado no pedido'],
        ['Discord', r.discordEventId ? 'Evento criado' : 'Aviso enviado ao bot'],
    ];
    const convidados = [...input.emailsHost, ...input.emailsConvidados, input.emailCoordenador];
    const botoes = [
        `<a class="btn primario" href="${escapeHtml(r.linkZoom)}" target="_blank" rel="noopener">Abrir no Zoom</a>`,
        r.calendarLink
            ? `<a class="btn" href="${escapeHtml(r.calendarLink)}" target="_blank" rel="noopener">Ver no Google Agenda</a>`
            : '',
    ].join('');
    return layout({
        titulo: 'Evento cadastrado',
        tom: 'sucesso',
        badge: '✓ Evento cadastrado',
        corpo: `<h1>${escapeHtml(input.tema)}</h1>
<p>Tudo pronto: a reunião, o convite na agenda e o evento no Discord foram criados.</p>
<dl>${linhas.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('')}</dl>
<p>Convites enviados para ${convidados.map((e) => `<strong>${escapeHtml(e)}</strong>`).join(', ')}.</p>
<div class="acoes">${botoes}</div>`,
    });
}

const CAMPOS: Record<string, string> = {
    tema: 'Tema',
    tipo_evento: 'Tipo de evento',
    email_host: 'E-mail do(s) host(s)',
    email_convidado: 'E-mail do(s) convidado(s)',
    email_coordenador: 'E-mail do coordenador',
    email_turma: 'E-mail da turma',
    turma: 'Turma',
    fase: 'Fase',
    link_do_zoom: 'Link do Zoom',
    ano: 'Ano',
    mes: 'Mês',
    dia: 'Dia',
    hora_inicio: 'Hora de início',
    hora_fim: 'Hora de término',
};

/** "email_host.1" → "E-mail do(s) host(s) (2º)" */
const nomeCampo = (campo: string) => {
    const [base, indice] = campo.split('.');
    const nome = CAMPOS[base ?? ''] ?? base ?? campo;
    return indice !== undefined && /^\d+$/.test(indice) ? `${nome} (${Number(indice) + 1}º)` : nome;
};

export function paginaDadosInvalidos(detalhes: { campo: string; mensagem: string }[]): string {
    const itens = detalhes
        .map((d) => `<li><strong>${escapeHtml(nomeCampo(d.campo))}</strong><span>${escapeHtml(d.mensagem)}</span></li>`)
        .join('');
    return layout({
        titulo: 'Revise os dados',
        tom: 'aviso',
        badge: '! Revise os dados',
        corpo: `<h1>Alguns campos precisam de ajuste</h1>
<p>Nada foi criado. Corrija ${detalhes.length === 1 ? 'o campo abaixo' : `os ${detalhes.length} campos abaixo`} e envie de novo.</p>
<ul class="lista">${itens}</ul>`,
    });
}

/** Explica, para quem cadastrou, qual integração falhou e o que fazer. */
export function explicarFalha(err: AppError): { titulo: string; mensagem: string; dica?: string } {
    const causa = err.cause;
    const servico =
        (err.details as FalhaCadastro | undefined)?.servico ??
        (causa instanceof IntegrationError ? causa.service : undefined);

    if (servico === 'zoom') {
        if (
            causa instanceof ZoomMissingScopesError ||
            (causa instanceof IntegrationError && causa.body?.includes('4711'))
        ) {
            return {
                titulo: 'O Zoom não deixou criar a reunião',
                mensagem: 'O app do Zoom usado pelo cadastro não tem permissão para criar reuniões.',
                dica: 'No <code>marketplace.zoom.us</code>, abra o app Server-to-Server, adicione os escopos <code>meeting:write:meeting:admin</code> e <code>meeting:delete:meeting:admin</code> em <em>Scopes</em> e tente de novo.',
            };
        }
        return {
            titulo: 'O Zoom recusou a criação da reunião',
            mensagem: 'Não foi possível criar a reunião no Zoom.',
            dica: 'Tente de novo em alguns minutos. Se continuar, envie o link da reunião já criada no campo <em>link do Zoom</em>.',
        };
    }
    if (causa instanceof CredencialIndisponivelError || servico === 'credenciais') {
        const google = !(causa instanceof CredencialIndisponivelError) || causa.provedor === 'google';
        return {
            titulo: google ? 'A conta Google precisa ser reconectada' : 'A conta do Zoom não está disponível',
            mensagem: 'O gerenciador de credenciais não conseguiu fornecer o acesso necessário.',
            dica: 'Abra a página do gerenciador de credenciais, confira o status das contas e tente de novo.',
        };
    }
    if (servico === 'google-calendar' || servico === 'google') {
        return {
            titulo: 'O Google Agenda recusou o evento',
            mensagem: 'Não foi possível criar o evento na agenda.',
            dica: 'Confira se os e-mails estão corretos e tente de novo em alguns minutos.',
        };
    }
    if (servico === 'discord') {
        return {
            titulo: 'O bot do Discord não respondeu',
            mensagem: 'A reunião e o convite foram criados, mas o evento no Discord falhou, então tudo foi desfeito.',
            dica: 'Verifique se o bot da comunidade está no ar e tente de novo.',
        };
    }
    return {
        titulo: 'Não foi possível cadastrar o evento',
        mensagem: 'Uma das integrações falhou.',
        dica: 'Tente de novo em alguns minutos.',
    };
}

export function paginaFalhaIntegracao(err: AppError): string {
    const { titulo, mensagem, dica } = explicarFalha(err);
    const pendentes = (err.details as FalhaCadastro | undefined)?.rollbackIncompleto ?? [];
    const rollback = pendentes.length
        ? `<div class="dica"><strong>Atenção:</strong> não foi possível desfazer ${pendentes
              .map((p) => `<code>${escapeHtml(p)}</code>`)
              .join(', ')}. Remova manualmente para não ficar duplicado.</div>`
        : `<p>Nada ficou pela metade: o que tinha sido criado foi desfeito.</p>`;
    return layout({
        titulo,
        tom: 'erro',
        corpo: `<h1>${escapeHtml(titulo)}</h1><p>${escapeHtml(mensagem)}</p>${rollback}${dica ? `<div class="dica">${dica}</div>` : ''}`,
    });
}

export function paginaMensagem(tom: Tom, titulo: string, mensagem: string, extra = ''): string {
    return layout({
        titulo,
        tom,
        corpo: `<h1>${escapeHtml(titulo)}</h1><p>${escapeHtml(mensagem)}</p>${extra}`,
    });
}

// ---------- conexões ----------

const linhaStatus = (nome: string, c: Conexao) =>
    `<li class="status"><span class="dot ${c.estado}"></span><div><strong>${nome}</strong><span>${escapeHtml(c.mensagem)}</span></div></li>`;

export function paginaStatus(status: StatusConexoes, paginaCredenciais?: string): string {
    const link = paginaCredenciais
        ? `<div class="acoes"><a class="btn primario" href="${escapeHtml(paginaCredenciais)}">Abrir gerenciador de credenciais</a></div>`
        : '';
    const dica = status.pronto
        ? ''
        : `<div class="dica">As contas são conectadas no <strong>gerenciador de credenciais</strong>: a conta Google pelo login de lá e o Zoom pelas credenciais do app Server-to-Server no <code>.env</code> dele. Depois de corrigir, recarregue esta página.</div>`;
    const verificado = status.verificadoEm
        ? `<small>Verificado em ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: TIMEZONE }).format(new Date(status.verificadoEm))}</small>`
        : '';
    return layout({
        titulo: status.pronto ? 'Pronto' : 'Contas pendentes',
        tom: status.pronto ? 'sucesso' : 'aviso',
        badge: status.pronto ? '✓ Cadastro liberado' : '! Cadastro bloqueado',
        corpo: `<h1>${status.pronto ? 'Tudo pronto' : 'Contas pendentes'}</h1>
<p>${
            status.pronto
                ? 'Zoom e Google estão disponíveis pelo gerenciador de credenciais.'
                : 'O cadastro de lives fica bloqueado até o Zoom e o Google estarem disponíveis.'
        }</p>
<ul class="lista">${linhaStatus('Zoom', status.zoom)}${linhaStatus('Google Agenda', status.google)}</ul>
${dica}${link}${verificado}`,
    });
}
