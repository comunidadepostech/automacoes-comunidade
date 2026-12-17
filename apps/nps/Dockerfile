ARG BUN_VERSION=1.4.4

# Contexto de build = raiz do monorepo (ver docker-compose.yml)
# ---------- deps: instala dependências a partir do lockfile ----------
FROM oven/bun:${BUN_VERSION} AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY shared/package.json shared/
COPY apps/bot-comunidade/package.json apps/bot-comunidade/
COPY apps/cadastro-lives/package.json apps/cadastro-lives/
COPY apps/credenciais/package.json apps/credenciais/
COPY apps/nps/package.json apps/nps/
RUN bun install --frozen-lockfile --filter @comunidade/nps

# ---------- build: testa, checa tipos e gera um bundle único ----------
FROM deps AS build
COPY tsconfig.base.json ./
COPY shared ./shared
COPY apps/nps ./apps/nps
WORKDIR /app/apps/nps
RUN bun test && bunx tsc --noEmit
RUN bun build src/main.ts --target=bun --outdir=dist --minify
RUN mkdir -m 700 /nps-data && touch /nps-data/.keep

# ---------- runtime: só o bundle, sem node_modules nem código-fonte ----------
FROM oven/bun:${BUN_VERSION}-distroless AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3200 \
    HOST=0.0.0.0
COPY --from=build /app/apps/nps/dist/main.js ./main.js
COPY --from=build --chown=65532:65532 --chmod=700 /nps-data /data

# usuário não-root (uid/gid 65532 = nonroot no distroless)
USER 65532:65532
EXPOSE 3200

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD ["/usr/local/bin/bun", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/health`).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

ENTRYPOINT ["/usr/local/bin/bun"]
CMD ["main.js"]
