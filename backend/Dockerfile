# syntax=docker/dockerfile:1
# Images:
#   runtime (default target) — api `node dist/main.js` and worker `node dist/worker.js`.
#                              No Prisma CLI, no dev dependencies (M-8, Phase 19.1).
#   migrate                  — one-off job `docker build --target migrate`; runs
#                              `prisma migrate deploy` as puso_migrator before api/worker roll out.

FROM node:22.21-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma
COPY src ./src
COPY scripts/prune-dev-optional.js ./scripts/prune-dev-optional.js
# `prisma` and `typescript` are optional peers of @prisma/client, so `npm prune --omit=dev` keeps
# them (lockfile: devOptional) together with the CLI's config loader (@prisma/config, effect,
# deepmerge-ts). The script removes exactly the devOptional packages; `--omit=optional` is not used
# because it would also drop the native argon2 binaries. node_modules/.prisma (generated client) stays.
RUN npx prisma generate && npm run build && npm prune --omit=dev && node scripts/prune-dev-optional.js

FROM deps AS migrate
ENV NODE_ENV=production
COPY prisma ./prisma
COPY scripts/prisma-as-migrator.js ./scripts/prisma-as-migrator.js
USER node
CMD ["node", "scripts/prisma-as-migrator.js", "migrate", "deploy"]

FROM node:22.21-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Apply pending OS security updates; npm/npx/corepack are not needed at runtime (CMD is plain `node`) and
# their bundled dependencies (tar, glob, minimatch, ...) were the Trivy findings in the base image.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && apt-get install -y --no-install-recommends openssl  && rm -rf /var/lib/apt/lists/*  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
