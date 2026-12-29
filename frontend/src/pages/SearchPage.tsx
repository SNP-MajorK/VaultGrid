import { useEffect, useState } from "react";
import { api } from "../api";
import type { ItemBrief, Tag } from "../types";

export default function SearchPage({ openItem }: { openItem: (id: number) => void }) {
  const [query, setQuery] = useState("");
  const [tags, setTags] = useState<Tag[]>([]);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [results, setResults] = useState<ItemBrief[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.tags().then(setTags).catch(() => setTags([]));
  }, []);

  useEffect(() => {
    if (query.trim() === "" && !activeTag) {
      setResults(null);
      return;
    }
    setLoading(true);
    setError(null);
    const handle = setTimeout(() => {
      api
        .search(query.trim(), activeTag ?? undefined)
        .then((r) => setResults(r.results))
        .catch((e) => setError(String(e.message ?? e)))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(handle);
  }, [query, activeTag]);

  return (
    <div className="p-4">
      <div className="relative">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Suchen: Lego, Schublade 3, Weihnachten …"
          autoFocus
          className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3.5 text-base shadow-sm outline-none focus:border-vault-700"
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
                  ? "bg-vault-800 text-white"
                  : "bg-white text-slate-700 border border-slate-300"
              }`}
            >
              #{t.name}
            </button>
          ))}
        </div>
      )}

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      {loading && <p className="mt-4 text-sm text-slate-500">Suche …</p>}

      {results && (
        <>
          <p className="mt-4 text-sm text-slate-500">
            {results.length} Treffer{query ? ` für „${query}“` : ""}
          </p>
          <ul className="mt-2 space-y-2">
            {results.map((it) => (
              <li key={it.id}>
                <button
                  onClick={() => openItem(it.id)}
                  className="flex w-full items-center gap-3 rounded-xl bg-white p-3 text-left shadow-sm active:bg-slate-50"
                >
                  {it.thumb_url ? (
                    <img
                      src={it.thumb_url}
                      alt=""
                      className="h-14 w-14 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-xl">
                      📦
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {it.name}
                      {it.code && <span className="ml-2 text-xs text-slate-500">[{it.code}]</span>}
                      {it.quantity > 1 && (
                        <span className="ml-2 text-xs text-slate-500">×{it.quantity}</span>
                      )}
                    </p>
                    <p className="truncate text-sm text-vault-700">
                      {it.path_str || "Kein Ort"}
                    </p>
                    {it.tags.length > 0 && (
                      <p className="truncate text-xs text-slate-400">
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
        <div className="mt-10 text-center text-slate-400">
          <p className="text-4xl">🔎</p>
          <p className="mt-2 text-sm">
            Tipp: Suchen funktioniert auch über Orte —<br />z. B. „Schublade 3“ oder „Kinderzimmer“.
          </p>
        </div>
      )}
    </div>
  );
}
