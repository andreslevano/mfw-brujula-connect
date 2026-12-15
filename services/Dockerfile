# Imagen común de los servicios. Contexto: la raíz del repositorio.
#   docker build -f services/Dockerfile --build-arg SERVICE=ingress .
FROM node:20-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages packages
COPY services services
COPY apps/console/package.json apps/console/
RUN npm ci --ignore-scripts
COPY scripts scripts
COPY tsconfig.base.json ./
ARG SERVICE
RUN node scripts/build-services.mjs "$SERVICE"

# Solo las dependencias de producción de este servicio.
FROM node:20-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages packages
COPY services services
COPY apps/console/package.json apps/console/
ARG SERVICE
RUN npm ci --omit=dev --ignore-scripts --workspace "services/$SERVICE" --include-workspace-root \
  && mkdir -p "services/$SERVICE/node_modules"

FROM node:20-slim
ARG SERVICE
ENV NODE_ENV=production SERVICE=${SERVICE}
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/services/${SERVICE}/node_modules services/${SERVICE}/node_modules
COPY --from=build /app/services/${SERVICE}/package.json services/${SERVICE}/package.json
COPY --from=build /app/services/${SERVICE}/dist services/${SERVICE}/dist
USER node
CMD ["sh", "-c", "exec node --enable-source-maps services/$SERVICE/dist/main.js"]
