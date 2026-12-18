# Build context is the repo root: docker build -f client/Dockerfile .
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund --workspace=shared --workspace=client --include-workspace-root
COPY shared shared
COPY client client
RUN npm run build -w client

FROM nginx:1.27-alpine
COPY client/nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/client/dist /usr/share/nginx/html
# Upstream game server (compose service name by default).
ENV SERVER_UPSTREAM=server:8080
# Only substitute our variable; leave nginx's $host, $uri etc. alone.
ENV NGINX_ENVSUBST_FILTER=SERVER_UPSTREAM
EXPOSE 80
