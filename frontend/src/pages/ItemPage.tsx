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
      })
      .catch((e) => setError(String(e.message ?? e)));
  };

  useEffect(load, [itemId]);

  const save = async () => {
    setBusy(true);
    try {
      await api.updateItem(itemId, {
        name,
        code: code || null,
        quantity,
        notes: notes || null,
        tags: tagsText.split(",").map((t) => t.trim()).filter(Boolean),
      });
      setEditing(false);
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
        <button onClick={onBack} className="text-vault-700">← Zurück</button>
        <p className="mt-4 text-red-600">{error}</p>
      </div>
    );
  if (!item) return <p className="p-4 text-slate-500">Lade …</p>;

  return (
    <div className="p-4">
      <button onClick={onBack} className="text-vault-700">← Zurück</button>

      <h2 className="mt-2 text-xl font-bold">{item.name}</h2>
      <p className="mt-1 text-sm font-medium text-vault-700">
        📍 {item.path_str || "Kein Ort hinterlegt"}
      </p>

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
          <dl className="mt-4 space-y-1 rounded-xl bg-white p-4 text-sm shadow-sm">
            {item.code && <Row label="Code" value={item.code} />}
            <Row label="Menge" value={String(item.quantity)} />
            {item.notes && <Row label="Notizen" value={item.notes} />}
            {item.tags.length > 0 && <Row label="Tags" value={item.tags.map((t) => `#${t}`).join(" ")} />}
            <Row label="Erfasst" value={new Date(item.created_at).toLocaleString("de-DE")} />
          </dl>
          <div className="mt-4 flex gap-3">
            <button
              onClick={() => setEditing(true)}
              className="flex-1 rounded-xl bg-vault-800 py-3 font-semibold text-white"
            >
              ✏️ Bearbeiten
            </button>
            <button
              onClick={() => setShowQr(true)}
              className="rounded-xl border border-vault-700 px-4 py-3 font-semibold text-vault-700"
              title="QR-Label für dieses Item"
            >
              🏷️
            </button>
            <button
              onClick={remove}
              className="rounded-xl border border-red-300 px-4 py-3 font-semibold text-red-600"
            >
              Löschen
            </button>
          </div>
        </>
      ) : (
        <div className="mt-4 space-y-3 rounded-xl bg-white p-4 shadow-sm">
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
          <div className="flex gap-3">
            <button
              onClick={save}
              disabled={busy || !name.trim()}
              className="flex-1 rounded-xl bg-vault-800 py-3 font-semibold text-white disabled:opacity-50"
            >
              Speichern
            </button>
            <button
              onClick={() => setEditing(false)}
              className="rounded-xl border border-slate-300 px-4 py-3"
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
  "w-full rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus:border-vault-700";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-20 shrink-0 text-slate-500">{label}</dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}
