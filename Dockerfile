# ТракSOS: сервер + собранное веб-приложение в одном образе
FROM node:22-alpine AS build
ARG BUILD_REV=unknown
ENV TRAKSOS_BUILD_REV=$BUILD_REV
WORKDIR /app
COPY package.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm install --workspaces --include-workspace-root=false
COPY server server
COPY web web
RUN npm -w web run build

FROM node:22-alpine
ARG BUILD_REV=unknown
ENV TRAKSOS_BUILD_REV=$BUILD_REV
WORKDIR /app
ENV NODE_ENV=production PORT=8080 WEB_ROOT=/app/web/dist
COPY package.json ./
COPY server/package.json server/
RUN npm install -w server --omit=dev && npm cache clean --force
# Ship only code required by the running API (not tests, fixtures or seed data).
# Migrations are required at startup, and tsconfig preserves TSX options.
COPY server/src server/src
# Runtime dependency of the opt-in special-equipment editorial search.
COPY server/scripts/techbaseSpecialFieldSearch.mjs server/scripts/techbaseSpecialFieldSearch.mjs
COPY server/migrations server/migrations
COPY server/tsconfig.json server/tsconfig.json
COPY --from=build /app/web/dist web/dist
RUN chown -R node:node /app/server /app/web \
    && chmod -R u+rwX /app/server /app/web
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1
CMD ["node", "--import", "tsx", "server/src/main.ts"]
