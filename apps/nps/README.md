# nps

Relatório quinzenal de NPS das lives (substitui o fluxo do n8n). Nos dias `NPS_DIAS` (padrão 5 e 22) às
`NPS_HORA` (padrão 08:00, Brasília), o serviço:

1. lê a planilha de respostas do Google Forms (`NPS_PLANILHA`);
2. gera o dashboard interativo `relatorio_nps_dashboard_AAAA-MM-DD.html` — filtros de curso, turma,
   pergunta e período, evolução do NPS, distribuição, tabela por turma e comentários;
3. envia pelo Gmail para `NPS_DESTINATARIOS` (em cópia: `NPS_COPIA`), com um resumo dos últimos `NPS_PERIODO_DIAS` dias no corpo e
   o dashboard em anexo.

A conta Google (leitura da planilha e envio do e-mail) vem do **gerenciador de credenciais**
(`../credenciais`): ela precisa ter autorizado Planilhas e Gmail. Enquanto não estiver pronta, o envio
agendado espera e o log explica o que falta.

As colunas são reconhecidas pelo cabeçalho do Forms (carimbo de data/hora, curso, turma, nome da live,
comentário, contato com a coordenação); as perguntas de nota são as colunas numéricas de 0 a 10, na ordem
da planilha, com o texto do cabeçalho. O último envio fica em `/data/nps-estado.json` (volume `nps_data`),
então reiniciar não duplica o e-mail; se o serviço estava fora do ar no horário, o envio sai atrasado (até
3 dias). Sem `NPS_PLANILHA`/`NPS_DESTINATARIOS`, o serviço fica no ar desativado, com um aviso no log.

## Rotas administrativas

Publicadas só em `127.0.0.1:3200`; exigem `NPS_TOKEN` (`Authorization: Bearer` ou `?token=`).

| Rota            | O que faz                                                                   |
| --------------- | --------------------------------------------------------------------------- |
| `GET /previa`   | dashboard com os dados atuais (`?tipo=email` mostra o corpo do e-mail)      |
| `POST /enviar`  | envia agora para `NPS_DESTINATARIOS` (ou só para `?para=a@x.com,b@y.com`)   |

Abrindo `http://localhost:3200/previa?token=…`, aparece no canto inferior direito o botão **Enviar
relatório**. Ele traz os destinatários de `NPS_DESTINATARIOS`, que podem ser editados ali antes do envio.
O painel só aparece quando a prévia é acessada pelo próprio computador (Host `localhost`/`127.0.0.1`).

O e-mail vai em "Para" para `NPS_DESTINATARIOS` e em cópia (CC) para `NPS_COPIA` (opcional); o painel
mostra os dois campos, e a resposta de `/enviar` devolve `destinatarios` e `copia`. Com `?para=` e sem
`?copia=`, o envio não tem cópia. O envio manual não conta como o envio agendado.

```bash
bun install   # na raiz do monorepo
bun test
bun run typecheck
```
