/** Zieltypen, die per QR angesprungen werden können: item/furniture/slot/location */
export type QrKind = "i" | "f" | "s" | "l";
export type QrTarget = { kind: QrKind; id: number };

/** Deep-Link-URL, die im QR steht — z. B. http://pi:9080/#/f3 */
export const entityUrl = (t: QrTarget): string =>
  `${window.location.origin}/#/${t.kind}${t.id}`;

export function parseEntityHash(hash: string): QrTarget | null {
  const m = /^#\/(i|f|s|l)(\d+)$/.exec(hash);
  return m ? { kind: m[1] as QrKind, id: parseInt(m[2], 10) } : null;
}
