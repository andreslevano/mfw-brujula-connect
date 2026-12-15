# Consola y portal. Contexto: la raíz del repositorio.
#   docker build -f apps/console/Dockerfile .
FROM node:20-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages packages
COPY services services
COPY apps apps
RUN npm ci --ignore-scripts && npm run build -w @brujula/console

FROM node:20-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build /app/apps/console/.next/standalone ./
COPY --from=build /app/apps/console/.next/static apps/console/.next/static
USER node
CMD ["node", "apps/console/server.js"]
