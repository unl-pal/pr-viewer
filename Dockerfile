FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts ./
COPY scripts ./scripts
COPY src ./src
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production \
    PR_VIEWER_DATA_DIR=/input \
    PORT=8080
WORKDIR /app

COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node scripts/build-data.mjs scripts/serve-static.mjs scripts/docker-entrypoint.sh ./scripts/

USER node
EXPOSE 8080
ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
