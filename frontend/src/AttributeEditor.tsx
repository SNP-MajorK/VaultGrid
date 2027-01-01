import { useMemo, useState } from "react";

/** Eine Attribut-Zeile (Schlüssel-Wert-Paar) im Bearbeitungsformular. */
export interface AttrRow {
  key: string;
  value: string;
}

const inputCls =
  "w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-base outline-none focus:border-vault-700 focus:ring-2 focus:ring-vault-700/20 dark:focus:border-sky-400 dark:focus:ring-sky-400/20";

/**
 * Editor fuer freie Schluessel-Wert-Attribute (z. B. Spannung/Stromstroeme
 * bei Netzteilen). Schluessel-Felder bekommen eine Autovervollstaendigung
 * mit Dropdown — wie bei den Tags: Beim Tippen werden bereits genutzte
 * Schluessel angeboten (Praefix-Treffer zuerst), Enter uebernimmt den
 * markierten Vorschlag, Pfeiltasten navigieren, Escape schliesst.
 */
export default function AttributeEditor({
  rows,
  onChange,
  suggestions = [],
  keyPlaceholder = "Schlüssel, z. B. Spannung",
  valuePlaceholder = "Wert, z. B. 12 V",
}: {
  rows: AttrRow[];
  onChange: (rows: AttrRow[]) => void;
  suggestions?: string[];
  keyPlaceholder?: string;
  valuePlaceholder?: string;
}) {
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [highlight, setHighlight] = useState(0);
  const set = (i: number, patch: Partial<AttrRow>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // Halb gefuellte Zeilen (nur Schluessel oder nur Wert) verwirft cleanAttrs
  // beim Speichern — das muss sichtbar sein, sonst wirkt es wie Datenverlust.
  const incomplete = rows.filter(
    (r) => (r.key.trim() && !r.value.trim()) || (!r.key.trim() && r.value.trim()),
  ).length;

  // Vorschlaege fuer die gerade bearbeitete Zeile: wie bei den Tags gefiltert
  // (case-insensitives Teiltreffer-Matching, Praefix zuerst, max. 8).
  // Schluessel, die in eine ANDERE Zeile desselben Items schon stehen,
  // entfallen — Doppelte im selben Item sind sinnlos.
  const matches = useMemo(() => {
    if (openRow == null || openRow >= rows.length) return [] as string[];
    const q = rows[openRow].key.trim().toLowerCase();
    if (!q) return [];
    const usedElsewhere = new Set(
      rows
        .filter((_, j) => j !== openRow)
        .map((r) => r.key.trim().toLowerCase())
        .filter(Boolean),
    );
    const list = suggestions.filter(
      (s) => !usedElsewhere.has(s.toLowerCase()) && s.toLowerCase().includes(q),
    );
    list.sort((a, b) => {
      const ap = a.toLowerCase().startsWith(q) ? 0 : 1;
      const bp = b.toLowerCase().startsWith(q) ? 0 : 1;
      return ap - bp || a.localeCompare(b, "de");
    });
    return list.slice(0, 8);
  }, [openRow, rows, suggestions]);

  const pick = (i: number, s: string) => {
    set(i, { key: s });
    setOpenRow(null);
    setHighlight(0);
  };

  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2">
          {/* Breite am Wrapper, nicht am Input: inputCls enthaelt w-full und
              wuerde ein angehaengtes w-2/5 ueberstimmen (CSS-Reihenfolge),
              wodurch das Wertefeld auf ~0 px zerdrueckt wird. */}
          <div className="relative w-2/5 shrink-0">
            <input
              className={inputCls}
              placeholder={keyPlaceholder}
              value={r.key}
              autoComplete="off"
              onChange={(e) => {
                set(i, { key: e.target.value });
                setOpenRow(i);
                setHighlight(0);
              }}
              onFocus={() => setOpenRow(i)}
              // Verzögert schließen, damit ein Klick auf einen Vorschlag den
              // Dropdown noch nicht beseitigt (wie bei den Tags).
              onBlur={() => setTimeout(() => setOpenRow(null), 150)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && openRow === i && matches[highlight] != null) {
                  e.preventDefault();
                  pick(i, matches[highlight]);
                } else if (e.key === "ArrowDown" && openRow === i && matches.length > 0) {
                  e.preventDefault();
                  setHighlight((h) => (h + 1) % matches.length);
                } else if (e.key === "ArrowUp" && openRow === i && matches.length > 0) {
                  e.preventDefault();
                  setHighlight((h) => (h - 1 + matches.length) % matches.length);
                } else if (e.key === "Escape") {
                  setOpenRow(null);
                }
              }}
            />
            {openRow === i && matches.length > 0 && (
              <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-slate-300 bg-white shadow-lg dark:border-slate-600 dark:bg-slate-900">
                {matches.map((s, k) => (
                  <li key={s}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setHighlight(k)}
                      onClick={() => pick(i, s)}
                      className={`block w-full px-3 py-2 text-left text-base ${
                        k === highlight
                          ? "bg-vault-50 font-medium text-vault-800 dark:bg-sky-500/10 dark:text-sky-300"
                          : "text-slate-700 dark:text-slate-200"
                      }`}
                    >
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <input
              className={inputCls}
              placeholder={valuePlaceholder}
              value={r.value}
              onChange={(e) => set(i, { value: e.target.value })}
            />
          </div>
          <button
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
            className="shrink-0 self-center rounded-lg border border-slate-300 px-2.5 py-2 text-slate-500 dark:border-slate-600 dark:text-slate-400"
            title="Zeile entfernen"
          >
            ✕
          </button>
        </div>
      ))}
      {rows.length === 0 && (
        <p className="text-sm text-slate-400 dark:text-slate-500">
          Noch keine Attribute — z. B. Spannung „12 V“, Stromstärke „2 A“, Stecker, Polarität.
        </p>
      )}
      <button
        onClick={() => onChange([...rows, { key: "", value: "" }])}
        className="w-full rounded-lg border border-dashed border-slate-300 py-2 text-sm text-slate-500 dark:border-slate-600 dark:text-slate-400"
      >
        + Attributzeile
      </button>
      {incomplete > 0 && (
        <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
          ⚠️ {incomplete} {incomplete === 1 ? "Zeile" : "Zeilen"} ohne Schlüssel oder Wert — beim Speichern
          nicht übernommen. Bitte beide Felder ausfüllen oder die Zeile entfernen.
        </p>
      )}
    </div>
  );
}

/** Attribut-Zeilen aufräumen und leere Paare verwerfen. */
export function cleanAttrs(rows: AttrRow[]): { key: string; value: string }[] {
  return rows
    .map((r) => ({ key: r.key.trim(), value: r.value.trim() }))
    .filter((r) => r.key && r.value);
}