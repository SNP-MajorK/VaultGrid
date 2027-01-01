import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api } from "../api";
import AttributeEditor, { cleanAttrs, type AttrRow } from "../AttributeEditor";
import { fmtDate, plusMonths } from "../dates";
import { preloadModels, removeBackground } from "../bgRemoval";
import TagInput from "../TagInput";
import { SLOT_TYPE_LABEL } from "../types";
import type { Furniture, Item, LocationTree, Slot, SlotType, Tag } from "../types";

export interface CapturePreset {
  location_id?: number;
  slot_id?: number;
  furniture_id?: number;
}

interface PlaceChoice {
  kind: "location" | "slot" | "furniture";
  id: number;
  label: string;
}

/** Zustand der Hintergrund-Freistellung pro Foto (parallel zu `files`) */
type CutoutState =
  | { status: "loading"; label: string }
  | { status: "done"; file: File; url: string }
  | { status: "error"; message: string };

const LS_KEY = "vg_last_place";

const inputCls =
  "w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2.5 text-base outline-none focus:border-vault-700 focus:ring-2 focus:ring-vault-700/20 dark:focus:border-sky-400 dark:focus:ring-sky-400/20";

export default function CapturePage({
  preset,
  onDone,
}: {
  preset: CapturePreset | null;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [tagList, setTagList] = useState<string[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [attrs, setAttrs] = useState<AttrRow[]>([]);
  const [attrKeys, setAttrKeys] = useState<string[]>([]);
  const [showAttrs, setShowAttrs] = useState(false);
  // Kauf-/Garantie-Infos (optional, direkt bei der Erfassung)
  const [showPurchase, setShowPurchase] = useState(false);
  const [purchaseDate, setPurchaseDate] = useState("");
  const [warrantyMonths, setWarrantyMonths] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [purchaseLocation, setPurchaseLocation] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [cutouts, setCutouts] = useState<(CutoutState | null)[]>([]);
  const [preferCutout, setPreferCutout] = useState<boolean[]>([]);
  const [place, setPlace] = useState<PlaceChoice | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Item | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);

  const [tree, refreshTree] = useTree();

  // Ort bestimmen: Preset > zuletzt benutzt
  useEffect(() => {
    if (preset?.slot_id != null) {
      api.slotPath(preset.slot_id).then((p) =>
        setPlace({ kind: "slot", id: preset.slot_id!, label: p.join(" > ") })
      );
      return;
    }
    if (preset?.furniture_id != null && tree) {
      // Direkt ans Moebel (z. B. Karton auf dem Schrank) — ohne Fach.
      api.getFurniture(preset.furniture_id).then((f) => {
        const lp = locationPath(tree, f.location_id);
        setPlace({ kind: "furniture", id: f.id, label: lp ? `${lp} > ${f.name}` : f.name });
      }).catch(() => {});
      return;
    }
    if (preset?.location_id != null && tree) {
      const label = locationPath(tree, preset.location_id);
      if (label) {
        setPlace({ kind: "location", id: preset.location_id, label });
        return;
      }
    }
    if (!preset) {
      try {
        const saved = localStorage.getItem(LS_KEY);
        if (saved) setPlace(JSON.parse(saved) as PlaceChoice);
      } catch {
        /* egal */
      }
    }
  }, [preset, tree]);

  useEffect(() => {
    api.tags().then(setAllTags).catch(() => {});
    api.attributeKeys().then(setAttrKeys).catch(() => {});
  }, []);

  const previewUrls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previewUrls.forEach((u) => URL.revokeObjectURL(u)), [previewUrls]);

  const addTag = (t: string) => {
    const clean = t.trim().toLowerCase().replace(/\s+/g, "-");
    if (clean && !tagList.includes(clean)) setTagList((l) => [...l, clean]);
  };

  const resetForm = (keepPlace: PlaceChoice | null) => {
    cutouts.forEach((c) => {
      if (c?.status === "done") URL.revokeObjectURL(c.url);
    });
    setName("");
    setCode("");
    setQuantity(1);
    setNotes("");
    setTagList([]);
    setAttrs([]);
    setShowAttrs(false);
    setPurchaseDate("");
    setWarrantyMonths("");
    setOrderNumber("");
    setPurchaseLocation("");
    setShowPurchase(false);
    setFiles([]);
    setCutouts([]);
    setPreferCutout([]);
    setCreated(null);
    setError(null);
    setPlace(keepPlace);
    if (fileInput.current) fileInput.current.value = "";
    if (galleryInput.current) galleryInput.current.value = "";
  };

  /** Foto-Auswahl (Kamera oder Galerie) übernehmen; KI-Modelle im
   *  Hintergrund cachen, damit der erste „Freistellen"-Klick schnell ist. */
  const handleFiles = (list: FileList | null) => {
    const next = Array.from(list ?? []);
    setFiles(next);
    setCutouts(next.map(() => null));
    setPreferCutout(next.map(() => false));
    if (next.length > 0) void preloadModels();
  };

  /** Hintergrund eines Fotos im Browser freistellen (On-Device-KI). */
  const runCutout = async (i: number) => {
    const file = files[i];
    if (!file) return;
    const setLoading = (label: string) =>
      setCutouts((prev) => {
        const n = [...prev];
        n[i] = { status: "loading", label };
        return n;
      });
    setLoading("Bild wird vorbereitet …");
    try {
      const f = await removeBackground(file, (p) => {
        if (p.phase === "model" && p.ratio !== undefined) {
          setLoading(`KI-Modell laden … ${Math.round(p.ratio * 100)} %`);
        } else if (p.phase === "infer") {
          setLoading("Hintergrund wird entfernt …");
        }
      });
      setCutouts((prev) => {
        const old = prev[i];
        if (old?.status === "done") URL.revokeObjectURL(old.url);
        const n = [...prev];
        n[i] = { status: "done", file: f, url: URL.createObjectURL(f) };
        return n;
      });
      setPreferCutout((prev) => {
        const n = [...prev];
        n[i] = true;
        return n;
      });
    } catch (e) {
      setCutouts((prev) => {
        const n = [...prev];
        n[i] = { status: "error", message: String((e as Error)?.message ?? e) };
        return n;
      });
    }
  };

  // Live-Vorschau des Garantie-Ablaufs beim Erfassen (gleiche Logik wie
  // im Backend und auf der Item-Seite: src/dates.ts)
  const wmCap = parseInt(warrantyMonths, 10);
  const captureExpires =
    purchaseDate && Number.isFinite(wmCap) && wmCap > 0 ? plusMonths(purchaseDate, wmCap) : null;
  const purchaseFilled = [purchaseDate, orderNumber.trim(), purchaseLocation.trim(), warrantyMonths.trim()].filter(Boolean).length;

  const submit = async () => {
    if (!name.trim() || !place) return;
    setBusy(true);
    setError(null);
    try {
      const item = await api.createItem({
        name: name.trim(),
        code: code.trim() || null,
        quantity,
        notes: notes.trim() || null,
        location_id: place.kind === "location" ? place.id : null,
        slot_id: place.kind === "slot" ? place.id : null,
        furniture_id: place.kind === "furniture" ? place.id : null,
        tags: tagList,
        attributes: cleanAttrs(attrs),
        // Kauf-/Garantie-Infos (alle optional; leere Felder => null)
        purchase_date: purchaseDate || null,
        order_number: orderNumber.trim() || null,
        purchase_location: purchaseLocation.trim() || null,
        warranty_months: Number.isFinite(wmCap) && wmCap > 0 ? wmCap : null,
      });
      if (files.length > 0) {
        // Freigestellte Fotos als Freistellung (PNG mit Transparenz)
        // hochladen, alle anderen als Original
        const uploadList = files.map((f, i) => {
          const c = cutouts[i];
          return c && c.status === "done" && preferCutout[i] ? c.file : f;
        });
        try {
          await api.uploadImages(item.id, uploadList);
        } catch (e: any) {
          setError(`Item gespeichert, aber Bild-Upload fehlte teilweise: ${e.message ?? e}`);
        }
      }
      localStorage.setItem(LS_KEY, JSON.stringify(place));
      onDone();
      setCreated(item);
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <div className="p-4">
        <div className="rounded-xl bg-white dark:bg-slate-900 p-6 text-center shadow-sm">
          <p className="text-4xl">✅</p>
          <h2 className="mt-2 text-lg font-bold">{created.name}</h2>
          <p className="mt-1 text-sm font-medium text-vault-700 dark:text-sky-300">📍 {created.path_str}</p>
          <div className="mt-5 flex gap-3">
            <button
              onClick={() => resetForm(place)}
              className="flex-1 rounded-xl bg-vault-800 dark:bg-sky-600 py-3 font-semibold text-white"
            >
              + Weiteres erfassen
            </button>
            <button
              onClick={() => resetForm(place)}
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 py-3 font-semibold"
            >
              Fertig
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4">
      <h2 className="mb-3 text-lg font-bold">Neuen Gegenstand erfassen</h2>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
      {/* Galerie-Auswahl: ohne capture, damit der Browser den Datei-
         Picker/ die Galerie anbietet (capture="environment" erzwingt
          auf Handys die reine Kamera) */}
      <input
        ref={galleryInput}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
      <div className="flex gap-2">
        <button
          onClick={() => fileInput.current?.click()}
          className="flex-1 rounded-xl border-2 border-dashed border-vault-700 dark:border-sky-500 bg-white dark:bg-slate-900 py-5 text-vault-700 dark:text-sky-300"
        >
          📷 Foto aufnehmen
        </button>
        <button
          onClick={() => galleryInput.current?.click()}
          className="flex-1 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 py-5 text-slate-600 dark:text-slate-300"
        >
          🖼️ Aus Galerie
        </button>
      </div>
      {files.length > 0 && (
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {files.length} Foto(s) ausgewählt
          {cutouts.filter((c) => c?.status === "done").length > 0 &&
            ` · ${cutouts.filter((c) => c?.status === "done").length} freigestellt`}
        </p>
      )}
      {files.length > 0 && (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {files.map((_f, i) => {
            const cut = cutouts[i];
            const useCut = cut?.status === "done" && preferCutout[i] === true;
            return (
              <div key={i} className="w-24 shrink-0">
                {/* Schachbrett-Hintergrund macht Transparenz sichtbar */}
                <div
                  className={
                    "h-24 w-24 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 " +
                    (useCut ? "" : "bg-slate-100 dark:bg-slate-800")
                  }
                  style={
                    useCut
                      ? {
                          backgroundImage:
                            "repeating-conic-gradient(#e2e8f0 0% 25%, #ffffff 0% 50%)",
                          backgroundSize: "14px 14px",
                        }
                      : undefined
                  }
                >
                  <img
                    src={useCut && cut ? cut.url : previewUrls[i]}
                    alt=""
                    className={"h-full w-full " + (useCut ? "object-contain" : "object-cover")}
                  />
                </div>
                {cut?.status === "loading" && (
                  <p className="mt-1 animate-pulse text-center text-[10px] leading-tight text-slate-500 dark:text-slate-400">
                    {cut.label}
                  </p>
                )}
                {cut == null && (
                  <button
                    onClick={() => void runCutout(i)}
                    className="mt-1 w-full rounded bg-slate-100 px-1 py-1 text-[10px] font-medium text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    ✨ Freistellen
                  </button>
                )}
                {cut?.status === "error" && (
                  <button
                    onClick={() => void runCutout(i)}
                    title={cut.message}
                    className="mt-1 w-full rounded bg-red-50 px-1 py-1 text-[10px] font-medium text-red-600 hover:bg-red-100 dark:bg-red-950 dark:text-red-300 dark:hover:bg-red-900"
                  >
                    ⚠ Erneut versuchen
                  </button>
                )}
                {cut?.status === "done" && (
                  <button
                    onClick={() =>
                      setPreferCutout((prev) => {
                        const n = [...prev];
                        n[i] = !n[i];
                        return n;
                      })
                    }
                    className={
                      "mt-1 w-full rounded px-1 py-1 text-[10px] font-medium " +
                      (useCut
                        ? "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        : "bg-vault-700 text-white hover:bg-vault-800 dark:bg-sky-600 dark:hover:bg-sky-700")
                    }
                  >
                    {useCut ? "↩ Original" : "✨ Freistellung"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-4 space-y-3">
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">Name *</label>
          <input className={inputCls} placeholder="z. B. Lego Set 75192" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="flex gap-3">
          <div className="flex-1">
            <label className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">Code / Nummer</label>
            <input className={inputCls} placeholder="z. B. 75192" value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
          <div className="w-24">
            <label className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">Menge</label>
            <input
              type="number"
              min={0}
              className={inputCls}
              value={quantity}
              onChange={(e) => setQuantity(parseInt(e.target.value || "0", 10))}
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">Notizen</label>
          <textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        {/* Attribute (technische Daten), eingeklappt */}
        <div>
          <button
            onClick={() => setShowAttrs((v) => !v)}
            className="flex w-full items-center justify-between rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-left text-sm font-medium text-slate-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300"
          >
            <span>
              🔧 Technische Daten
              {attrs.filter((a) => a.key.trim() && a.value.trim()).length > 0 &&
                ` (${attrs.filter((a) => a.key.trim() && a.value.trim()).length})`}
            </span>
            <span>{showAttrs ? "▾" : "▸"}</span>
          </button>
          {showAttrs && (
            <div className="mt-2">
              <AttributeEditor rows={attrs} onChange={setAttrs} suggestions={attrKeys} />
            </div>
          )}
        </div>

        {/* Kaufdatum/Garantie, eingeklappt */}
        <div>
          <button
            onClick={() => setShowPurchase((v) => !v)}
            className="flex w-full items-center justify-between rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-left text-sm font-medium text-slate-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300"
          >
            <span>
              🧾 Kauf &amp; Garantie
              {purchaseFilled > 0 && ` (${purchaseFilled})`}
            </span>
            <span>{showPurchase ? "▾" : "▸"}</span>
          </button>
          {showPurchase && (
            <div className="mt-2 space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">Kaufdatum</label>
                  <input
                    type="date"
                    className={inputCls}
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                  />
                </div>
                <div className="flex-1">
                  <label className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">Garantie (Monate)</label>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    placeholder="z. B. 24"
                    className={inputCls}
                    value={warrantyMonths}
                    onChange={(e) => setWarrantyMonths(e.target.value)}
                  />
                </div>
              </div>
              {captureExpires && (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  ⏳ Garantie läuft ab: <strong>{fmtDate(captureExpires)}</strong>
                </p>
              )}
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">Bestellnummer (optional)</label>
                <input
                  className={inputCls}
                  placeholder="z. B. Rechnungs-Nr."
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">Kaufort (optional)</label>
                <input
                  className={inputCls}
                  placeholder="z. B. MediaMarkt, Amazon"
                  value={purchaseLocation}
                  onChange={(e) => setPurchaseLocation(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>

        {/* Ort */}
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">Wo liegt es? *</label>
          <button
            onClick={() => setPickerOpen(true)}
            className={`w-full rounded-lg border px-3 py-2.5 text-left ${
              place ? "border-vault-700 dark:border-sky-500 bg-vault-50 dark:bg-sky-500/10 font-medium text-vault-800 dark:text-sky-300" : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-500"
            }`}
          >
            📍 {place ? place.label : "Ort auswählen …"}
          </button>
        </div>

        {/* Tags */}
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">Tags</label>
          <TagInput allTags={allTags} value={tagList} onChange={setTagList} />
          {allTags.filter((t) => !tagList.includes(t.name)).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {allTags
                .filter((t) => !tagList.includes(t.name))
                .slice(0, 12)
                .map((t) => (
                  <button
                    key={t.id}
                    onClick={() => addTag(t.name)}
                    className="rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1 text-sm text-slate-600 dark:text-slate-300"
                  >
                    #{t.name}
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

      <button
        onClick={submit}
        disabled={busy || !name.trim() || !place}
        className="mt-5 w-full rounded-xl bg-vault-800 dark:bg-sky-600 py-3.5 text-lg font-bold text-white disabled:opacity-40"
      >
        {busy ? "Speichere …" : "💾 Speichern"}
      </button>

      {pickerOpen && (
        <PlacePicker
          tree={tree}
          refreshTree={refreshTree}
          onSelect={(p) => {
            setPlace(p);
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
}

// ---------- Breadcrumb-Ortspicker ----------

type PickerLevel =
  | { kind: "location"; id: number | null; name: string } // null = Wurzel (Haus)
  | { kind: "furniture"; id: number; name: string }
  | { kind: "slot"; id: number; name: string; furniture_id: number };

function PlacePicker({
  tree,
  refreshTree,
  onSelect,
  onClose,
}: {
  tree: LocationTree[] | null;
  refreshTree: () => void;
  onSelect: (p: PlaceChoice) => void;
  onClose: () => void;
}) {
  const [stack, setStack] = useState<PickerLevel[]>([{ kind: "location", id: null, name: "Haus" }]);
  const top = stack[stack.length - 1];
  const pathLabel = stack.slice(1).map((s) => s.name).join(" > ") || "Haus";

  const [furniture, setFurniture] = useState<Furniture[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);

  // Neu-anlegen direkt aus dem Picker (ohne den Erfassungsfluss abzubrechen)
  const [creating, setCreating] = useState<null | "location" | "furniture" | "slot">(null);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<SlotType>("compartment");
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (top.kind === "location" && top.id != null) {
      api.furniture(top.id).then(setFurniture).catch(() => setFurniture([]));
    } else if (top.kind === "furniture") {
      api.slots(top.id).then((s) => setSlots(s.filter((x) => x.parent_slot_id == null))).catch(() => setSlots([]));
    } else if (top.kind === "slot") {
      api.childSlots(top.id).then(setSlots).catch(() => setSlots([]));
    }
  }, [top, reloadKey]);

  const childLocations =
    top.kind === "location"
      ? top.id == null
        ? tree ?? []
        : findLoc(tree ?? [], top.id)?.children ?? []
      : [];

  const push = (l: PickerLevel) => setStack((s) => [...s, l]);

  const startCreate = (what: "location" | "furniture" | "slot") => {
    setCreating(what);
    setNewName("");
    setNewType("compartment");
    setCreateErr(null);
  };

  const submitCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating == null || createBusy) return;
    setCreateBusy(true);
    setCreateErr(null);
    try {
      if (creating === "location") {
        const loc = await api.createLocation({
          name: newName.trim(),
          parent_id: top.kind === "location" ? top.id : null,
        });
        refreshTree();
        // Direkt in den neuen Ort springen: "Hier ablegen" oder Möbel anlegen
        push({ kind: "location", id: loc.id, name: loc.name });
      } else if (creating === "furniture" && top.kind === "location" && top.id != null) {
        await api.createFurniture({ location_id: top.id, name: newName.trim() });
        setReloadKey((k) => k + 1); // Möbelliste unter aktuellem Ort neu laden
      } else if (creating === "slot" && top.kind === "furniture") {
        await api.createSlot({
          furniture_id: top.id,
          parent_slot_id: null,
          name: newName.trim(),
          slot_type: newType,
        });
        setReloadKey((k) => k + 1);
      } else if (creating === "slot" && top.kind === "slot") {
        await api.createSlot({
          furniture_id: top.furniture_id,
          parent_slot_id: top.id,
          name: newName.trim(),
          slot_type: newType,
        });
        setReloadKey((k) => k + 1);
      }
      setCreating(null);
      setNewName("");
    } catch (err: any) {
      setCreateErr(String(err.message ?? err));
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-white dark:bg-slate-900">
      <div className="sticky top-0 bg-vault-900 p-3 text-white">
        <div className="flex items-center justify-between">
          <span className="font-semibold">Ort wählen</span>
          <button onClick={onClose} className="rounded-full px-3 py-1 hover:bg-white/10">
            ✕
          </button>
        </div>
        <nav className="mt-1 flex flex-wrap gap-1 text-xs text-slate-300">
          {stack.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <span>›</span>}
              <button className={i === stack.length - 1 ? "font-bold text-white" : ""} onClick={() => setStack((s) => s.slice(0, i + 1))}>
                {c.name}
              </button>
            </span>
          ))}
        </nav>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {/* Aktuellen Ort wählen */}
        {(top.kind === "location" && top.id != null) || top.kind === "slot" || top.kind === "furniture" ? (
          <button
            onClick={() =>
              top.kind === "location"
                ? onSelect({ kind: "location", id: top.id!, label: pathLabel })
                : top.kind === "furniture"
                  ? onSelect({ kind: "furniture", id: top.id, label: pathLabel })
                  : onSelect({ kind: "slot", id: top.id, label: pathLabel })
            }
            className="mb-3 w-full rounded-xl bg-vault-800 dark:bg-sky-600 py-3 font-semibold text-white"
          >
            📍 Hier ablegen: {pathLabel}
          </button>
        ) : null}

        {childLocations.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {childLocations.map((c) => (
              <button
                key={c.id}
                onClick={() => push({ kind: "location", id: c.id, name: c.name })}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4 text-left font-semibold"
              >
                🚪 {c.name}
              </button>
            ))}
          </div>
        )}

        {top.kind === "location" && top.id != null && (
          <ul className="mt-2 space-y-2">
            {furniture.map((f) => (
              <li key={f.id}>
                <button
                  onClick={() => push({ kind: "furniture", id: f.id, name: f.name })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 text-left"
                >
                  🗄️ {f.name}
                  <span className="float-right text-xs text-slate-400 dark:text-slate-500">{f.slot_count} Fächer</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {(top.kind === "furniture" || top.kind === "slot") && (
          <ul className="mt-2 space-y-2">
            {slots.map((s) => (
              <li key={s.id}>
                <button
                  onClick={() =>
                    push({
                      kind: "slot",
                      id: s.id,
                      name: s.name,
                      furniture_id: top.kind === "furniture" ? top.id : top.furniture_id,
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 text-left"
                >
                  {slotEmoji(s.slot_type)} {s.name}
                  {s.code && <span className="ml-2 text-xs text-slate-400 dark:text-slate-500">[{s.code}]</span>}
                  {(s.child_count > 0 || s.item_count > 0) && (
                    <span className="float-right text-xs text-slate-400 dark:text-slate-500">
                      {s.item_count > 0 && `${s.item_count} 📦`}
                      {s.child_count > 0 && ` ${s.child_count} 🗃️`}
                    </span>
                  )}
                </button>
              </li>
            ))}
            {slots.length === 0 && (
              <p className="p-2 text-sm text-slate-400 dark:text-slate-500">
                Keine Fächer (bisher) — über „＋ Neu“ unten direkt anlegen.
              </p>
            )}
          </ul>
        )}
      </div>

      {/* ActionBar: neuen Ablageort anlegen, ohne den Erfassungsfluss abzubrechen */}
      <div className="border-t border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
        {creating == null ? (
          <div className="flex gap-2">
            {top.kind === "location" && (
              <button
                onClick={() => startCreate("location")}
                className="flex-1 rounded-xl border border-dashed border-vault-700 py-2.5 text-sm font-medium text-vault-700 dark:border-sky-500 dark:text-sky-300"
              >
                ＋ Neuer Ort
              </button>
            )}
            {top.kind === "location" && top.id != null && (
              <button
                onClick={() => startCreate("furniture")}
                className="flex-1 rounded-xl border border-dashed border-vault-700 py-2.5 text-sm font-medium text-vault-700 dark:border-sky-500 dark:text-sky-300"
              >
                ＋ Neues Möbel
              </button>
            )}
            {top.kind === "furniture" && (
              <button
                onClick={() => startCreate("slot")}
                className="flex-1 rounded-xl border border-dashed border-vault-700 py-2.5 text-sm font-medium text-vault-700 dark:border-sky-500 dark:text-sky-300"
              >
                ＋ Neues Fach
              </button>
            )}
            {top.kind === "slot" && (
              <button
                onClick={() => startCreate("slot")}
                className="flex-1 rounded-xl border border-dashed border-vault-700 py-2.5 text-sm font-medium text-vault-700 dark:border-sky-500 dark:text-sky-300"
              >
                ＋ Neues Unterfach
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={submitCreate} className="space-y-2">
            <div className="flex gap-2">
              <input
                autoFocus
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus:border-vault-700 focus:ring-2 focus:ring-vault-700/20 dark:border-slate-600 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                placeholder={
                  creating === "location"
                    ? "Name des neuen Ortes, z. B. Keller"
                    : creating === "furniture"
                      ? "Name des Möbels, z. B. Wandschrank"
                      : "Name des neuen Fachs, z. B. Schublade 3"
                }
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              {creating === "slot" && (
                <select
                  className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-base dark:border-slate-600 dark:bg-slate-900"
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as SlotType)}
                >
                  {(Object.keys(SLOT_TYPE_LABEL) as SlotType[]).map((t) => (
                    <option key={t} value={t}>
                      {SLOT_TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {createErr && <p className="text-sm text-red-600 dark:text-red-400">{createErr}</p>}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={createBusy || !newName.trim()}
                className="flex-1 rounded-xl bg-vault-800 py-2.5 font-semibold text-white disabled:opacity-40 dark:bg-sky-600"
              >
                {createBusy ? "Lege an …" : "Anlegen"}
              </button>
              <button
                type="button"
                onClick={() => setCreating(null)}
                className="rounded-xl border border-slate-300 px-4 py-2.5 dark:border-slate-600"
              >
                Abbrechen
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ---------- Helfer ----------

function useTree(): [LocationTree[] | null, () => void] {
  const [tree, setTree] = useState<LocationTree[] | null>(null);
  useEffect(() => {
    let timer: number;
    let alive = true;
    const attempt = (): void => {
      api
        .locationTree()
        .then((t) => alive && setTree(t))
        .catch(() => {
          // Backend beim ersten Öffnen nach Neustart evtl. noch nicht bereit.
          if (alive) timer = window.setTimeout(attempt, 2000);
        });
    };
    attempt();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, []);
  // Nach dem Anlegen eines neuen Ortes im Picker: Baum neu laden
  const refresh = () => {
    api.locationTree().then(setTree).catch(() => {});
  };
  return [tree, refresh];
}

function findLoc(nodes: LocationTree[], id: number): LocationTree | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = findLoc(n.children, id);
    if (hit) return hit;
  }
  return null;
}

function locationPath(nodes: LocationTree[], id: number, prefix: string[] = []): string | null {
  for (const n of nodes) {
    const p = [...prefix, n.name];
    if (n.id === id) return p.join(" > ");
    const hit = locationPath(n.children, id, p);
    if (hit) return hit;
  }
  return null;
}

function slotEmoji(t: Slot["slot_type"]): string {
  return { shelf: "📚", drawer: "🗄️", box: "🗃️", compartment: "📁" }[t];
}
