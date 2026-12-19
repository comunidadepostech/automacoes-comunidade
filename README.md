# Automações da comunidade

Monorepo ([Bun workspaces](https://bun.sh/docs/install/workspaces)) com os serviços que automatizam a
operação da comunidade: bot do Discord, cadastro de lives, relatório de NPS e o gerenciador de
credenciais que serve de cofre para os demais.

| Serviço                                      | O que faz                                                                    | Porta                       |
| -------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------- |
| [`apps/bot-comunidade`](apps/bot-comunidade) | bot do Discord (recebe os eventos criados pelo cadastro)                     | interna 9996                |
| [`apps/credenciais`](apps/credenciais)       | **gerenciador de credenciais**: guarda Google e Zoom e entrega access tokens | 3100 (túnel) · 3101 interna |
| [`apps/cadastro-lives`](apps/cadastro-lives) | cadastro de lives: Zoom + Google Agenda + Discord                            | 3000 (túnel)                |
| [`apps/nps`](apps/nps)                       | relatório quinzenal de NPS por e-mail (Sheets + Gmail)                       | 127.0.0.1:3200              |

## Estrutura

```
apps/               um diretório por serviço (package.json, Dockerfile, .env.example, README.md)
shared/             @comunidade/shared: errors, escopos, http e cliente do `credenciais`
deploy/             .env do túnel Cloudflare
scripts/            verificações do repositório (check-repo.ts)
.github/workflows/  CI (ci.yml), CodeQL e release
docker-compose.yml  sobe tudo
```

Um único `bun.lock` na raiz. As automações importam o código comum assim:

```ts
import { createCredenciaisClient } from '@comunidade/shared/credenciais'; // também /errors, /escopos, /http
```

Só o `credenciais` tem os segredos do Google e do Zoom. As automações pedem tokens a ele pela rede interna
do Compose (`http://credenciais:3101`) com o mesmo `CREDENCIAIS_TOKEN`; uma automação nova só precisa
desse token e do cliente `@comunidade/shared/credenciais`.

## Desenvolvimento

Requer [Bun](https://bun.sh) 1.4+ e Docker (para o Compose).

```bash
bun install               # instala todos os workspaces
bun run typecheck         # bun check em cada workspace
bun run lint              # bun lint (bot)
bun run fmt               # bun fmt (formata o repo)
bun run test              # testes de todos os workspaces
bun run check             # higiene: .env.example em todo serviço, sem segredos versionados
bun run audit             # vulnerabilidades conhecidas nas dependências
```

Para rodar um serviço isolado: `bun --cwd apps/<serviço> dev`.

### CI

O workflow [`ci.yml`](.github/workflows/ci.yml) roda em push e pull request para `main`: higiene do repo,
typecheck, lint, testes, `bun audit`, build das quatro imagens Docker e validação do `docker-compose.yml`.
Há ainda o CodeQL (pull requests) e o [release](.github/workflows/release.yml), que cria a tag de versão
a cada merge na `main`. O Dependabot atualiza as dependências e as actions toda semana.

## Subir com Docker Compose

```bash
for d in apps/bot-comunidade apps/credenciais apps/cadastro-lives apps/nps deploy; do
  cp $d/.env.example $d/.env
done
# preencha os .env; CREDENCIAIS_TOKEN igual nos três serviços; DISCORD_BOT_TOKEN do cadastro = WEBHOOK_TOKEN do bot
docker compose --env-file ./deploy/.env up -d --build
```

Sempre rode o Compose inteiro (e com `--env-file ./deploy/.env`): subir só um serviço pode parar o túnel.
Os Dockerfiles usam a raiz do repositório como contexto e rodam testes e typecheck durante o build.

No túnel Cloudflare, configure dois hostnames públicos:

- cadastro → `http://cadastro-lives:3000`
- gerenciador → `http://credenciais:3100` (a URL usada em `GOOGLE_REDIRECT_URI` e em `CREDENCIAIS_PAGINA`)

### Banco do bot e cadastro dos servidores

Por padrão o bot roda em modo SLIM, com SQLite em `/data/slim.sqlite` (volume `sqlite_data`, criado na
primeira execução). Para usar PostgreSQL, defina `BOT_SLIM=false` e `POSTGRES_PASSWORD` em `deploy/.env` e suba
com `--profile postgres` (o banco fica em `127.0.0.1:5432`, acessível por psql/DBeaver; as migrações rodam
sozinhas). Em qualquer modo, cadastre os IDs dos servidores com `docker compose exec bot bun run guilds add <guild_id> <sigla> "<clusters>"`
e reinicie o bot. Detalhes em [`apps/bot-comunidade/README.md`](apps/bot-comunidade/README.md#cadastrando-os-servidores).

Depois abra a página do gerenciador e conecte a conta Google. O cadastro e o NPS ficam aguardando até as
contas estarem prontas.

## Segredos

Nenhum `.env` é versionado (só os `.env.example`, sem valores) e `bun run check` falha se algum aparecer.
Dados locais (`*.sqlite`, `logs/`) também ficam fora do Git e das imagens Docker. Se um segredo vazar,
revogue-o no provedor (Discord, Google, Zoom, Cloudflare) e gere outro.
