/** Gemeinsame Datums-Helfer fuer Kauf-/Garantie-Anzeigen und den
 *  Item-Verlauf — die Item-Seite (Bearbeiten), die Capture-Seite (+ Neu)
 *  und die Timeline nutzen dieselbe Logik, damit Vorschau und
 *  gespeicherte Werte nie divergieren. */

/** ISO-Datum (YYYY-MM-DD) als lokales Datum formatieren — ohne
 *  Zeitzonen-Verschiebung wie bei new Date("YYYY-MM-DD") (das ist UTC). */
export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("de-DE");
}

/** Monate auf ein ISO-Datum addieren; Tag wird ans Monatsende geklemmt
 *  (31.01. + 1 Monat = 28./29.02.) — gleiche Logik wie im Backend. */
export function plusMonths(iso: string, months: number): string | null {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime()) || !months) return null;
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() < day) d.setDate(0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Vergangenen Zeitstempel relativ auf Deutsch anzeigen ("vor 3 Tagen") —
 *  fuer die Item-Verlaufs-Timeline. Zukunft/Uhr-Drift -> "gerade eben". */
export function fmtRelative(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.round((Date.now() - t) / 1000); // Sekunden in der Vergangenheit
  if (s < 0) return "gerade eben";
  if (s < 60) return `vor ${s} Sek.`;
  const m = Math.floor(s / 60);
  if (m < 60) return `vor ${m} Min.`;
  const h = Math.floor(m / 60);
  if (h < 24) return `vor ${h} Std.`;
  const d = Math.floor(h / 24);
  if (d < 7) return d === 1 ? "vor 1 Tag" : `vor ${d} Tagen`;
  if (d < 30) return `vor ${Math.floor(d / 7)} Wo.`;
  if (d < 365) {
    const mo = Math.floor(d / 30);
    return mo === 1 ? "vor 1 Monat" : `vor ${mo} Monaten`;
  }
  const y = Math.floor(d / 365);
  return y === 1 ? "vor 1 Jahr" : `vor ${y} Jahren`;
}