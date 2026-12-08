# ─── base ────────────────────────────────────────────────────────────────────
FROM node:25-alpine AS base
# pg_dump, pg_restore e psql para os backups da Administração. A versão precisa ser
# a do banco: 16 em produção (padrão); o Compose de desenvolvimento passa 18.
ARG PG_CLIENT_VERSION=16
RUN apk add --no-cache postgresql${PG_CLIENT_VERSION}-client
WORKDIR /app
COPY package*.json ./

# ─── dev ─────────────────────────────────────────────────────────────────────
FROM base AS dev
ENV NODE_ENV=development
RUN npm install
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev"]

# ─── deps (apenas prod) ───────────────────────────────────────────────────────
FROM base AS deps
RUN npm ci --omit=dev

# ─── prod ─────────────────────────────────────────────────────────────────────
FROM node:25-alpine AS prod
# pg_dump, pg_restore e psql para os backups da Administração (mesma versão do banco)
ARG PG_CLIENT_VERSION=16
RUN apk add --no-cache postgresql${PG_CLIENT_VERSION}-client
ARG APP_VERSION=prod
ARG APP_ENV=production
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION} \
    APP_ENV=${APP_ENV}

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Versão do rodapé: o commit (e a tag, se houver) do código que o Dokploy baixou
RUN node src/utils/versao.js .git versao.json && rm -rf .git

# Usuário não-root. Também está no grupo 70, o mesmo do container de backup, para
# ler e gravar a pasta de backups compartilhada (Administração > Backups).
# (o pacote do PostgreSQL já cria o grupo 70; se não existir, é criado aqui)
RUN addgroup -S appgroup && adduser -S appuser -G appgroup \
    && grupo="$(getent group 70 | cut -d: -f1)" \
    && if [ -z "$grupo" ]; then grupo=backups && addgroup -S -g 70 "$grupo"; fi \
    && addgroup appuser "$grupo"
USER appuser

EXPOSE 3000
CMD ["node", "src/server.js"]