# syntax=docker/dockerfile:1
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine AS builder
WORKDIR /app
ARG NEXT_PUBLIC_SITE_URL=
ARG NEXT_PUBLIC_CF_BEACON_TOKEN=
ARG NEXT_PUBLIC_CORRECTION_URL=
ARG ALLOW_MISSING_AUDIO_FILES=false
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_PUBLIC_CF_BEACON_TOKEN=${NEXT_PUBLIC_CF_BEACON_TOKEN} \
    NEXT_PUBLIC_CORRECTION_URL=${NEXT_PUBLIC_CORRECTION_URL} \
    ALLOW_MISSING_AUDIO_FILES=${ALLOW_MISSING_AUDIO_FILES}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build
RUN npm run voice:worker:build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# Sharp rasterizes the poster's SVG text with system fonts via Fontconfig.
# The Alpine runtime has no fonts by default, including Latin glyphs.
RUN apk add --no-cache fontconfig font-dejavu font-noto-cjk \
    && fc-cache -f \
    && test "$(fc-match -f '%{family}' 'DejaVu Sans')" = "DejaVu Sans" \
    && test "$(fc-match -f '%{family}' 'Noto Sans CJK SC')" = "Noto Sans CJK SC"

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/.local/voice-worker ./voice-worker
# Next bundles Zod into Web routes, so standalone tracing omits its package.
# The separately compiled Worker imports it directly at runtime.
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/zod ./node_modules/zod
COPY --from=builder --chown=nextjs:nodejs /app/data/companions ./data/companions
# Docker initializes the named volume from this writable, owned directory.
RUN mkdir -p /app/companion-data && chown nextjs:nodejs /app/companion-data
RUN mkdir -p /app/announcement-images && chown nextjs:nodejs /app/announcement-images
RUN mkdir -p /app/cinema-covers && chown nextjs:nodejs /app/cinema-covers
RUN node voice-worker/voice/runtime-check.js

USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD wget -qO- http://127.0.0.1:3000/health >/dev/null || exit 1
CMD ["node", "server.js"]
