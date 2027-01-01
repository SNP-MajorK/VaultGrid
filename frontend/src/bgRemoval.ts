/**
 * Hintergrund-Freistellung (On-Device-KI im Browser).
 *
 * Nutzt @imgly/background-removal (IS-Net, quantisiertes Modell ~40 MB).
 * Die Modell-/WASM-Dateien werden beim Docker-Build vom eigenen Server
 * bereitgestellt (frontend/public/bg-removal/, publicPath "/bg-removal/"),
 * damit nichts von externen CDNs geladen wird. Der erste Aufruf lädt die
 * Modelle vom Pi (LAN, schnell) und cached sie im Browser; alle weiteren
 * Läufe laufen ohne Netzwerk.
 *
 * Wichtig: Die Berechnung läuft zu 100 % im Browser des Nutzers (Handy) —
 * der Raspberry Pi rechnet nur die statischen Dateien aus.
 *
 * Die ML-Library wird per dynamischem Import geladen (Code-Splitting):
 * der Haupt-Bundle bleibt schlank, die KI wird erst beim ersten
 * "Freistellen" nachgeladen.
 */
import type { Config } from "@imgly/background-removal";

/** Maximale Kantenlänge vor der Freistellung (schneller + kleinere Uploads;
 *  das Backend verkleinert Originale ohnehin auf 2048 px). */
const MAX_SIDE = 1600;

/** Quantisiertes Modell (~40 MB) — für Phones am schnellsten und speicher-
 *  schonendsten; für Inventar-Fotos ausreichend genau. */
const MODEL = "isnet_quint8" as const;

/** Absolute URL zum selbst gehosteten Modell-Ordner. Die Library macht
 *  `new URL(..., publicPath)` — der URL-Konstruktor verlangt eine ABSOLUTE
 *  Basis-URL; root-relativ wie "/bg-removal/" wirft "Invalid base URL".
 *  Aus location.origin abgeleitet, damit es auf dem Pi (Zugriff per IP:Port)
 *  genauso funktioniert wie lokal. */
const PUBLIC_PATH = `${window.location.origin}/bg-removal/`;

const CONFIG: Config = {
  publicPath: PUBLIC_PATH,
  model: MODEL,
};

export type CutoutProgress = {
  /** Phase für die UI */
  phase: "downscale" | "model" | "infer";
  /** 0..1, nur bei phase "model" relevant (Ladefortschritt der Modelle) */
  ratio?: number;
};

/** Lädt + cached die Modelle im Hintergrund (z. B. wenn der Nutzer das
 *  erste Foto auswählt), damit der erste Klick auf „Freistellen" nicht
 *  unnötig lange wartet. Fehler werden bewusst verschluckt — beim Klick
 *  wird erneut versucht und dem Nutzer angezeigt, was nicht geklappt hat. */
export async function preloadModels(): Promise<void> {
  try {
    const mod = await import("@imgly/background-removal");
    await mod.preload(CONFIG);
  } catch {
    /* ignorieren: beim echten Aufruf wird erneut versucht */
  }
}

/** Verkleinert ein Bild auf MAX_SIDE px (Canvas), gibt PNG-Blob zurück. */
async function downscale(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas nicht verfügbar");
    ctx.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Bild konnte nicht verarbeitet werden");
    return blob;
  } finally {
    bitmap.close();
  }
}

function baseName(file: File): string {
  const dot = file.name.lastIndexOf(".");
  return (dot > 0 ? file.name.slice(0, dot) : file.name) || "bild";
}

/**
 * Entfernt den Hintergrund eines Fotos — komplett im Browser.
 *
 * @param file        Originalfoto (Kamera oder Galerie)
 * @param onProgress  optionaler Fortschritts-Callback für die UI
 * @returns PNG-File mit Transparenz (Basis-Name + "-freigestellt.png")
 */
export async function removeBackground(
  file: File,
  onProgress?: (p: CutoutProgress) => void,
): Promise<File> {
  onProgress?.({ phase: "downscale" });
  const small = await downscale(file);

  const mod = await import("@imgly/background-removal");

  // Die Library meldet Lade-Fortschritt für mehrere Ressourcen nacheinander
  // (Modell-Chunks, WASM, …); danach folgt die Inferenz ohne Events.
  // Sobald 1,2 s Stille nach dem letzten Lade-Event sind, melde "infer".
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  const report = (p: CutoutProgress) => {
    if (silenceTimer) clearTimeout(silenceTimer);
    onProgress?.(p);
    if (p.phase === "model") {
      silenceTimer = setTimeout(() => onProgress?.({ phase: "infer" }), 1200);
    }
  };

  const config: Config = {
    ...CONFIG,
    progress: (_key, current, total) => {
      if (total > 0) report({ phase: "model", ratio: Math.min(1, current / total) });
    },
  };

  let blob: Blob;
  try {
    // Benannter Export (der Paket-Root re-exportt nur benannte Exporte)
    blob = await mod.removeBackground(small, config);
  } catch (e) {
    console.error("[bgRemoval] Freistellen fehlgeschlagen:", e);
    const msg = String((e as Error)?.message ?? e);
    // cause manuell angehängt (das Error-Option-Object bräuchte ES2022-lib)
    const wrap = (text: string) => {
      const err = new Error(text) as Error & { cause?: unknown };
      err.cause = e;
      return err;
    };
    if (/fetch|404|load|network|failed/i.test(msg)) {
      throw wrap(
        "Die KI-Modelle konnten nicht geladen werden. Bitte kurz prüfen, ob die Seite vollständig " +
          "geladen ist, und es erneut versuchen.",
      );
    }
    throw wrap("Freistellen ist fehlgeschlagen. Bitte erneut versuchen.");
  } finally {
    if (silenceTimer) clearTimeout(silenceTimer);
  }

  if (!blob || blob.size === 0) {
    throw new Error("Freistellen lieferte kein Bild. Bitte erneut versuchen.");
  }
  return new File([blob], `${baseName(file)}-freigestellt.png`, { type: "image/png" });
}