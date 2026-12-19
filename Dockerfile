FROM node:22-bookworm AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.sdk.json ./
COPY src ./src
COPY web ./web
COPY sdk ./sdk
RUN pnpm build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium ca-certificates ffmpeg qrencode \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile
COPY LICENSE LICENSING.md THIRD_PARTY_NOTICES.md ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/sdk ./sdk
ENV NODE_ENV=production \
  PORT=8787 \
  HOST=0.0.0.0 \
  CHROMIUM_PATH=/usr/bin/chromium \
  DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 8787
CMD ["node", "dist/server.js"]
