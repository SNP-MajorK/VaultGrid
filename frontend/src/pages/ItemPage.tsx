import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import AttributeEditor, { cleanAttrs, type AttrRow } from "../AttributeEditor";
import { fmtDate, fmtRelative, plusMonths } from "../dates";
import TagInput from "../TagInput";
import type { Furniture, Item, ItemEvent, ItemImage, LocationTree, Slot, Tag } from "../types";

// qrcode-Bibliothek nur laden, wenn der QR-Dialog geöffnet wird
const QrLabelModal = lazy(() => import("../QrLabel"));

export default function ItemPage({
  itemId,
  onBack,
  onChanged,
  onOpen,
  openPlaces,
}: {
  itemId: number;
  onBack: () => void;
  onChanged: () => void;
  /** Nach dem Duplizieren direkt zum ersten neuen Item navigieren. */
  onOpen?: (id: number) => void;
  /** Deep-Link in die Ortsansicht — für klickbare Brotkrümel im Pfad. */
  openPlaces?: (kind: "l" | "f" | "s", id: number) => void;
}) {
  const [item, setItem] = useState<Item | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bigImage, setBigImage] = useState<ItemImage | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [rotating, setRotating] = useState<number | null>(null);
  // Verlauf (Audit-Log): null = laedt noch, [] = leer
  const [events, setEvents] = useState<ItemEvent[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [tagList, setTagList] = useState<string[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [attrs, setAttrs] = useState<AttrRow[]>([]);
  const [attrKeys, setAttrKeys] = useState<string[]>([]);
  const [lent, setLent] = useState(false);
  const [lentTo, setLentTo] = useState("");

  // Duplizieren-Dialog: Kopien anlegen (z. B. Menge in Einzelstuecke aufteilen)
  const [showDup, setShowDup] = useState(false);
  const [dupCount, setDupCount] = useState(1);
  const [dupDeleteSource, setDupDeleteSource] = useState(false);
  const [dupBusy, setDupBusy] = useState(false);
  const [dupError, setDupError] = useState<string | null>(null);
  const [lentWhere, setLentWhere] = useState("");
  // Kauf-/Garantie-Infos (Bearbeitungsmodus)
  const [purchaseDate, setPurchaseDate] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [purchaseLocation, setPurchaseLocation] = useState("");
  const [warrantyMonths, setWarrantyMonths] = useState("");

  // Lagerort-Auswahl (Bearbeitungsmodus)
  const [tree, setTree] = useState<LocationTree[] | null>(null);
  const [selLoc, setSelLoc] = useState<number | null>(null);
  const [selFur, setSelFur] = useState<number | null>(null);
  const [selSlot, setSelSlot] = useState<number | null>(null);
  const [furnList, setFurnList] = useState<Furniture[]>([]);
  const [slotList, setSlotList] = useState<Slot[]>([]);

  const load = () => {
    api
      .getItem(itemId)
      .then((it) => {
        setItem(it);
        setName(it.name);
        setCode(it.code ?? "");
        setQuantity(it.quantity);
        setNotes(it.notes ?? "");
        setTagList(it.tags);
        setAttrs(it.attributes.map((a) => ({ key: a.key, value: a.value })));
        setLent(!!it.lent_at);
        setLentTo(it.lent_to ?? "");
        setLentWhere(it.lent_where ?? "");
        setPurchaseDate(it.purchase_date ?? "");
        setOrderNumber(it.order_number ?? "");
        setPurchaseLocation(it.purchase_location ?? "");
        setWarrantyMonths(it.warranty_months != null ? String(it.warranty_months) : "");
      })
      .catch((e) => setError(String(e.message ?? e)));
    // Verlauf fresh halten — wird nach jedem Speichern mitgeladen
    api
      .itemEvents(itemId)
      .then(setEvents)
      .catch(() => setEvents([]));
  };

  useEffect(load, [itemId]);

  // Vorhandene Tags fuer die Autovervollständigung beim Bearbeiten
  useEffect(() => {
    api.tags().then(setAllTags).catch(() => {});
  }, []);

  const startEdit = () => {
    setSelLoc(item?.location_id ?? null);
    setSelSlot(item?.slot_id ?? null);
    // Direkt am Moebel Liegende (z. B. Karton auf dem Schrank): Moebel vorwaehlen
    setSelFur(item?.furniture_id ?? null);
    if (item?.slot_id != null) {
      api.getSlot(item.slot_id)
        .then(async (s) => {
          setSelFur((cur) => cur ?? s.furniture_id);
          if (item.location_id == null) {
            // Altbestand ohne location_id: Ort über Möbel ableiten
            const f = await api.getFurniture(s.furniture_id);
            setSelLoc((cur) => cur ?? f.location_id);
          }
        })
        .catch(() => {});
    }
    if (tree == null) api.locationTree().then(setTree).catch(() => {});
    api.attributeKeys().then(setAttrKeys).catch(() => {});
    setEditing(true);
  };

  useEffect(() => {
    if (!editing || selLoc == null) return;
    // Solange der Baum laedt, nichts tun — sonst wuerde die Vorwahl
    // (z. B. furniture_id eines Direkt-am-Moebel-Items) gegen null
    // zurueckgesetzt, bevor die Moebelliste ueberhaupt geladen ist.
    if (tree == null) return;
    let cancelled = false;
    const ids = subtreeIds(tree, selLoc);
    Promise.all(ids.map((i) => api.furniture(i)))
      .then((lists) => {
        if (cancelled) return;
        const f = lists.flat();
        setFurnList(f);
        setSelFur((cur) => (cur != null && f.some((x) => x.id === cur) ? cur : null));
      })
      .catch(() => !cancelled && setFurnList([]));
    return () => {
      cancelled = true;
    };
  }, [editing, selLoc, tree]);

  useEffect(() => {
    if (!editing || selFur == null) return;
    let cancelled = false;
    api
      .slots(selFur)
      .then((s) => {
        if (cancelled) return;
        setSlotList(s);
        setSelSlot((cur) => (cur != null && s.some((x) => x.id === cur) ? cur : null));
      })
      .catch(() => !cancelled && setSlotList([]));
    return () => {
      cancelled = true;
    };
  }, [editing, selFur]);

  const save = async () => {
    setBusy(true);
    try {
      const wm = parseInt(warrantyMonths, 10);
      const payload: Record<string, unknown> = {
        name,
        code: code || null,
        quantity,
        notes: notes || null,
        tags: tagList,
        attributes: cleanAttrs(attrs),
        // Immer mitsenden — ein explizites null laescht den Wert (exclude_unset)
        purchase_date: purchaseDate || null,
        order_number: orderNumber.trim() || null,
        purchase_location: purchaseLocation.trim() || null,
        warranty_months: Number.isFinite(wm) && wm > 0 ? wm : null,
      };
      if (selSlot != null) {
        payload.slot_id = selSlot; // Backend zieht den Ort automatisch mit nach
      } else if (selFur != null) {
        // Direkt am Moebel (z. B. Karton auf dem Schrank) — ohne Fach
        payload.slot_id = null;
        payload.furniture_id = selFur;
      } else {
        payload.slot_id = null;
        payload.furniture_id = null;
        payload.location_id = selLoc;
      }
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

  // Duplizieren-Dialog oeffnen: praktischer Default — liegt eine Menge > 1
  // an, wird direkt in genau viele Einzelstuecke "aufgeteilt" vorgeschlagen.
  const openDup = () => {
    if (!item) return;
    setDupCount(Math.min(Math.max(item.quantity, 1), 50));
    setDupDeleteSource(false);
    setDupError(null);
    setShowDup(true);
  };

  const doDuplicate = async () => {
    if (!item || dupBusy) return;
    setDupBusy(true);
    setDupError(null);
    try {
      const copies = await api.duplicateItem(item.id, dupCount, dupDeleteSource);
      setShowDup(false);
      onChanged();
      if (dupDeleteSource) {
        onBack(); // Original ist weg — zurueck zur vorherigen Ansicht
      } else if (onOpen && copies.length > 0) {
        onOpen(copies[0].id); // direkt zum ersten Duplikat
      } else {
        load(); // Original bleibt: neu laden und hier bleiben
      }
    } catch (e: any) {
      setDupError(String(e.message ?? e));
    } finally {
      setDupBusy(false);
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

  // Bild um 90 Grad drehen: Backend schreibt Datei + Thumbnail neu und
  // liefert URLs mit frischem ?v=-Parameter zurueck (Cache-Bust)
  const rotateImage = async (img: ItemImage) => {
    if (rotating !== null) return;
    setRotating(img.id);
    setUploadError(null);
    try {
      const updated = await api.rotateImage(img.id);
      setBigImage((cur) => (cur && cur.id === updated.id ? updated : cur));
      await load();
      onChanged();
    } catch (e: any) {
      setUploadError(String(e.message ?? e));
    } finally {
      setRotating(null);
    }
  };

  // Neue Fotos nachträglich zu einem bestehenden Item hinzufügen
  const addPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    try {
      await api.uploadImages(itemId, Array.from(files));
      load();
      onChanged();
    } catch (e: any) {
      setUploadError(String(e.message ?? e));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
      if (galleryRef.current) galleryRef.current.value = "";
    }
  };

  const locNames = tree ? locNameMap(tree) : {};
  // Live-Vorschau des Garantie-Ablaufs waehrend der Bearbeitung
  const wmPreview = parseInt(warrantyMonths, 10);
  const editExpires =
    purchaseDate && Number.isFinite(wmPreview) && wmPreview > 0
      ? plusMonths(purchaseDate, wmPreview)
      : null;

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
      {/* Pfad als Brotkrümel: jedes Segment verlinkt in die Ortsansicht und
          zeigt, was an dieser Stelle liegt (QR-Deep-Link-Logik, l/f/s). */}
      <p className="mt-1 text-sm font-medium text-vault-700 dark:text-sky-300">
        📍{" "}
        {item.path_targets && item.path_targets.length > 0 && openPlaces ? (
          item.path_targets.map((t, i) => (
            <span key={`${t.kind}${t.id}`}>
              {i > 0 && <span className="text-slate-400 dark:text-slate-500"> &gt; </span>}
              <button
                onClick={() => openPlaces(t.kind, t.id)}
                className="underline decoration-dotted underline-offset-2 hover:text-vault-900 dark:hover:text-sky-100"
                title={`Zeigen, was hier liegt: ${t.name}`}
              >
                {t.name}
              </button>
            </span>
          ))
        ) : (
          item.path_str || "Kein Ort hinterlegt"
        )}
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

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {item.images.map((img) => (
          <div key={img.id} className="relative shrink-0">
            <img
              src={img.thumb_url}
              alt=""
              loading="lazy"
              decoding="async"
              className="h-28 w-28 rounded-lg object-cover"
              onClick={() => setBigImage(img)}
            />
            <button
              onClick={() => rotateImage(img)}
              disabled={rotating === img.id}
              className="absolute left-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white disabled:opacity-50"
              title="Bild um 90 Grad drehen"
            >
              {rotating === img.id ? "…" : "↻"}
            </button>
            <button
              onClick={() => deleteImage(img)}
              className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white"
              title="Bild löschen"
            >
              ✕
            </button>
          </div>
        ))}
        <div className="flex h-28 w-28 shrink-0 flex-col gap-1">
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-lg border-2 border-dashed border-slate-300 text-xs text-slate-500 dark:border-slate-600 dark:text-slate-400 disabled:opacity-50"
            title="Foto mit der Kamera aufnehmen"
          >
            {uploading ? (
              <>
                <span className="text-xl">⏳</span>
                <span>Lade hoch …</span>
              </>
            ) : (
              <>
                <span className="text-xl">📷</span>
                <span>Kamera</span>
              </>
            )}
          </button>
          {/* Galerie statt reiner Kamera: ohne capture-Attribut, sonst
              oeffnet sich auf dem Handy immer nur die Kamera */}
          <button
            onClick={() => galleryRef.current?.click()}
            disabled={uploading}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-lg border-2 border-dashed border-slate-300 text-xs text-slate-500 dark:border-slate-600 dark:text-slate-400 disabled:opacity-50"
            title="Foto aus der Galerie auswählen"
          >
            <span className="text-xl">🖼️</span>
            <span>Galerie</span>
          </button>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        className="hidden"
        onChange={(e) => addPhotos(e.target.files)}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => addPhotos(e.target.files)}
      />
      {uploadError && (
        <p className="mt-1 text-sm text-red-600 dark:text-red-400">{uploadError}</p>
      )}

      {bigImage && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setBigImage(null)}
        >
          <img src={bigImage.url} alt="" className="max-h-full max-w-full rounded-lg" />
          <button
            onClick={(e) => {
              e.stopPropagation();
              rotateImage(bigImage);
            }}
            disabled={rotating === bigImage.id}
            className="absolute bottom-6 rounded-full bg-white/20 px-5 py-2.5 font-semibold text-white disabled:opacity-50"
            title="Bild um 90 Grad drehen"
          >
            {rotating === bigImage.id ? "Dreht …" : "↻ 90° drehen"}
          </button>
        </div>
      )}

      {!editing ? (
        <>
          <dl className="mt-4 space-y-1 rounded-xl bg-white dark:bg-slate-900 p-4 text-sm shadow-sm">
            {item.code && <Row label="Code" value={item.code} />}
            <Row label="Menge" value={String(item.quantity)} />
            {item.notes && <Row label="Notizen" value={item.notes} />}
            {item.tags.length > 0 && <Row label="Tags" value={item.tags.map((t) => `#${t}`).join(" ")} />}
            {item.attributes.map((a) => (
              <Row key={a.id} label={a.key} value={a.value} />
            ))}
            {item.purchase_date && <Row label="Gekauft" value={fmtDate(item.purchase_date)} />}
            {item.order_number && <Row label="Bestell-Nr." value={item.order_number} />}
            {item.purchase_location && <Row label="Kaufort" value={item.purchase_location} />}
            <Row label="Erfasst" value={new Date(item.created_at).toLocaleString("de-DE")} />
          </dl>
          {item.warranty_expires && <WarrantyBox expires={item.warranty_expires} />}
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              onClick={startEdit}
              className="flex-1 rounded-xl bg-vault-800 dark:bg-sky-600 py-3 font-semibold text-white"
            >
              ✏️ Bearbeiten
            </button>
            <button
              onClick={openDup}
              className="rounded-xl border border-vault-700 dark:border-sky-500 px-4 py-3 font-semibold text-vault-700 dark:text-sky-300"
              title="Kopien dieses Items anlegen — z. B. um eine Menge in Einzelstücke aufzuteilen"
            >
              Duplizieren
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

          {/* Verlauf (Audit-Log) — standardmaessig zugeklappt */}
          <div className="mt-4 rounded-xl bg-white dark:bg-slate-900 shadow-sm">
            <button
              onClick={() => setShowHistory((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              <span>
                🕘 Verlauf
                {events && events.length > 0 ? ` (${events.length})` : ""}
              </span>
              <span className="text-slate-400">{showHistory ? "▴" : "▾"}</span>
            </button>
            {showHistory && (
              <div className="border-t border-slate-100 dark:border-slate-800 px-4 py-3">
                {!events ? (
                  <p className="text-sm text-slate-400">Lädt…</p>
                ) : events.length === 0 ? (
                  <p className="text-sm text-slate-400">Noch keine Einträge.</p>
                ) : (
                  <ol className="space-y-3">
                    {events.map((ev) => (
                      <li key={ev.id} className="flex gap-3 text-sm">
                        <span aria-hidden className="shrink-0">
                          {EVENT_ICON[ev.event_type] ?? "•"}
                        </span>
                        <span className="flex-1">
                          <span className="text-slate-700 dark:text-slate-200">
                            {eventText(ev)}
                          </span>
                          <span
                            className="block text-xs text-slate-400"
                            title={new Date(ev.created_at).toLocaleString("de-DE")}
                          >
                            {fmtRelative(ev.created_at)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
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

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
            <p className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
              📍 Lagerort {item.path_str && <span className="font-normal text-slate-500 dark:text-slate-400">· aktuell: {item.path_str}</span>}
            </p>
            <div className="space-y-3">
              <Field label="Ort / Raum">
                <select
                  className={inputCls}
                  value={selLoc ?? ""}
                  onChange={(e) => {
                    setSelLoc(e.target.value ? Number(e.target.value) : null);
                    setSelFur(null);
                    setSelSlot(null);
                  }}
                >
                  <option value="">— Ort wählen —</option>
                  {tree && flatLocs(tree).map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </select>
              </Field>
              {selLoc != null && (
                <Field label="Möbel (optional)">
                  <select
                    className={inputCls}
                    value={selFur ?? ""}
                    onChange={(e) => {
                      setSelFur(e.target.value ? Number(e.target.value) : null);
                      setSelSlot(null);
                    }}
                  >
                    <option value="">— direkt am Ort —</option>
                    {furnList.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                        {f.location_id !== selLoc ? ` (${locNames[Number(f.location_id)] ?? "?"})` : ""}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {selFur != null && (
                <Field label="Fach / Schublade (optional)">
                  <select
                    className={inputCls}
                    value={selSlot ?? ""}
                    onChange={(e) => setSelSlot(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">— ohne Fach: direkt am Möbel —</option>
                    {flatSlots(slotList).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </Field>
              )}
            </div>
          </div>
          <Field label="Notizen">
            <textarea className={inputCls} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <Field label="Tags">
            <TagInput allTags={allTags} value={tagList} onChange={setTagList} />
          </Field>

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
            <p className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
              🔧 Attribute{" "}
              <span className="font-normal text-slate-500 dark:text-slate-400">
                · z. B. Spannung, Stromstärke, Stecker
              </span>
            </p>
            <AttributeEditor rows={attrs} onChange={setAttrs} suggestions={attrKeys} />
          </div>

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

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
            <p className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
              🧾 Kauf &amp; Garantie{" "}
              <span className="font-normal text-slate-500 dark:text-slate-400">
                · optional — z. B. für den Garantieablauf
              </span>
            </p>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Kaufdatum">
                  <input
                    type="date"
                    className={inputCls}
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                  />
                </Field>
                <Field label="Garantie (Monate)">
                  <input
                    type="number"
                    min={1}
                    max={600}
                    placeholder="z. B. 24"
                    className={inputCls}
                    value={warrantyMonths}
                    onChange={(e) => setWarrantyMonths(e.target.value)}
                  />
                </Field>
              </div>
              {editExpires && (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  ⏳ Garantie läuft ab: <strong>{fmtDate(editExpires)}</strong>
                </p>
              )}
              <Field label="Bestellnummer (optional)">
                <input
                  className={inputCls}
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                  placeholder="z. B. Bestellbestätigung / Rechnungs-Nr."
                />
              </Field>
              <Field label="Kaufort (optional)">
                <input
                  className={inputCls}
                  value={purchaseLocation}
                  onChange={(e) => setPurchaseLocation(e.target.value)}
                  placeholder="z. B. MediaMarkt, Amazon"
                />
              </Field>
            </div>
          </div>

          <div className="flex gap-3">
            <button
              onClick={save}
              disabled={busy || !name.trim() || (selSlot == null && selLoc == null)}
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
        <Suspense fallback={null}>
          <QrLabelModal
            target={{ kind: "i", id: item.id }}
            title={item.name}
            subtitle={item.path_str || undefined}
            onClose={() => setShowQr(false)}
          />
        </Suspense>
      )}

      {showDup && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
          onClick={() => {
            if (!dupBusy) setShowDup(false);
          }}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-bold">Item duplizieren</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Jede Kopie wird ein eigenes Item mit Menge 1 am gleichen Ort —
              mit Fotos, Tags und Attributen. Verliehen-Markierungen gelten
              nur für das Original; Kopien gelten als im Haus.
            </p>
            {item.quantity > 1 && (
              <p className="mt-3 rounded-xl bg-sky-50 dark:bg-sky-400/10 p-3 text-sm text-sky-900 dark:text-sky-100">
                💡 Dieses Item hat die Menge {item.quantity}. Mit {item.quantity} Kopien
                und „Original löschen“ teilst du es in Einzelstücke auf.
              </p>
            )}
            <div className="mt-4">
              <Field label="Anzahl Kopien (1–50)">
                <input
                  type="number"
                  min={1}
                  max={50}
                  className={inputCls}
                  value={dupCount}
                  onChange={(e) => {
                    const n = parseInt(e.target.value || "1", 10);
                    setDupCount(Number.isNaN(n) ? 1 : Math.max(1, Math.min(50, n)));
                  }}
                />
              </Field>
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={dupDeleteSource}
                onChange={(e) => setDupDeleteSource(e.target.checked)}
                className="h-5 w-5 accent-red-600"
              />
              Original danach löschen (Menge aufteilen)
            </label>
            {dupError && (
              <p className="mt-3 rounded-xl bg-red-50 dark:bg-red-400/10 p-3 text-sm text-red-700 dark:text-red-300">
                ⚠️ {dupError}
              </p>
            )}
            <div className="mt-4 flex gap-3">
              <button
                onClick={() => setShowDup(false)}
                disabled={dupBusy}
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 py-3 disabled:opacity-50"
              >
                Abbrechen
              </button>
              <button
                onClick={doDuplicate}
                disabled={dupBusy}
                className="flex-1 rounded-xl bg-vault-800 dark:bg-sky-600 py-3 font-semibold text-white disabled:opacity-50"
              >
                {dupBusy
                  ? "Dupliziere …"
                  : dupDeleteSource
                    ? "Aufteilen & Original löschen"
                    : dupCount === 1
                      ? "Duplizieren"
                      : `${dupCount} Kopien anlegen`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-base outline-none focus:border-vault-700 focus:ring-2 focus:ring-vault-700/20 dark:focus:border-sky-400 dark:focus:ring-sky-400/20";

function subtreeIds(nodes: LocationTree[], rootId: number): number[] {
  const find = (ns: LocationTree[]): LocationTree | null => {
    for (const n of ns) {
      if (n.id === rootId) return n;
      const r = find(n.children ?? []);
      if (r) return r;
    }
    return null;
  };
  const ids: number[] = [];
  const collect = (n: LocationTree) => {
    ids.push(n.id);
    (n.children ?? []).forEach(collect);
  };
  const node = find(nodes);
  if (node) collect(node);
  return ids;
}

function locNameMap(nodes: LocationTree[], acc: Record<number, string> = {}): Record<number, string> {
  for (const n of nodes) {
    acc[n.id] = n.name;
    locNameMap(n.children ?? [], acc);
  }
  return acc;
}

function flatLocs(nodes: LocationTree[], depth = 0): { id: number; label: string }[] {
  return nodes.flatMap((n) => [
    { id: n.id, label: `${"— ".repeat(depth)}${n.name}` },
    ...flatLocs(n.children ?? [], depth + 1),
  ]);
}

function flatSlots(slots: Slot[]): { id: number; label: string }[] {
  // Baumreihenfolge statt Rasterreihenfolge: Die API liefert Fächer nach
  // Zeilen-/Spaltenposition (row_index/col_index), was im Dropdown
  // zufällig wirkt. jetzt: Wurzeln alphabetisch, Unterfächer eingerückt
  // direkt unter ihrem Elternfach (ebenfalls alphabetisch, numerisch:
  // "Kiste 2" vor "Kiste 10").
  const byId = new Map(slots.map((s) => [s.id, s]));
  const childrenOf = new Map<number, Slot[]>();
  const roots: Slot[] = [];
  for (const s of slots) {
    const pid = s.parent_slot_id;
    if (pid != null && byId.has(pid)) {
      const list = childrenOf.get(pid);
      if (list) list.push(s);
      else childrenOf.set(pid, [s]);
    } else {
      roots.push(s);
    }
  }
  const alpha = (a: Slot, b: Slot) => a.name.localeCompare(b.name, "de", { numeric: true });
  const out: { id: number; label: string }[] = [];
  const visited = new Set<number>();
  const walk = (list: Slot[], depth: number) => {
    for (const s of [...list].sort(alpha)) {
      if (visited.has(s.id)) continue; // Zyklus-Schutz
      visited.add(s.id);
      out.push({ id: s.id, label: `${"— ".repeat(depth)}${s.name}` });
      const kids = childrenOf.get(s.id);
      if (kids) walk(kids, depth + 1);
    }
  };
  walk(roots, 0);
  // Auffangnetz: defekte Elternketten (Waisen/Zyklen) dürfen nicht
  // verschwinden — ans Ende, alphabetisch, als Unterfach eingerückt.
  if (out.length < slots.length) {
    const seen = new Set(out.map((o) => o.id));
    for (const s of [...slots].sort(alpha)) {
      if (!seen.has(s.id)) out.push({ id: s.id, label: `— ${s.name}` });
    }
  }
  return out;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-20 shrink-0 text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
}

/** Garantie-Statusbox: rot = abgelaufen, gelb = läuft in <= 60 Tagen ab,
 *  gruen = laeuft noch. */
function WarrantyBox({ expires }: { expires: string }) {
  const [y, m, d] = expires.split("-").map(Number);
  const end = new Date(y, m - 1, d).getTime();
  const days = Math.ceil((end - Date.now()) / 86400000);
  const box =
    days < 0
      ? "border-red-300 dark:border-red-500/50 bg-red-50 dark:bg-red-400/10 text-red-900 dark:text-red-100"
      : days <= 60
        ? "border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-400/10 text-amber-900 dark:text-amber-100"
        : "border-emerald-300 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-400/10 text-emerald-900 dark:text-emerald-100";
  const txt =
    days < 0
      ? `❌ Garantie abgelaufen am ${fmtDate(expires)}`
      : days === 0
        ? `⚠️ Garantie läuft heute ab (${fmtDate(expires)})`
        : days <= 60
          ? `⚠️ Garantie läuft am ${fmtDate(expires)} ab — noch ${days} Tage`
          : `✅ Garantie bis ${fmtDate(expires)} (noch ${Math.round(days / 30)} Monate)`;
  return <div className={`mt-4 rounded-xl border p-4 text-sm font-semibold ${box}`}>{txt}</div>;
}

const EVENT_ICON: Record<string, string> = {
  created: "🆕",
  updated: "✏️",
  moved: "📦",
  lent: "⏳",
  returned: "🏠",
  duplicated: "📋",
};

const FIELD_LABEL: Record<string, string> = {
  name: "Name",
  code: "Code",
  quantity: "Menge",
  notes: "Notizen",
  tags: "Tags",
  attributes: "Attribute",
  purchase_date: "Kaufdatum",
  order_number: "Bestell-Nr.",
  purchase_location: "Kaufort",
  warranty_months: "Garantiedauer",
  lent_to: "Verliehen an",
  lent_where: "Wo",
};

/** Verlaufseintrag als deutschen Satz — Payload-Felder kommen aus dem Backend. */
function eventText(ev: ItemEvent): string {
  const p = (ev.payload ?? {}) as Record<string, unknown>;
  switch (ev.event_type) {
    case "created":
      return typeof p.path === "string" && p.path ? `Erfasst · ${p.path}` : "Erfasst";
    case "updated": {
      const fields = Array.isArray(p.fields) ? (p.fields as string[]) : [];
      if (!fields.length) return "Bearbeitet";
      return `Bearbeitet: ${fields.map((f) => FIELD_LABEL[f] ?? f).join(", ")}`;
    }
    case "moved": {
      const from = typeof p.from === "string" && p.from ? p.from : "—";
      const to = typeof p.to === "string" && p.to ? p.to : "—";
      return `Versetzt: von „${from}“ nach „${to}“`;
    }
    case "lent": {
      const to = typeof p.to === "string" && p.to ? `an ${p.to}` : "in Benutzung";
      const where = typeof p.where === "string" && p.where ? ` · ${p.where}` : "";
      return `Verliehen ${to}${where}`;
    }
    case "returned":
      return "Zurück im Haus";
    case "duplicated":
      return typeof p.from_name === "string" && p.from_name
        ? `Dupliziert von „${p.from_name}“`
        : "Dupliziert";
    default:
      return ev.event_type;
  }
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">{label}</span>
      {children}
    </label>
  );
}
