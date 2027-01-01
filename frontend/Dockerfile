# --- Build-Stage ---
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install

# Modell-/WASM-Dateien für die Hintergrund-Freistellung self-hosten:
# werden vom IMG.LY-CDN geladen und nach public/bg-removal/ entpackt.
# Fehler sind NICHT fatal — die App zeigt beim ersten "Freistellen"-Klick
# eine klare Meldung, bis die Dateien per `npm run fetch:bg-models`
# nachgereicht wurden.
COPY scripts/fetch-bg-removal-models.mjs scripts/
RUN node scripts/fetch-bg-removal-models.mjs

COPY . .
RUN npm run build

# --- Serve-Stage ---
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80