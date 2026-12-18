# Build context is the repo root (npm workspaces): docker build -f server/Dockerfile .
FROM node:22-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
# tsx is a devDependency of the server and runs the TypeScript source, so keep dev deps.
RUN npm ci --include=dev --no-audit --no-fund --workspace=shared --workspace=server --include-workspace-root \
 && npm cache clean --force
COPY shared shared
COPY server server
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npm", "start", "-w", "server"]
