FROM node:24-alpine AS dependencies
WORKDIR /srv
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json
RUN corepack pnpm install --filter @lonely-chart/api --prod --frozen-lockfile --ignore-scripts

FROM node:24-alpine
WORKDIR /srv
COPY --from=dependencies /srv/node_modules ./node_modules
COPY --from=dependencies /srv/apps/api ./apps/api
COPY apps/api/*.mjs ./apps/api/
COPY apps/teams/public ./apps/teams/public
COPY apps/cli/assets/offline-player.html ./apps/cli/assets/
COPY apps/cli/assets/studio/lcl_wasm.wasm ./apps/cli/assets/studio/
COPY packages/compiler/src/index.ts packages/compiler/src/folder.ts ./packages/compiler/src/
COPY packages/player/src/offline.ts ./packages/player/src/
COPY packages/design-system/src/tokens.css ./packages/design-system/src/
COPY libraries/assets ./libraries/assets
RUN mkdir /data && chown node:node /data
USER node
ENV LC_HOST=0.0.0.0 LC_DB_FILE=/data/teams.sqlite
EXPOSE 4781
CMD ["node","apps/api/server.mjs"]
