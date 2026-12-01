# The NestJS API. Built from the repository root (the pnpm workspace):
#   docker build -f apps/api/Dockerfile .
# One image for the API and for its migrations (compose runs both).
FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter @careeroops/api...
COPY apps/api apps/api
RUN pnpm --filter @careeroops/api build

FROM base
ENV NODE_ENV=production
COPY --from=build /app /app
WORKDIR /app/apps/api
# Uploaded CVs; compose mounts a volume here
ENV FILES_DIR=/data/files
EXPOSE 3000
CMD ["node", "dist/main"]
