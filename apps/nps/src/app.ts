import { timingSafeEqual } from 'node:crypto';
import { descrever } from '@comunidade/shared/errors';
import { gerarEmail } from './relatorio';
import type { NpsService } from './servico';

const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });

/** Comparação de tokens em tempo constante (só o tamanho pode vazar, o que não ajuda a adivinhar o segredo). */
const tokensIguais = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
};
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const LOCAL_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

const escapar = (s: string) =>
    s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A requisição veio pelo próprio computador (Host localhost/127.0.0.1), não por outra máquina. */
const acessoLocal = (req: Request) => LOCAL_RE.test(req.headers.get('host') ?? '');

/**
 * Painel de envio, inserido só na prévia acessada localmente. Os destinatários começam com os do .env
 * e podem ser editados aqui antes do envio. Usa o token da própria URL da prévia (`?token=`).
 */
function painelEnvio(destinatarios: string[], copia: string[]): string {
    return `
<div id="nps-envio" style="position:fixed;right:16px;bottom:16px;z-index:50;width:min(420px,calc(100vw - 32px));background:#fff;border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 10px 30px rgba(15,23,42,.18);padding:16px;font-family:Inter,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a">
  <div style="font-weight:700;font-size:15px;margin-bottom:8px">Enviar relatório por e-mail</div>
  <label for="nps-para" style="display:block;font-size:12px;color:#64748b;margin-bottom:4px">Para (separados por vírgula)</label>
  <textarea id="nps-para" rows="2" style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:8px;font:13px/1.4 monospace;resize:vertical">${escapar(destinatarios.join(', '))}</textarea>
  <label for="nps-copia" style="display:block;font-size:12px;color:#64748b;margin:8px 0 4px">Em cópia (opcional)</label>
  <textarea id="nps-copia" rows="2" style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:8px;font:13px/1.4 monospace;resize:vertical">${escapar(copia.join(', '))}</textarea>
  <div style="display:flex;align-items:center;gap:12px;margin-top:10px">
    <button id="nps-enviar" type="button" style="background:#4f46e5;color:#fff;border:0;border-radius:8px;padding:9px 16px;font-weight:600;cursor:pointer">Enviar relatório</button>
    <span id="nps-status" role="status" style="font-size:13px;color:#475569"></span>
  </div>
</div>
<script>
(function () {
  var botao = document.getElementById("nps-enviar");
  var campoPara = document.getElementById("nps-para");
  var campoCopia = document.getElementById("nps-copia");
  var status = document.getElementById("nps-status");
  var separar = function (texto) { return texto.split(/[,;\\s]+/).filter(Boolean); };
  botao.addEventListener("click", async function () {
    var para = separar(campoPara.value);
    var copia = separar(campoCopia.value);
    var token = new URLSearchParams(location.search).get("token") || "";
    if (!token) { status.textContent = "Abra a prévia com ?token= na URL."; return; }
    if (!para.length) { status.textContent = "Informe ao menos um destinatário em Para."; return; }
    var msg = "Enviar o relatório para " + para.length + " destinatário(s)" +
      (copia.length ? " e " + copia.length + " em cópia" : "") + "?";
    if (!confirm(msg)) return;
    botao.disabled = true;
    status.textContent = "Enviando…";
    try {
      var res = await fetch("/enviar?para=" + encodeURIComponent(para.join(",")) +
        "&copia=" + encodeURIComponent(copia.join(",")), {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
      });
      var corpo = await res.json();
      if (!res.ok) throw new Error(corpo.mensagem || "HTTP " + res.status);
      status.textContent = "Enviado para " + corpo.destinatarios.length + " destinatário(s)" +
        (corpo.copia && corpo.copia.length ? " e " + corpo.copia.length + " em cópia" : "") + ".";
    } catch (e) {
      status.textContent = "Falhou: " + e.message;
    } finally {
      botao.disabled = false;
    }
  });
})();
</script>`;
}

/**
 * Rotas administrativas (porta publicada só em 127.0.0.1):
 *   GET  /previa            → dashboard com os dados atuais (`?tipo=email` mostra o corpo do e-mail)
 *                             e, acessado localmente, o painel para enviar o relatório
 *   POST /enviar            → envia agora (`?para=a@x.com,b@y.com` para enviar só a esses)
 */
export function createHandler(opts: {
    adminToken: string;
    nps: NpsService;
    googlePronto: () => Promise<boolean>;
    /** Destinatários padrão do painel (vêm do NPS_DESTINATARIOS). */
    destinatarios?: string[];
    /** Cópia padrão do painel (vem do NPS_COPIA). */
    copia?: string[];
}) {
    return async function handle(req: Request): Promise<Response> {
        const url = new URL(req.url);
        if (url.pathname === '/health') return json(200, { status: 'ok' });

        const rota = url.pathname === '/previa' ? 'previa' : url.pathname === '/enviar' ? 'enviar' : undefined;
        if (!rota) return json(404, { erro: 'NAO_ENCONTRADO', mensagem: 'Use GET /previa ou POST /enviar.' });

        const token =
            req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || url.searchParams.get('token') || '';
        if (!token || !tokensIguais(token, opts.adminToken)) {
            return json(401, { erro: 'TOKEN_INVALIDO', mensagem: 'Token inválido' });
        }
        if (rota === 'previa' ? req.method !== 'GET' : req.method !== 'POST') {
            return json(405, { erro: 'METODO_NAO_PERMITIDO', mensagem: rota === 'previa' ? 'Use GET.' : 'Use POST.' });
        }
        if (!(await opts.googlePronto())) {
            return json(503, {
                erro: 'CONTA_GOOGLE_PENDENTE',
                mensagem: 'Conecte a conta Google (com Planilhas e Gmail) no gerenciador de credenciais.',
            });
        }

        try {
            if (rota === 'previa') {
                const relatorio = await opts.nps.gerar();
                const email = url.searchParams.get('tipo') === 'email';
                let pagina = email ? gerarEmail(relatorio.resumo) : relatorio.html;
                if (!email && acessoLocal(req)) {
                    const i = pagina.lastIndexOf('</body>');
                    if (i !== -1)
                        pagina =
                            pagina.slice(0, i) +
                            painelEnvio(opts.destinatarios ?? [], opts.copia ?? []) +
                            pagina.slice(i);
                }
                return new Response(pagina, {
                    headers: {
                        'Content-Type': 'text/html; charset=utf-8',
                        'Cache-Control': 'no-store',
                        'Content-Security-Policy':
                            "default-src 'none'; script-src 'unsafe-inline' https://cdn.tailwindcss.com https://cdn.jsdelivr.net; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
                        'X-Content-Type-Options': 'nosniff',
                    },
                });
            }
            // Sem `para`/`copia` na URL, usa os padrões do .env. Com `para` e sem `copia`, não há cópia.
            const lerLista = (nome: string) => {
                const v = url.searchParams.get(nome);
                return v === null ? undefined : v.split(/[,;\s]+/).filter(Boolean);
            };
            const para = lerLista('para');
            const copia = lerLista('copia');
            if (para && !para.length) {
                return json(422, { erro: 'DADOS_INVALIDOS', mensagem: 'Informe ao menos um destinatário em `para`.' });
            }
            if ([...(para ?? []), ...(copia ?? [])].some((e) => !EMAIL_RE.test(e))) {
                return json(422, { erro: 'DADOS_INVALIDOS', mensagem: '`para` ou `copia` tem um e-mail inválido.' });
            }
            return json(200, {
                mensagem: 'Relatório enviado',
                ...(await opts.nps.enviar(para, copia ?? (para ? [] : undefined))),
            });
        } catch (err) {
            console.error(`NPS: falha ao gerar/enviar o relatório: ${descrever(err)}`);
            return json(502, {
                erro: 'NPS_FALHOU',
                mensagem: 'Não foi possível gerar ou enviar o relatório de NPS.',
            });
        }
    };
}
