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

  useEffect(() => {
    setDataUrl(null);
    QRCode.toDataURL(entityUrl(target), { width: 512, margin: 2 })
      .then(setDataUrl)
      .catch((e) => setError(String(e)));
  }, [target]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xs rounded-2xl bg-white dark:bg-slate-900 p-5 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div id="print-qr" className="flex flex-col items-center">
          <p className="break-words text-base font-bold">{title}</p>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          {error ? (
            <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>
          ) : dataUrl ? (
            <img src={dataUrl} alt="QR-Code" className="mt-3 h-52 w-52" />
          ) : (
            <p className="mt-4 text-slate-400 dark:text-slate-500">QR wird erzeugt …</p>
          )}
          <p className="mt-2 break-all text-[10px] text-slate-400 dark:text-slate-500">{entityUrl(target)}</p>
        </div>
        <div className="mt-4 flex gap-2 print:hidden">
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
          Label ausschneiden und auf Schrank, Karton oder Fach kleben. Beim Scannen mit der
          Handy-Kamera öffnet sich die App direkt an dieser Stelle.
        </p>
      </div>
    </div>
  );
}
