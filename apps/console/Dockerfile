# Consola y portal. Contexto: la raíz del repositorio.
#   docker build -f apps/console/Dockerfile .
FROM node:20-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Configuración web de Firebase: pública, se incrusta en el JavaScript del navegador al construir.
ARG NEXT_PUBLIC_FIREBASE_API_KEY=""
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=""
ARG NEXT_PUBLIC_FIREBASE_PROJECT_ID=""
ENV NEXT_PUBLIC_FIREBASE_API_KEY=$NEXT_PUBLIC_FIREBASE_API_KEY \
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=$NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN \
    NEXT_PUBLIC_FIREBASE_PROJECT_ID=$NEXT_PUBLIC_FIREBASE_PROJECT_ID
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
# Fuentes, logos y favicon del design system: Hosting reenvía todo a Cloud Run.
COPY --from=build /app/apps/console/public apps/console/public
USER node
CMD ["node", "apps/console/server.js"]
