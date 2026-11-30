# BUBS DROP — прод-образ: сборка клиента + запуск API на Node 22
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
RUN addgroup -S bubs && adduser -S bubs -G bubs
COPY --from=build --chown=bubs:bubs /app /app
USER bubs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "--experimental-strip-types", "src/server/index.ts"]
