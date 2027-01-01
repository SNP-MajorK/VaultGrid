import { useMemo, useState } from "react";
import type { Tag } from "./types";

const inputCls =
  "w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2.5 text-base outline-none focus:border-vault-700 focus:ring-2 focus:ring-vault-700/20 dark:focus:border-sky-400 dark:focus:ring-sky-400/20";

type Props = {
  /** Alle vorhandenen Tags — Basis für die Autovervollständigung */
  allTags: Tag[];
  /** Ausgewählte Tags */
  value: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
};

/**
 * Tag-Eingabe mit Autovervollständigung: Beim Tippen werden passende
 * vorhandene Tags im Dropdown angeboten (wie die Suche), damit keine
 * Doppel-Tags durch Schreibvarianten entstehen. Enter übernimmt den
 * markierten Vorschlag oder das getippte Wort; Pfeiltasten navigation,
 * Escape schließt.
 */
export default function TagInput({ allTags, value, onChange, placeholder }: Props) {
  const [input, setInput] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);

  const suggestions = useMemo(() => {
    const q = input.trim().toLowerCase();
    if (!q) return [] as string[];
    const matches = allTags
      .map((t) => t.name)
      .filter((n) => !value.includes(n) && n.toLowerCase().includes(q));
    // Präfix-Treffer zuerst, dann alphabetisch
    matches.sort((a, b) => {
      const ap = a.toLowerCase().startsWith(q) ? 0 : 1;
      const bp = b.toLowerCase().startsWith(q) ? 0 : 1;
      return ap - bp || a.localeCompare(b, "de");
    });
    return matches.slice(0, 8);
  }, [input, allTags, value]);

  const clean = (t: string) => t.trim().toLowerCase().replace(/\s+/g, "-");

  const add = (t: string) => {
    const c = clean(t);
    if (c && !value.includes(c)) onChange([...value, c]);
    setInput("");
    setOpen(false);
    setHighlight(0);
  };

  return (
    <div>
      <div className="relative">
        <div className="flex gap-2">
          <input
            className={inputCls}
            placeholder={placeholder ?? "Tag tippen + Enter"}
            value={input}
            autoComplete="off"
            onChange={(e) => {
              setInput(e.target.value);
              setOpen(true);
              setHighlight(0);
            }}
            onFocus={() => setOpen(true)}
            // Verzögert schließen, damit ein Klick/Tipp auf einen
            // Vorschlag den Dropdown noch nicht beseitigt.
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                if (open && suggestions[highlight] != null) add(suggestions[highlight]);
                else add(input);
              } else if (e.key === "ArrowDown" && suggestions.length > 0) {
                e.preventDefault();
                setHighlight((h) => (h + 1) % suggestions.length);
              } else if (e.key === "ArrowUp" && suggestions.length > 0) {
                e.preventDefault();
                setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length);
              } else if (e.key === "Tab" && open && suggestions[highlight] != null) {
                e.preventDefault();
                add(suggestions[highlight]);
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
          />
          <button
            type="button"
            onClick={() => add(input)}
            className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 text-lg text-slate-600 dark:text-slate-300"
          >
            +
          </button>
        </div>
        {open && suggestions.length > 0 && (
          <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 shadow-lg">
            {suggestions.map((s, i) => (
              <li key={s}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => add(s)}
                  className={`block w-full px-3 py-2.5 text-left text-base ${
                    i === highlight
                      ? "bg-vault-50 dark:bg-sky-500/10 font-medium text-vault-800 dark:text-sky-300"
                      : "text-slate-700 dark:text-slate-200"
                  }`}
                >
                  #{s}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {value.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {value.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => onChange(value.filter((x) => x !== t))}
              className="rounded-full bg-vault-800 dark:bg-sky-600 px-3 py-1 text-sm text-white"
            >
              #{t} ✕
            </button>
          ))}
        </div>
      )}
    </div>
  );
}