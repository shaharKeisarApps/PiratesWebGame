# Production multi-stage Dockerfile for Fly.io
FROM node:22-slim AS base
WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/server/package.json ./apps/server/
COPY apps/web/package.json ./apps/web/

RUN npm install --workspaces --include-workspace-root

# Copy source and build shared -> server -> web
COPY packages/shared ./packages/shared
COPY apps/server ./apps/server
COPY apps/web ./apps/web

RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001

CMD ["npm", "start"]
