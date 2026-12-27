# syntax=docker/dockerfile:1

# Stage 1: Build React + Vite frontend
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS client-builder
WORKDIR /build/client

COPY client/package.json client/package-lock.json ./
RUN npm ci

COPY client/ ./
RUN npm run build

# Stage 2: Production runtime (zero native addons — builds fast on arm64 & amd64)
FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=4000 \
    DATA_DIR=/data \
    COOKIE_SECURE=auto

WORKDIR /app/server

COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server/src ./src
COPY --from=client-builder /build/client/dist /app/client/dist

RUN mkdir -p /data/uploads && chown -R node:node /app /data

USER node

EXPOSE 4000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "--no-warnings", "src/index.js"]
