import { useEffect, useState, type ReactNode } from "react";
import { api } from "../api";
import type { Item, ItemImage } from "../types";
import QrLabelModal from "../QrLabel";

export default function ItemPage({
  itemId,
  onBack,
  onChanged,
}: {
  itemId: number;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [item, setItem] = useState<Item | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bigImage, setBigImage] = useState<ItemImage | null>(null);
  const [showQr, setShowQr] = useState(false);

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [lent, setLent] = useState(false);
  const [lentTo, setLentTo] = useState("");
  const [lentWhere, setLentWhere] = useState("");

  const load = () => {
    api
      .getItem(itemId)
      .then((it) => {
        setItem(it);
        setName(it.name);
        setCode(it.code ?? "");
        setQuantity(it.quantity);
        setNotes(it.notes ?? "");
        setTagsText(it.tags.join(", "));
        setLent(!!it.lent_at);
        setLentTo(it.lent_to ?? "");
        setLentWhere(it.lent_where ?? "");
      })
      .catch((e) => setError(String(e.message ?? e)));
  };

  useEffect(load, [itemId]);

  const save = async () => {
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        name,
        code: code || null,
        quantity,
        notes: notes || null,
        tags: tagsText.split(",").map((t) => t.trim()).filter(Boolean),
      };
      if (lent) {
        payload.lent_to = lentTo.trim() || null;
        payload.lent_where = lentWhere.trim() || null;
      } else if (item?.lent_at) {
        payload.clear_lent = true;
      }
      await api.updateItem(itemId, payload);
      setEditing(false);
      load();
      onChanged();
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const markBack = async () => {
    setBusy(true);
    try {
      await api.updateItem(itemId, { clear_lent: true });
      load();
      onChanged();
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm("Dieses Item wirklich löschen?")) return;
    await api.deleteItem(itemId);
    onChanged();
    onBack();
  };

  const deleteImage = async (img: ItemImage) => {
    await api.deleteImage(img.id);
    load();
    onChanged();
  };

  if (error)
    return (
      <div className="p-4">
        <button onClick={onBack} className="text-vault-700 dark:text-sky-300">← Zurück</button>
        <p className="mt-4 text-red-600 dark:text-red-400">{error}</p>
      </div>
    );
  if (!item) return <p className="p-4 text-slate-500 dark:text-slate-400">Lade …</p>;

  return (
    <div className="p-4">
      <button onClick={onBack} className="text-vault-700 dark:text-sky-300">← Zurück</button>

      <h2 className="mt-2 text-xl font-bold">{item.name}</h2>
      <p className="mt-1 text-sm font-medium text-vault-700 dark:text-sky-300">
        📍 {item.path_str || "Kein Ort hinterlegt"}
      </p>

      {item.lent_at && !editing && (
        <div className="mt-3 rounded-xl border border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-400/10 p-4">
          <p className="font-semibold text-amber-900 dark:text-amber-100">
            {item.lent_to ? `⏳ Verliehen an ${item.lent_to}` : "🔧 In Benutzung"}
          </p>
          {item.lent_where && <p className="mt-0.5 text-sm text-amber-800 dark:text-amber-200">📍 {item.lent_where}</p>}
          <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
            seit {new Date(item.lent_at).toLocaleDateString("de-DE")}
          </p>
          <button
            onClick={markBack}
            disabled={busy}
            className="mt-3 w-full rounded-xl bg-amber-600 dark:bg-amber-500 py-2.5 font-semibold text-white disabled:opacity-50"
          >
            ↩️ Zurück — wieder im Haus
          </button>
        </div>
      )}

      {item.images.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {item.images.map((img) => (
            <div key={img.id} className="relative shrink-0">
              <img
                src={img.thumb_url}
                alt=""
                className="h-28 w-28 rounded-lg object-cover"
                onClick={() => setBigImage(img)}
              />
              <button
                onClick={() => deleteImage(img)}
                className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white"
                title="Bild löschen"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {bigImage && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setBigImage(null)}
        >
          <img src={bigImage.url} alt="" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}

      {!editing ? (
        <>
          <dl className="mt-4 space-y-1 rounded-xl bg-white dark:bg-slate-900 p-4 text-sm shadow-sm">
            {item.code && <Row label="Code" value={item.code} />}
            <Row label="Menge" value={String(item.quantity)} />
            {item.notes && <Row label="Notizen" value={item.notes} />}
            {item.tags.length > 0 && <Row label="Tags" value={item.tags.map((t) => `#${t}`).join(" ")} />}
            <Row label="Erfasst" value={new Date(item.created_at).toLocaleString("de-DE")} />
          </dl>
          <div className="mt-4 flex gap-3">
            <button
              onClick={() => setEditing(true)}
              className="flex-1 rounded-xl bg-vault-800 dark:bg-sky-600 py-3 font-semibold text-white"
            >
              ✏️ Bearbeiten
            </button>
            <button
              onClick={() => setShowQr(true)}
              className="rounded-xl border border-vault-700 dark:border-sky-500 px-4 py-3 font-semibold text-vault-700 dark:text-sky-300"
              title="QR-Label für dieses Item"
            >
              🏷️
            </button>
            <button
              onClick={remove}
              className="rounded-xl border border-red-300 dark:border-red-500/50 px-4 py-3 font-semibold text-red-600 dark:text-red-400"
            >
              Löschen
            </button>
          </div>
        </>
      ) : (
        <div className="mt-4 space-y-3 rounded-xl bg-white dark:bg-slate-900 p-4 shadow-sm">
          <Field label="Name">
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Code / Nummer">
            <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Field label="Menge">
            <input
              type="number"
              min={0}
              className={inputCls}
              value={quantity}
              onChange={(e) => setQuantity(parseInt(e.target.value || "0", 10))}
            />
          </Field>
          <Field label="Notizen">
            <textarea className={inputCls} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <Field label="Tags (Komma-getrennt)">
            <input className={inputCls} value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
          </Field>

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={lent}
                onChange={(e) => setLent(e.target.checked)}
                className="h-5 w-5 accent-amber-600"
              />
              ⏳ Verliehen / gerade in Benutzung
            </label>
            {lent && (
              <div className="mt-3 space-y-3">
                <Field label="An wen? (leer = nur in Benutzung)">
                  <input
                    className={inputCls}
                    value={lentTo}
                    onChange={(e) => setLentTo(e.target.value)}
                    placeholder="z. B. Max, Nachbar Tom"
                  />
                </Field>
                <Field label="Wo? (optional)">
                  <input
                    className={inputCls}
                    value={lentWhere}
                    onChange={(e) => setLentWhere(e.target.value)}
                    placeholder="z. B. bei Opa, auf der Baustelle"
                  />
                </Field>
              </div>
            )}
          </div>

          <div className="flex gap-3">
            <button
              onClick={save}
              disabled={busy || !name.trim()}
              className="flex-1 rounded-xl bg-vault-800 dark:bg-sky-600 py-3 font-semibold text-white disabled:opacity-50"
            >
              Speichern
            </button>
            <button
              onClick={() => setEditing(false)}
              className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-3"
            >
              Abbrechen
            </button>
          </div>
        </div>
      )}

      {showQr && (
        <QrLabelModal
          target={{ kind: "i", id: item.id }}
          title={item.name}
          subtitle={item.path_str || undefined}
          onClose={() => setShowQr(false)}
        />
      )}
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-base outline-none focus:border-vault-700 focus:ring-2 focus:ring-vault-700/20 dark:focus:border-sky-400 dark:focus:ring-sky-400/20";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-20 shrink-0 text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">{label}</span>
      {children}
    </label>
  );
}
