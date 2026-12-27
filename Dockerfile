# syntax=docker/dockerfile:1
# Use the official Node.js 24 Alpine image for smaller size
FROM node:24-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PNPM_STORE_DIR="/pnpm/store"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable pnpm
WORKDIR /app

COPY package.json ./

# Fetch the correct pnpm version without installing deps
# This reads the "packageManager" field and downloads that pnpm version
RUN corepack prepare --activate $(node -p "require('./package.json').packageManager")
RUN pnpm --version

# Install dependencies only when needed
FROM base AS deps

# Copy package files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# Rebuild the source code only when needed
FROM base AS builder

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Next.js collects completely anonymous telemetry data about general usage.
# Learn more here: https://nextjs.org/telemetry
# Uncomment the following line in case you want to disable telemetry during the build.
ENV NEXT_TELEMETRY_DISABLED=1
ENV SKIP_ENV_VALIDATION=1

RUN --mount=type=cache,id=next,target=./.next/cache pnpm build

# Production image, copy all the files and run next
FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
# Uncomment the following line in case you want to disable telemetry during runtime.
ENV NEXT_TELEMETRY_DISABLED=1

# Copy the public folder from the project as it's not included in the build output
COPY --from=builder /app/public ./public

# Automatically leverage output traces to reduce image size
# https://nextjs.org/docs/advanced-features/output-file-tracing
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# The command line for an admin who lost the password; Node runs it as it is.
COPY --from=builder /app/scripts/admin.ts ./scripts/
COPY --from=builder /app/src/lib/password.ts /app/src/lib/secret-files.ts ./src/lib/
RUN echo '{ "type": "module" }' | tee scripts/package.json > src/package.json
COPY LICENSE NOTICE ./

# The application files stay owned by root, so the server cannot rewrite its
# own code. It only writes the Next.js data cache.
RUN mkdir -p .next/cache && chown node:node .next/cache
USER node

EXPOSE 6111

ENV PORT=6111
ENV HOSTNAME="0.0.0.0"

# Also says "unhealthy" when the database does not answer.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s \
  CMD wget -Y off -qO /dev/null "http://127.0.0.1:$PORT/api/health" || exit 1

# server.js is created by next build from the standalone output
# https://nextjs.org/docs/pages/api-reference/next-config-js/output
CMD ["node", "server.js"]
