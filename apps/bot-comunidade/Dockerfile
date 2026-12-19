ARG BUN_VERSION=1.5.0

# Contexto de build = raiz do monorepo (ver docker-compose.yml)
# O schema do SQLite é criado pelo próprio bot na primeira execução (volume /data).

# Stage 1: Dependências
FROM oven/bun:${BUN_VERSION} AS deps
WORKDIR /app

# Manifestos de todos os workspaces + lockfile único da raiz
COPY package.json bun.lock ./
COPY shared/package.json shared/
COPY apps/bot-comunidade/package.json apps/bot-comunidade/
COPY apps/cadastro-lives/package.json apps/cadastro-lives/
COPY apps/credenciais/package.json apps/credenciais/
COPY apps/nps/package.json apps/nps/

# Instala apenas as dependências de produção do bot
RUN bun install --frozen-lockfile --production --filter @comunidade/bot-comunidade

# Stage 2: Execução final
FROM oven/bun:${BUN_VERSION} AS runner
WORKDIR /app/apps/bot-comunidade

ENV NODE_ENV=production
ENV SQLITE_PATH=/data/slim.sqlite

RUN mkdir -p /data && chown -R bun:bun /data /app

# 1. Copia dependências (hoisted na raiz + as locais do workspace, se houver)
COPY --from=deps --chown=bun:bun /app/node_modules /app/node_modules
COPY --from=deps --chown=bun:bun /app/apps/bot-comunidade/node_modules ./node_modules

# 2. Copia o código-fonte do bot
COPY --chown=bun:bun apps/bot-comunidade ./

USER bun
EXPOSE 9996

CMD [ "bun", "run", "start" ]
