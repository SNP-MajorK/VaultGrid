import { useEffect, useState } from "react";
import QRCode from "qrcode";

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

export default function QrLabelModal({
  target,
  title,
  subtitle,
  onClose,
}: {
  target: QrTarget;
  title: string;
  subtitle?: string;
  onClose: () => void;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dymo, setDymo] = useState<string | null>(null);

  // Dymo LabelWriter 450: max. 62 mm quer zum Druckkopf, 56 mm bedruckbar
  const DYMO_SIZES: Record<string, { label: string; w: number; h: number }> = {
    "89x41": { label: "DYMO 89×41", w: 89, h: 41 },
    "57x32": { label: "DYMO 57×32", w: 57, h: 32 },
    "89x28": { label: "DYMO 89×28", w: 89, h: 28 },
    "89x36": { label: "DYMO 89×36", w: 89, h: 36 },
  };

  useEffect(() => {
    setDataUrl(null);
    QRCode.toDataURL(entityUrl(target), { width: 512, margin: 2 })
      .then(setDataUrl)
      .catch((e) => setError(String(e)));
  }, [target]);

  // @page-Regel + Layout für das gewählte Etikettenformat injizieren
  useEffect(() => {
    if (!dymo) return;
    const s = DYMO_SIZES[dymo];
    const qr = Math.round(s.h * 0.82);
    const st = document.createElement("style");
    st.id = "dymo-print-style";
    st.textContent = `
@media print {
  @page { size: ${s.w}mm ${s.h}mm; margin: 1.5mm; }
  #print-qr.dymo { gap: 3mm; flex-direction: row; }
  #print-qr.dymo img { width: ${qr}mm; height: ${qr}mm; margin: 0 !important; }
  #print-qr.dymo .qr-url { display: none; }
  #print-qr.dymo .qr-text { text-align: left; flex: 1 1 auto; min-width: 0; }
  #print-qr.dymo .qr-title { font-size: 11pt; line-height: 1.15; }
  #print-qr.dymo .qr-sub { font-size: 7pt; }
}
`;
    document.head.appendChild(st);
    return () => st.remove();
  }, [dymo]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xs rounded-2xl bg-white dark:bg-slate-900 p-5 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div id="print-qr" className={`flex flex-col items-center ${dymo ? "dymo" : ""}`}>
          {dymo ? (
            <div className="qr-text min-w-0">
              <p className="qr-title break-words text-base font-bold">{title}</p>
              {subtitle && <p className="qr-sub mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
            </div>
          ) : (
            <>
              <p className="qr-title break-words text-base font-bold">{title}</p>
              {subtitle && <p className="qr-sub mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
            </>
          )}
          {error ? (
            <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>
          ) : dataUrl ? (
            <img src={dataUrl} alt="QR-Code" className="mt-3 h-52 w-52" />
          ) : (
            <p className="mt-4 text-slate-400 dark:text-slate-500">QR wird erzeugt …</p>
          )}
          <p className="qr-url mt-2 break-all text-[10px] text-slate-400 dark:text-slate-500">{entityUrl(target)}</p>
        </div>
        <div className="mt-4 flex flex-wrap gap-1.5 print:hidden">
          <button
            onClick={() => setDymo(null)}
            className={`rounded-full border px-3 py-1 text-sm ${!dymo ? "border-vault-700 bg-vault-50 font-semibold text-vault-800 dark:border-sky-500 dark:bg-sky-500/10 dark:text-sky-300" : "border-slate-300 text-slate-500 dark:border-slate-600 dark:text-slate-400"}`}
          >
            📄 A4
          </button>
          {Object.entries(DYMO_SIZES).map(([id, s]) => (
            <button
              key={id}
              onClick={() => setDymo(id)}
              className={`rounded-full border px-3 py-1 text-sm ${dymo === id ? "border-vault-700 bg-vault-50 font-semibold text-vault-800 dark:border-sky-500 dark:bg-sky-500/10 dark:text-sky-300" : "border-slate-300 text-slate-500 dark:border-slate-600 dark:text-slate-400"}`}
            >
              🏷️ {s.label}
            </button>
          ))}
        </div>
        <div className="mt-3 flex gap-2 print:hidden">
          <button
            onClick={() => window.print()}
            className="flex-1 rounded-xl bg-vault-800 dark:bg-sky-600 py-2.5 font-semibold text-white"
          >
            🖨️ Drucken
          </button>
          <button onClick={onClose} className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2.5">
            Schließen
          </button>
        </div>
        <p className="mt-3 text-xs text-slate-400 dark:text-slate-500 print:hidden">
          {dymo ? (
            <>
              Im Druckdialog den LabelWriter und das passende Etikettenformat wählen, Skalierung
              100&nbsp;%. Kommt das Label hochkant aus der Rolle, im Dialog auf Querformat
              wechseln (oder umgekehrt).
            </>
          ) : (
            <>
              Label ausschneiden und auf Schrank, Karton oder Fach kleben. Beim Scannen mit der
              Handy-Kamera öffnet sich die App direkt an dieser Stelle.
            </>
          )}
        </p>
      </div>
    </div>
  );
}
