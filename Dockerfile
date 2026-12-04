# syntax=docker/dockerfile:1

FROM node:26.14.0-alpine AS base
RUN apk add --no-cache libc6-compat
ENV PNPM_HOME=/pnpm
# corepack guarda acá el binario de pnpm. Con el cache mount en cada RUN que usa pnpm se baja
# una sola vez por versión: sin esto, cada deploy lo bajaba de npm y un npm lento lo tiraba.
ENV COREPACK_HOME=/corepack
ENV PATH="$PNPM_HOME:$PATH"
# Node 25+ ya no trae corepack: se instala desde npm, en versión fija.
RUN npm install -g corepack@0.36.0 && corepack enable
WORKDIR /app

# Builder
FROM base AS builder
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml* ./
RUN --mount=type=cache,id=corepack,target=/corepack --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --store-dir=/pnpm/store

COPY . .
RUN --mount=type=cache,id=corepack,target=/corepack pnpm run build

# Runner
FROM base AS runner
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs

EXPOSE 3000

# Coolify no da por bueno un deploy hasta que esto pasa, y marca el contenedor como "unhealthy" si
# después deja de pasar. `/api/health` no toca la base, pero da 500 si el server no terminó de
# arrancar (migraciones). El start-period cubre el minuto que esperan las migraciones a la base.
# Con `node` y `fetch` porque la imagen no trae curl.
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["node", "server.js"]
