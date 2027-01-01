import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { ItemBrief, PlaceHit, Tag } from "../types";

const KIND_ICON: Record<PlaceHit["kind"], string> = { l: "🏠", f: "🗄️", s: "📦" };

// Letzte Suche über Seitenwechsel hinweg merken: App rendert bedingt —
// wird ein Item aus den Treffern geöffnet, hängt SearchPage am Baum nicht
// mehr und sein State (Query, Tag-Filter, Ergebnisse) ist weg. Ohne diese
// Kopie wäre die Suche nach dem Zurückgehen leer und müsste neu tippen
// werden. Auf der neuen Mount-Runde füllt der Existing-Suche-Effekt die
// Ergebnisse dann automatisch neu.
const lastSearch: { query: string; activeTag: string | null } = {
  query: "",
  activeTag: null,
};

export default function SearchPage({
  openItem,
  openPlaces,
}: {
  openItem: (id: number) => void;
  openPlaces: (kind: PlaceHit["kind"], id: number) => void;
}) {
  const [query, setQuery] = useState(lastSearch.query);
  const [tags, setTags] = useState<Tag[]>([]);
  const [activeTag, setActiveTag] = useState<string | null>(lastSearch.activeTag);
  const [results, setResults] = useState<ItemBrief[] | null>(null);
  const [placeHits, setPlaceHits] = useState<PlaceHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // QR-Scanner: Foto aufnehmen (getUserMedia geht auf HTTP-LAN nicht -> file/capture)
  const decodeQr = async (file: File) => {
    setScanning(true);
    setError(null);
    try {
      // jsQR (~100 KB) nur bei tatsächlichem Scan laden
      const { default: jsQR } = await import("jsqr");
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((res, rej) => {
          const i = new Image();
          i.onload = () => res(i);
          i.onerror = () => rej(new Error("read"));
          i.src = url;
        });
        const scale = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("canvas");
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h);
        const code = jsQR(data.data, w, h, { inversionAttempts: "attemptBoth" });
        if (!code?.data) {
          setError("Kein QR-Code erkannt — bitte frontal und bei gutem Licht erneut fotografieren.");
          return;
        }
        const m = /#\/(i|f|s|l)(\d+)/.exec(code.data);
        if (m) {
          window.location.hash = `#/${m[1]}${m[2]}`;
        } else {
          setActiveTag(null);
          setQuery(code.data);
        }
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      setError("Foto konnte nicht gelesen werden.");
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    api.tags().then(setTags).catch(() => setTags([]));
  }, []);

  // Kopie für den nächsten Mount aktualisieren — läuft nach jeder
  // Query-/Tag-Änderung, damit beim Zurückkommen der Stand erhalten ist.
  useEffect(() => {
    lastSearch.query = query;
    lastSearch.activeTag = activeTag;
  }, [query, activeTag]);

  useEffect(() => {
    if (query.trim() === "" && !activeTag) {
      setResults(null);
      setPlaceHits(null);
      setLoading(false); // sonst haengt der "Suche …"-Spinner, wenn die Suche waehrend des Ladens geleert wird
      return;
    }
    setLoading(true);
    setError(null);
    // Alte, noch laufende Suchanfragen abbrechen — sonst prasselt es
    // beim schnellen Tippen mit Requests und alte Ergebnisse können
    // neue überschreiben.
    const ac = new AbortController();
    const handle = setTimeout(() => {
      // Ein Request statt zweier: Items + Lagerorte kommen gebündelt
      api.searchAll(query.trim(), activeTag ?? undefined, ac.signal)
        .then((all) => {
          setResults(all.items.results);
          setPlaceHits(all.places.results);
        })
        .catch((e) => {
          if (!ac.signal.aborted) setError(String(e.message ?? e));
        })
        .finally(() => {
          if (!ac.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(handle);
      ac.abort();
    };
  }, [query, activeTag]);

  return (
    <div className="p-4">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Suchen: Lego, Schublade 3, Weihnachten …"
            autoFocus
            className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-3.5 text-base shadow-sm outline-none focus:border-vault-700 focus:ring-2 focus:ring-vault-700/20 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
          />
        </div>
        <button
          onClick={() => fileRef.current?.click()}
          disabled={scanning}
          title="QR-Code scannen"
          className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 text-2xl shadow-sm active:bg-slate-50 disabled:opacity-50"
        >
          {scanning ? "…" : "📷"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void decodeQr(f);
            e.target.value = "";
          }}
        />
      </div>

      {tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {tags.map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTag((cur) => (cur === t.name ? null : t.name))}
              className={`rounded-full px-3 py-1 text-sm ${
                activeTag === t.name
                  ? "bg-vault-800 dark:bg-sky-600 text-white"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600"
              }`}
            >
              #{t.name}
            </button>
          ))}
        </div>
      )}

      {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {loading && <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Suche …</p>}

      {results && (
        <>
          {placeHits && placeHits.length > 0 && (
            <>
              <p className="mt-4 text-sm font-medium text-slate-600 dark:text-slate-300">
                📍 Lagerorte mit passenden Objekten
              </p>
              <ul className="mt-2 space-y-2">
                {placeHits.map((h) => (
                  <li key={`${h.kind}${h.id}`}>
                    <button
                      onClick={() => openPlaces(h.kind, h.id)}
                      className="flex w-full items-center gap-3 rounded-xl border border-vault-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-left shadow-sm active:bg-slate-50"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-vault-50 dark:bg-sky-500/10 text-xl">
                        {KIND_ICON[h.kind]}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">
                          {h.name}
                          <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                            {h.item_count} {h.item_count === 1 ? "Objekt" : "Objekte"}
                          </span>
                        </p>
                        {h.path_str !== h.name && (
                          <p className="truncate text-sm text-vault-700 dark:text-sky-300">{h.path_str}</p>
                        )}
                        {h.names.length > 0 && (
                          <p className="truncate text-xs text-slate-400 dark:text-slate-500">
                            {h.names.join(" · ")}
                            {h.item_count > h.names.length ? ` · +${h.item_count - h.names.length}` : ""}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-slate-300 dark:text-slate-600">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            {results.length} Treffer{query ? ` für „${query}“` : ""}
          </p>
          <ul className="mt-2 space-y-2">
            {results.map((it) => (
              <li key={it.id}>
                <button
                  onClick={() => openItem(it.id)}
                  className="flex w-full items-center gap-3 rounded-xl bg-white dark:bg-slate-900 p-3 text-left shadow-sm active:bg-slate-50"
                >
                  {it.thumb_url ? (
                    <img
                      src={it.thumb_url}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-14 w-14 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-slate-200 dark:bg-slate-700 text-xl">
                      📦
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {it.name}
                      {it.code && <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">[{it.code}]</span>}
                      {it.quantity > 1 && (
                        <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">×{it.quantity}</span>
                      )}
                    </p>
                    <p className="truncate text-sm text-vault-700 dark:text-sky-300">
                      {it.path_str || "Kein Ort"}
                    </p>
                    {it.lent_at && (
                      <p className="truncate text-xs font-medium text-amber-600 dark:text-amber-400">
                        {it.lent_to ? `⏳ verliehen an ${it.lent_to}` : "🔧 in Benutzung"}
                        {it.lent_where ? ` · 📍 ${it.lent_where}` : ""}
                      </p>
                    )}
                    {it.tags.length > 0 && (
                      <p className="truncate text-xs text-slate-400 dark:text-slate-500">
                        {it.tags.map((t) => `#${t}`).join(" ")}
                      </p>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {!results && !loading && (
        <div className="mt-10 text-center text-slate-400 dark:text-slate-500">
          <p className="text-4xl">🔎</p>
          <p className="mt-2 text-sm">
            Tipp: Suchen funktioniert auch über Orte —<br />z. B. „Schublade 3“ oder „Kinderzimmer“.
          </p>
        </div>
      )}
    </div>
  );
}
