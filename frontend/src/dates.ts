/** Gemeinsame Datums-Helfer fuer Kauf-/Garantie-Anzeigen — die
 *  Item-Seite (Bearbeiten) und die Capture-Seite (+ Neu) nutzen
 *  dieselbe Logik, damit Vorschau und gespeicherte Werte nie divergieren. */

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