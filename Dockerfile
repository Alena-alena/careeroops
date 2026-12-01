# The deployed app (decision 011): one image where the NestJS API also serves
# the built web app (WEB_DIR), so one Render service is both. The AI service
# has its own image (services/ai/Dockerfile). For local Docker runs the
# compose file builds apps/api and apps/web separately instead.
FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @careeroops/api... --filter @careeroops/web...
COPY apps/api apps/api
COPY apps/web apps/web
RUN pnpm --filter @careeroops/api build && pnpm --filter @careeroops/web build

FROM base
ENV NODE_ENV=production WEB_DIR=/app/apps/web/dist FILES_DIR=/data/files
COPY --from=build /app /app
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/main"]
