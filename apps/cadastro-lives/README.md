# cadastro-lives

Porta em Bun + Zod do workflow n8n **"Cadastro de lives"**: valida o pedido, cria a reunião no Zoom (quando não vem link), o evento no Google Calendar e o evento no Discord — e desfaz tudo se algum passo falhar.

## Rodando

```bash
bun install   # na raiz do monorepo
cp .env.example .env   # preencha
bun run dev            # http://localhost:3000
bun test
bun run typecheck
```

O handler exporta `export default { fetch }`, então roda igual em `Bun.serve`, no
[bun-lambda](https://github.com/oven-sh/bun/tree/main/packages/bun-lambda) (AWS Lambda com runtime Bun)
e em qualquer plataforma serverless que aceite um handler `fetch(Request) => Response`.
`bun run build` gera `dist/handler.js`.

## Contrato

`GET /cadastrarLive?...` (compatível com o webhook antigo) ou `POST` com JSON / form.

| Campo                                          | Regra                                                                      |
| ---------------------------------------------- | -------------------------------------------------------------------------- |
| `token`                                        | igual a `CADASTRO_TOKEN` (também aceito via `Authorization: Bearer`)       |
| `tema`                                         | obrigatório, até 90 caracteres                                             |
| `tipo_evento`                                  | `Live`, `Grupo de estudos`, `Mentoria` ou `Hackaton`                       |
| `email_host`                                   | um ou mais e-mails (separados por vírgula, `;`, espaço ou linha, ou parâmetro repetido) |
| `email_convidado`                              | opcional; zero ou mais e-mails, no mesmo formato                           |
| `email_coordenador`, `email_turma`             | um e-mail                                                                  |
| `turma`                                        | obrigatório                                                                |
| `ano`, `mes`, `dia`, `hora_inicio`, `hora_fim` | data válida, `HH:mm`, horário de Brasília; início no futuro e antes do fim |
| `link_do_zoom`                                 | opcional; se ausente, a reunião é criada                                   |
| `fase`                                         | opcional (repassada ao Discord)                                            |

### Respostas

| Status | Quando                                                                                                              |
| ------ | ------------------------------------------------------------------------------------------------------------------- |
| `201`  | cadastrado — `{ linkZoom, zoomMeetingId?, calendarEventId, calendarLink?, discordEventId? }`                        |
| `401`  | token inválido                                                                                                      |
| `422`  | validação — `detalhes: [{ campo, mensagem }]` (todos os erros de uma vez)                                           |
| `502`  | falha numa integração; o que foi criado é desfeito. `detalhes.rollbackIncompleto` lista o que não deu para desfazer |

## Fluxo

1. Sem `link_do_zoom` → cria reunião (`"{turma} - {tema}"`, duração real do evento, `email_turma` como host alternativo, gravação em nuvem exceto em Grupo de estudos).
2. Cria evento `"[{turma}] {tema}"` no calendário, com o link na descrição e convites para host(s), convidado(s), coordenador e comunidade (`sendUpdates=all`).
3. Cria evento no Discord.
4. Falha em qualquer passo → remove o evento do calendário e a reunião que _este_ pedido criou.

## Docker

```bash
cp .env.example .env      # preencha
docker compose up -d --build
curl localhost:3000/health
```

O `Dockerfile` é multi-stage: instala com `--frozen-lockfile`, roda testes e `tsc` (o build falha se quebrarem),
gera um bundle único e copia só ele para uma imagem `oven/bun` distroless, rodando como não-root.
`GET /health` responde sem token nem credenciais e é usado pelo `HEALTHCHECK`.

### Compose do repositório

O cadastro roda junto com o bot, o **gerenciador de credenciais** (`../credenciais`) e o relatório de
NPS (`../nps`) pelo `docker-compose.yml` da raiz — veja `../README.md`. O cadastro não guarda segredos
do Google nem do Zoom: pede os access tokens ao gerenciador em `CREDENCIAIS_URL` com `CREDENCIAIS_TOKEN`.

### Contas conectadas antes de usar o cadastro

Ao subir, o serviço pergunta ao gerenciador se o Zoom e a conta Google estão disponíveis e **bloqueia
`/cadastrarLive` com `503 CONTAS_NAO_CONECTADAS`** até os dois estarem ok. Além do token, ele confere as
permissões: o app do Zoom precisa de `meeting:write:meeting:admin` e `meeting:delete:meeting:admin`, e a
conta Google precisa ter autorizado o Google Agenda. `GET /` mostra o status (com link para o gerenciador,
se `CREDENCIAIS_PAGINA` estiver definida) e `GET /ready` responde 200 só quando o cadastro está liberado.
`/health` responde sempre (liveness). As contas são revalidadas a cada 30 min e, se o gerenciador avisar
que uma conta caiu durante um cadastro, na próxima requisição.
