# credenciais

Gerenciador de credenciais das automações da comunidade. É o **único serviço que guarda os segredos**
do Google (cliente OAuth + refresh token da conta da comunidade) e do Zoom (app Server-to-Server). As
automações pedem a ele um *access token* pronto para uso, então não precisam de login próprio nem de
cópias das credenciais.

| Porta | Quem acessa                         | O que tem                                                     |
| ----- | ----------------------------------- | ------------------------------------------------------------- |
| 3100  | pública (túnel Cloudflare)          | `GET /` status das contas e login do Google, `GET /health`    |
| 3101  | só a rede interna do Compose        | API de tokens para as automações (`Authorization: Bearer`)    |

## API interna

Todas as rotas exigem `Authorization: Bearer <CREDENCIAIS_TOKEN>`.

| Rota                    | Resposta                                                                       |
| ----------------------- | ------------------------------------------------------------------------------ |
| `GET /v1/google/token`  | `200 { access_token, expira_em, escopos }` · `503 { erro: "NAO_CONECTADO" }`   |
| `GET /v1/zoom/token`    | idem (`503 CREDENCIAIS_RECUSADAS` se o Zoom recusar o app)                     |
| `GET /v1/status`        | status de cada conta (`estado`: `ok` / `pendente` / `erro`, mensagem, escopos) |

`?renovar=1` força um token novo (use quando a API do Google/Zoom recusar o anterior com 401). Os tokens
ficam em cache até 1 min antes de expirar; o refresh token novo que o Google eventualmente devolve é salvo.

## Conectar as contas

- **Google:** abra a página pública, informe `CREDENCIAIS_ADMIN_TOKEN` e autorize a conta da comunidade.
  O login pede os escopos de `GOOGLE_ESCOPOS` (padrão: Agenda, leitura de Planilhas e envio pelo Gmail);
  a conta só aparece como conectada se autorizar todos. O refresh token fica no volume
  `google_oauth_data`. Se o Google revogar a autorização ou faltar algum escopo, a página volta a mostrar
  o botão de conectar.
- **Zoom:** sem login pelo navegador; o token é gerado com `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID` e
  `ZOOM_CLIENT_SECRET`. A página mostra os escopos concedidos ao app.

> Se a tela de consentimento OAuth do projeto no Google Cloud estiver em **Testing**, o Google expira o
> refresh token em 7 dias. Em *Google Auth Platform → Audience*, clique em **Publish app**.

## Configuração

Veja `.env.example`. `GOOGLE_REDIRECT_URI` é a URL pública do gerenciador + `/auth/google/callback`, e
precisa estar cadastrada no cliente OAuth do Google. No túnel Cloudflare, aponte o hostname público para
`http://credenciais:3100` (nunca para a porta 3101).

```bash
bun install   # na raiz do monorepo
bun test
bun run typecheck
```
