import { useId } from "react";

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
 * (datalist) aus den bisher im Haushalt genutzten Schluesseln.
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
  const listId = useId();
  const set = (i: number, patch: Partial<AttrRow>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // Halb gefuellte Zeilen (nur Schluessel oder nur Wert) verwirft cleanAttrs
  // beim Speichern — das muss sichtbar sein, sonst wirkt es wie Datenverlust.
  const incomplete = rows.filter(
    (r) => (r.key.trim() && !r.value.trim()) || (!r.key.trim() && r.value.trim()),
  ).length;

  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2">
          {/* Breite am Wrapper, nicht am Input: inputCls enthaelt w-full und
              wuerde ein angehaengtes w-2/5 ueberstimmen (CSS-Reihenfolge),
              wodurch das Wertefeld auf ~0 px zerdrueckt wird. */}
          <div className="w-2/5 shrink-0">
            <input
              className={inputCls}
              list={listId}
              placeholder={keyPlaceholder}
              value={r.key}
              onChange={(e) => set(i, { key: e.target.value })}
            />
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
      <datalist id={listId}>
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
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