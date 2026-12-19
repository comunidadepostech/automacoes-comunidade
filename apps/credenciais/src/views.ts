import { TIMEZONE } from './tempo';
import { nomeEscopo, type Conexao, type StatusCredenciais } from './estado';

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
    info: 'Credenciais',
};

export function layout(opts: { titulo: string; tom: Tom; badge?: string; corpo: string }): string {
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(opts.titulo)} · Credenciais</title><style>${STYLE}</style></head>
<body><main><span class="badge ${opts.tom}">${escapeHtml(opts.badge ?? ROTULO_BADGE[opts.tom])}</span>
${opts.corpo}</main></body></html>`;
}

export function paginaMensagem(tom: Tom, titulo: string, mensagem: string, extra = ''): string {
    return layout({
        titulo,
        tom,
        corpo: `<h1>${escapeHtml(titulo)}</h1><p>${escapeHtml(mensagem)}</p>${extra}`,
    });
}

export const VOLTAR = `<div class="acoes"><a class="btn" href="/">Voltar ao status</a></div>`;

const escoposTexto = (c: Conexao, google: boolean) =>
    c.escopos.length
        ? `<br><span>Permissões: ${escapeHtml(
              (google ? c.escopos.filter((e) => e.startsWith('https://www.googleapis.com/auth/')) : c.escopos)
                  .map(google ? nomeEscopo : (e) => e)
                  .join(', '),
          )}</span>`
        : '';

const linhaStatus = (nome: string, c: Conexao, google: boolean) =>
    `<li class="status"><span class="dot ${c.estado}"></span><div><strong>${nome}</strong><span>${escapeHtml(c.mensagem)}</span>${escoposTexto(c, google)}</div></li>`;

export function paginaStatus(status: StatusCredenciais): string {
    const form =
        status.google.estado === 'ok'
            ? ''
            : `<h2>Conectar conta Google</h2>
<p>Informe o token de administração (<code>CREDENCIAIS_ADMIN_TOKEN</code>) para autorizar a conta Google da comunidade.</p>
<form method="post" action="/auth/google/start">
<label>Token de administração<input type="password" name="setup_token" required autocomplete="off"></label>
<div><button class="btn primario" type="submit">Entrar com Google</button></div>
</form>`;
    const zoomDica =
        status.zoom.estado === 'ok'
            ? ''
            : `<div class="dica">O Zoom não tem login pelo navegador: ele usa as credenciais do app Server-to-Server no <code>.env</code>. Corrija o app ou as variáveis e recarregue esta página.</div>`;
    const verificado = status.verificadoEm
        ? `<small>Verificado em ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: TIMEZONE }).format(new Date(status.verificadoEm))}</small>`
        : '';
    return layout({
        titulo: status.pronto ? 'Contas conectadas' : 'Conecte as contas',
        tom: status.pronto ? 'sucesso' : 'aviso',
        badge: status.pronto ? '✓ Contas conectadas' : '! Ação necessária',
        corpo: `<h1>${status.pronto ? 'Tudo conectado' : 'Conecte as contas'}</h1>
<p>${
            status.pronto
                ? 'As automações da comunidade usam estas contas. Os tokens são renovados automaticamente.'
                : 'As automações (cadastro de lives, relatório de NPS) ficam aguardando até as contas estarem conectadas.'
        }</p>
<ul class="lista">${linhaStatus('Google', status.google, true)}${linhaStatus('Zoom', status.zoom, false)}</ul>
${zoomDica}${form}${verificado}`,
    });
}
