# syntax=docker/dockerfile:1
# --- Build-Stage ---
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
# Cache-Mount: npm-Downloads bleiben im Docker-Cache des Hosts —
# auch bei geaerterter package.json kommt nicht alles neu aus dem Netz.
# npm ci ist deterministisch (Lockfile) und schneller als npm install.
RUN --mount=type=cache,target=/root/.npm npm ci

# Modell-/WASM-Dateien für die Hintergrund-Freistellung self-hosten:
# werden vom IMG.LY-CDN geladen und nach public/bg-removal/ entpackt.
# Fehler sind NICHT fatal — die App zeigt beim ersten "Freistellen"-Klick
# eine klare Meldung, bis die Dateien per `npm run fetch:bg-models`
# nachgereicht wurden.
COPY scripts/fetch-bg-removal-models.mjs scripts/
RUN node scripts/fetch-bg-removal-models.mjs

COPY . .
# Nur vite build — das Type-Checking (tsc -b) laeuft lokal/CI, nicht im
# Pi-Build (spart dort 30-90 s). Syntax- und Bundler-Fehler faellt vite
# weiterhin; reine Typfehler würde erst der lokale Build zeigen.
RUN npm run build:fast

# --- Serve-Stage ---
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80