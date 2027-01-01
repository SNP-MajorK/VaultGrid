#!/usr/bin/env node
// Self-Hosting der Modell-/WASM-Ressourcen für @imgly/background-removal.
//
// Laedt package.tgz vom IMG.LY-CDN (staticimgly.com), entpackt dessen
// dist/-Ordner nach public/bg-removal/ und behaelt NUR die resources bei,
// die die App braucht (WASM-Runtime + quantisiertes Modell isnet_quint8;
// die vollen Modelle ~252 MB entfallen). Damit holt die App die Modelle
// beim ersten "Freistellen"-Klick vom eigenen Server (Pi/nginx, LAN) und
// nicht von einem externen CDN.
//
// Fehler sind NICHT fatal: der Build/Build-Schritt laeuft weiter; die
// Hintergrund-Freistellung meldet dann beim ersten Klick eine klare
// Fehlermeldung, bis die Dateien nachgereicht wurden
// (npm run fetch:bg-models).
//
// Aufruf: node scripts/fetch-bg-removal-models.mjs
// (npm run fetch:bg-models) — wird auch vom frontend/Dockerfile genutzt.
import { spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "public", "bg-removal");
const marker = path.join(outDir, ".version");

/** Ressourcen, die die App braucht: die ORT-WASM-Runtime (alle Varianten,
 *  sind klein) + NUR das quantisierte Modell (~42 MB). Die vollständigen
 *  isnet-Modelle (~252 MB) bleiben raus — die App nutzt sie nicht. */
const KEEP_PREFIXES = ["/onnxruntime-web/", "/models/isnet_quint8"];

// Passende Data-Package-Version = Version der installierten Library
let version = null;
try {
  version = JSON.parse(
    readFileSync(path.join(root, "node_modules", "@imgly", "background-removal", "package.json"), "utf8"),
  ).version;
} catch {
  /* node_modules noch nicht installiert */
}
if (!version) {
  console.warn("[bg-removal] WARNUNG: @imgly/background-removal ist nicht installiert — Modell-Download uebersprungen.");
  process.exit(0);
}

if (existsSync(marker) && readFileSync(marker, "utf8").trim() === version) {
  console.log(`[bg-removal] Modelle v${version} bereits vorhanden (public/bg-removal/) — uebersprungen.`);
  process.exit(0);
}

const url = `https://staticimgly.com/@imgly/background-removal-data/${version}/package.tgz`;
const cacheDir = path.join(root, "node_modules", ".cache");
const tgzBase = `bg-removal-data-${version}.tgz`;
const tgz = path.join(cacheDir, tgzBase);
mkdirSync(cacheDir, { recursive: true });

try {
  if (existsSync(tgz)) {
    console.log(`[bg-removal] Cache genutzt: ${tgzBase}`);
  } else {
    console.log(`[bg-removal] Lade ${url} ...`);
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    await pipeline(res.body, createWriteStream(tgz));
  }

  // Entpacken: tar gibt es auf Alpine (busybox) und Windows 10+ (bsdtar).
  // WICHTIG (Windows/Git-Bash): nur den Basisnamen ohne Laufwerk übergeben —
  // ein Argument wie "C:\..." wird von GNU tar als "Host: Pfad" (Remote) gedeutet.
  const tmp = path.join(cacheDir, `bg-removal-extract-${version}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const r = spawnSync("tar", ["-xzf", `../${tgzBase}`], { cwd: tmp, stdio: "inherit" });
  if (r.status !== 0) throw new Error("tar -xzf fehlgeschlagen");

  const distDir = path.join(tmp, "package", "dist");
  if (!existsSync(distDir)) throw new Error("package/dist im Archiv nicht gefunden");
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(path.dirname(outDir), { recursive: true });
  cpSync(distDir, outDir, { recursive: true });

  // Nur benötigte Ressourcen behalten (App nutzt isnet_quint8 + WASM-Runtime)
  const manifestPath = path.join(outDir, "resources.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const kept = {};
  const keepNames = new Set(["resources.json"]);
  for (const [resPath, res] of Object.entries(manifest)) {
    if (!KEEP_PREFIXES.some((p) => resPath.startsWith(p))) continue;
    kept[resPath] = res;
    for (const chunk of res.chunks ?? []) keepNames.add(chunk.name);
  }
  for (const entry of readdirSync(outDir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name === ".version") continue;
    if (!keepNames.has(entry.name)) rmSync(path.join(outDir, entry.name), { force: true });
  }
  writeFileSync(manifestPath, JSON.stringify(kept));
  writeFileSync(marker, version);
  rmSync(tmp, { recursive: true, force: true });

  const entries = await readdir(outDir);
  console.log(`[bg-removal] ✓ Modelle v${version} nach public/bg-removal/ entpackt (${entries.length} Einträge).`);
} catch (e) {
  // Kaputte/teilweise Downloads verwerfen, damit der nächste Lauf neu lädt
  rmSync(tgz, { force: true });
  console.warn(`[bg-removal] WARNUNG: Download/Entpacken fehlgeschlagen: ${e?.message ?? e}`);
  console.warn(`[bg-removal] Der Build laeuft weiter. Die Hintergrund-Freistellung zeigt beim ersten`);
  console.warn(`[bg-removal] Klick eine Fehlermeldung, bis die Dateien per 'npm run fetch:bg-models'`);
  console.warn(`[bg-removal] nachgereicht wurden.`);
  process.exit(0);
}