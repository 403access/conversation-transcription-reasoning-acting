# syntax=docker/dockerfile:1

# Dashboard: Vite build served by nginx, which also proxies /api and /ws to core.
# Build context is the repository root so the npm workspace lockfile applies.
FROM node:22-alpine AS build

WORKDIR /repo

# Manifests first so dependency layers cache across source edits.
COPY package.json package-lock.json ./
COPY apps/dashboard/package.json apps/dashboard/
COPY apps/marketing/package.json apps/marketing/
COPY docs/package.json docs/
COPY e2e/package.json e2e/
RUN npm ci --workspace @ctra/dashboard --no-audit --no-fund

COPY apps/dashboard apps/dashboard
RUN npm run build --workspace @ctra/dashboard

FROM nginx:1.27-alpine

COPY apps/dashboard/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/dashboard/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=5 \
    CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1/healthz"]

CMD ["nginx", "-g", "daemon off;"]
