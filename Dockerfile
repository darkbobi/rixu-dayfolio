FROM node:22-alpine AS web
WORKDIR /web
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine AS backend
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci
COPY src/domain /app/src/domain
COPY src/lib/eventStream.ts /app/src/lib/eventStream.ts
COPY server/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production STATIC_DIR=/app/out PORT=3000
WORKDIR /app
COPY --from=web /web/out ./out
COPY --from=backend /app/server/dist ./dist
COPY --from=backend /app/server/node_modules ./node_modules
COPY server/package.json ./
ARG RELEASE_SHA=local
RUN printf '{"revision":"%s"}\n' "$RELEASE_SHA" > /app/out/version.json
USER node
EXPOSE 3000
CMD ["node","dist/index.js"]
