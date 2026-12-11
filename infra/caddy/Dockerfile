FROM node:26-bookworm-slim AS web-build

WORKDIR /build
ENV NG_CLI_ANALYTICS=false CAPACITOR_TELEMETRY=false

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/angular.json frontend/tsconfig.json frontend/tsconfig.app.json frontend/ngsw-config.json ./
COPY frontend/src ./src
COPY frontend/public ./public

RUN npm run build

FROM caddy:2-alpine

COPY infra/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /build/dist/partenova-frontend/browser/ /srv/
