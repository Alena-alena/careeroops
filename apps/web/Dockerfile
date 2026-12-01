# The React app: built once, served by nginx, which also passes /api to the
# API (as Vite's proxy does in development). From the repository root:
#   docker build -f apps/web/Dockerfile .
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @careeroops/web...
COPY apps/web apps/web
RUN pnpm --filter @careeroops/web build

FROM nginx:1.29-alpine
COPY infra/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
