# Production image: built CRM web app + API.
# PostgreSQL stays a separate container. See docker-compose.hub.yml.
FROM node:20-alpine AS build

RUN corepack enable && corepack prepare pnpm@9.12.3 --activate

WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/web ./apps/web
COPY apps/worker/package.json ./apps/worker/package.json

RUN pnpm install --frozen-lockfile --filter @packages/shared --filter @packages/validation --filter @apps/api... --filter @apps/web...

COPY swayam.css ./swayam.css
ENV VITE_API_URL=/api
RUN pnpm --filter @packages/shared --filter @packages/validation build \
  && pnpm --filter @apps/api build \
  && pnpm --filter @apps/web build \
  && pnpm --filter @apps/api deploy --prod /out

FROM node:20-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    RUN_MIGRATIONS=true \
    WEB_ROOT=/app/web \
    CLIENT_URL=*

COPY --from=build /out ./
COPY --from=build /app/apps/api/migrations ./migrations
COPY --from=build /app/apps/web/dist ./web

EXPOSE 8080

CMD ["node", "dist/server.js"]
