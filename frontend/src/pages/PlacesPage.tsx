import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import type { CapturePreset } from "./CapturePage";
import type { BackupConfig, Furniture, Item, ItemBrief, LocationTree, Slot, SlotType, Tag } from "../types";
import { SLOT_TYPE_LABEL } from "../types";
import type { QrKind } from "../qrUtils";

// qrcode-Bibliothek nur laden, wenn ein QR-Dialog wirklich geöffnet wird
const QrLabelModal = lazy(() => import("../QrLabel"));

type Crumb =
  | { kind: "root" }
  | { kind: "location"; id: number; name: string }
  | { kind: "furniture"; id: number; name: string }
  | { kind: "slot"; id: number; name: string };

export default function PlacesPage({
  openItem,
  openCaptureWith,
  initialTarget,
}: {
  openItem: (id: number) => void;
  openCaptureWith: (p: CapturePreset) => void;
  /** Ziel aus QR-Deep-Link (#/f3, #/s7, #/l2) — wird aufgelöst, sobald der Baum da ist */
  initialTarget?: { kind: "f" | "s" | "l"; id: number } | null;
}) {
  const [stack, setStack] = useState<Crumb[]>([{ kind: "root" }]);
  const [tree, refreshTree] = useLocations();
  const [qr, setQr] = useState<{ kind: QrKind; id: number; title: string; subtitle?: string } | null>(null);
  const top = stack[stack.length - 1];

  const push = (c: Crumb) => setStack((s) => [...s, c]);
  const goToDepth = (depth: number) => setStack((s) => s.slice(0, depth + 1));

  const showQr = (kind: QrKind, id: number, title: string) =>
    setQr({
      kind,
      id,
      title,
      subtitle: stack.slice(1).flatMap((c) => ("name" in c ? [c.name] : [])).join(" › ") || undefined,
    });

  // QR-Ziel auflösen: Namen + Breadcrumb-Pfad aus Baum/API ermitteln
  const appliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialTarget || tree == null) return;
    const key = `${initialTarget.kind}${initialTarget.id}`;
    if (appliedRef.current === key) return;
    let cancelled = false;
    (async () => {
      const { kind, id } = initialTarget;
      const crumbs: Crumb[] = [];
      const pushLocChain = (locId: number | null | undefined) => {
        for (const n of locChain(tree, locId)) crumbs.push({ kind: "location", id: n.id, name: n.name });
      };
      try {
        if (kind === "l") {
          pushLocChain(id);
        } else if (kind === "f") {
          const f = await api.getFurniture(id);
          pushLocChain(f.location_id);
          crumbs.push({ kind: "furniture", id, name: f.name });
        } else {
          const s = await api.getSlot(id);
          const f = await api.getFurniture(s.furniture_id);
          pushLocChain(f.location_id);
          crumbs.push({ kind: "furniture", id: f.id, name: f.name });
          crumbs.push({ kind: "slot", id, name: s.name });
        }
      } catch {
        /* Ziel existiert nicht mehr — wir bleiben einfach auf Haus-Ebene */
        appliedRef.current = key;
        return;
      }
      if (cancelled) return; // Cleanup hat verworfen: beim nächsten Lauf erneut versuchen
      appliedRef.current = key;
      if (crumbs.length > 0) setStack([{ kind: "root" }, ...crumbs]);
    })();
    return () => {
      cancelled = true;
    };
  }, [initialTarget, tree]);

  return (
    <div className="p-4">
      {/* Breadcrumbs */}
      <nav className="mb-3 flex flex-wrap items-center gap-1 text-sm text-slate-500 dark:text-slate-400">
        {stack.map((c, i) => (
          <span key={i} className="flex items-center gap-1">
            {i > 0 && <span>›</span>}
            <button
              onClick={() => goToDepth(i)}
              className={i === stack.length - 1 ? "font-semibold text-slate-800 dark:text-slate-100" : "text-vault-700 dark:text-sky-300"}
            >
              {c.kind === "root" ? "🏠 Haus" : c.name}
            </button>
          </span>
        ))}
      </nav>

      {top.kind === "root" || top.kind === "location" ? (
        <LocationView
          locationId={top.kind === "location" ? top.id : null}
          tree={tree}
          refreshTree={refreshTree}
          onOpenLocation={(id, name) => push({ kind: "location", id, name })}
          onOpenFurniture={(id, name) => push({ kind: "furniture", id, name })}
          openItem={openItem}
          showQr={showQr}
          onAddItem={() =>
            top.kind === "location"
              ? openCaptureWith({ location_id: top.id })
              : undefined
          }
        />
      ) : top.kind === "furniture" ? (
        <FurnitureView
          furnitureId={top.id}
          onOpenSlot={(id, name) => push({ kind: "slot", id, name })}
          openItem={openItem}
          onAddItem={() => openCaptureWith({ furniture_id: top.id })}
          showQr={showQr}
        />
      ) : (
        <SlotView
          slotId={top.id}
          onOpenSlot={(id, name) => push({ kind: "slot", id, name })}
          openItem={openItem}
          showQr={showQr}
          onAddItem={() => openCaptureWith({ slot_id: top.id })}
          onDeleted={() => goToDepth(stack.length - 2)}
        />
      )}

      {top.kind === "root" && <LentList openItem={openItem} />}

      {top.kind === "root" && <TagsManager />}

      {top.kind === "root" && <BackupSection onRestored={refreshTree} />}

      {top.kind === "root" && <NasBackupSection />}

      {top.kind === "root" && <VersionFooter />}

      {qr && (
        <Suspense fallback={null}>
          <QrLabelModal target={{ kind: qr.kind, id: qr.id }} title={qr.title} subtitle={qr.subtitle} onClose={() => setQr(null)} />
        </Suspense>
      )}
    </div>
  );
}

// ---------- Tags ----------

// Übersicht: was ist aktuell verliehen oder in Benutzung?
function LentList({ openItem }: { openItem: (id: number) => void }) {
  const [items, setItems] = useState<ItemBrief[] | null>(null);
  useEffect(() => {
    const load = () => api.lentItems().then(setItems).catch(() => setItems(null));
    load();
    const onVis = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  if (!items || items.length === 0) return null;
  return (
    <section className="mt-6">
      <h3 className="mb-2 font-bold">⏳ Außer Haus ({items.length})</h3>
      <ul className="space-y-2">
        {items.map((it) => (
          <li key={it.id}>
            <button
              onClick={() => openItem(it.id)}
              className="w-full rounded-xl border border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-400/10 p-3 text-left active:bg-amber-100"
            >
              <p className="font-semibold text-amber-900 dark:text-amber-100">{it.name}</p>
              <p className="text-sm text-amber-800 dark:text-amber-200">
                {it.lent_to ? `verliehen an ${it.lent_to}` : "in Benutzung"}
                {it.lent_where ? ` · 📍 ${it.lent_where}` : ""}
                {it.lent_at ? ` · seit ${new Date(it.lent_at).toLocaleDateString("de-DE")}` : ""}
              </p>
              {it.path_str && (
                <p className="truncate text-xs text-amber-600 dark:text-amber-400">gehört nach: {it.path_str}</p>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TagsManager() {
  const [tags, setTags] = useState<Tag[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    api.tags().then(setTags).catch((e) => setError(String(e.message ?? e)));
  }, []);
  useEffect(reload, [reload]);

  const add = async () => {
    if (!newName.trim()) return;
    try {
      await api.createTag(newName.trim());
      setNewName("");
      setAdding(false);
      reload();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  const rename = async (id: number) => {
    const v = editName.trim();
    setEditId(null);
    if (!v) return;
    try {
      await api.updateTag(id, v);
      reload();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  const remove = async (t: Tag) => {
    if (
      !window.confirm(
        t.item_count > 0
          ? `Tag #${t.name} löschen?\nEr wird von ${t.item_count} Item(s) entfernt — die Items selbst bleiben.`
          : `Tag #${t.name} löschen?`
      )
    )
      return;
    try {
      await api.deleteTag(t.id);
      reload();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  return (
    <div className="mt-6">
      {error && <p className="mb-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
      <SectionTitle>
        🏷️ Tags
        <button onClick={() => setAdding((a) => !a)} className="float-right text-sm font-normal text-vault-700 dark:text-sky-300">
          + Tag
        </button>
      </SectionTitle>
      {adding && (
        <div className="mb-2 flex gap-2">
          <input
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2"
            placeholder="z. B. ausleihen"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
          />
          <button onClick={add} className="rounded-lg bg-vault-800 dark:bg-sky-600 px-4 text-white">
            OK
          </button>
        </div>
      )}
      {tags === null && <p className="text-sm text-slate-500 dark:text-slate-400">Lade …</p>}
      {tags !== null && tags.length === 0 && (
        <p className="text-sm text-slate-400 dark:text-slate-500">Noch keine Tags — oben „+ Tag" anlegen.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {(tags ?? []).map((t) => (
          <div key={t.id} className="rounded-full bg-white dark:bg-slate-900 px-3 py-1.5 text-sm shadow-sm">
            {editId === t.id ? (
              <span className="flex items-center gap-1.5">
                <input
                  autoFocus
                  className="w-32 rounded border border-slate-300 dark:border-slate-600 px-1.5 py-0.5 text-sm"
                  defaultValue={t.name}
                  onChange={(e) => setEditName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") rename(t.id);
                    if (e.key === "Escape") setEditId(null);
                  }}
                />
                <button onClick={() => rename(t.id)} className="font-semibold text-vault-700 dark:text-sky-300">
                  OK
                </button>
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <span className="font-medium">
                  #{t.name} <span className="text-xs text-slate-400 dark:text-slate-500">· {t.item_count}</span>
                </span>
                <button
                  onClick={() => {
                    setEditName(t.name);
                    setEditId(t.id);
                  }}
                  className="text-vault-700 dark:text-sky-300"
                  title="Umbenennen"
                >
                  ✏️
                </button>
                <button onClick={() => remove(t)} className="text-red-600 dark:text-red-400" title="Löschen">
                  🗑
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">
        Umbenennen wirkt auf alle Items sofort — nützliche Gruppennamen lassen sich so pflegen.
      </p>
    </div>
  );
}

// ---------- Orte + Möbel ----------

// ---------- Sicherung ----------

// JSON-Backup herunterladen oder einspielen. Der Import ist ein VOLL-Ersatz:
// das komplette aktuelle Inventar wird durch die Datei ersetzt (deshalb
// Bestätigung nötig). Bilder liegen nicht in der JSON-Datei — fehlende
// Dateien auf dem Server werden beim Import übersprungen.
function BackupSection({ onRestored }: { onRestored: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const doExport = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const data = await api.exportJson();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vaultgrid-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage({ kind: "ok", text: "Backup heruntergeladen." });
    } catch (e) {
      setMessage({ kind: "err", text: `Export fehlgeschlagen: ${e instanceof Error ? e.message : e}` });
    } finally {
      setBusy(false);
    }
  };

  const doImport = async (file: File) => {
    const confirmed = window.confirm(
      "Backup wiederherstellen?\n\n" +
        "Das komplette AKTUELLE Inventar (Orte, Möbel, Fächer, Items, Tags, Verlauf) wird dabei GELÖSCHT und durch den Inhalt der Datei ersetzt.\n\n" +
        "Auf dem Server wird vorher automatisch ein Pre-Restore-Backup angelegt."
    );
    if (!confirmed) return;
    setBusy(true);
    setMessage(null);
    try {
      const data = JSON.parse(await file.text());
      const res = await api.importJson(data);
      setMessage({
        kind: "ok",
        text:
          `Wiederhergestellt: ${res.locations} Orte, ${res.furniture} Möbel, ${res.items} Items` +
          (res.skipped_images > 0
            ? `, ${res.skipped_images} Bild(er) fehlten und wurden übersprungen`
            : "") +
          ` · Pre-Restore-Backup: ${res.pre_restore_backup}`,
      });
      onRestored();
    } catch (e) {
      setMessage({ kind: "err", text: `Wiederherstellung fehlgeschlagen: ${e instanceof Error ? e.message : e}` });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <section className="mt-6">
      <h3 className="mb-2 font-bold">💾 Sicherung</h3>
      <div className="rounded-xl bg-white p-4 shadow-sm dark:bg-slate-900">
        <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
          Die JSON-Datei enthält Orte, Möbel, Fächer, Items, Tags und Attribute — keine Bilddateien.
          Bilder werden nur wiederhergestellt, wenn sie auf dem Server noch vorhanden sind.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={doExport}
            disabled={busy}
            className="rounded-lg bg-vault-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-sky-600"
          >
            ⬇️ Backup herunterladen
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600"
          >
            ⤴️ Aus Backup wiederherstellen…
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void doImport(f);
          }}
        />
        {message && (
          <p
            className={`mt-3 whitespace-pre-line text-sm ${
              message.kind === "ok"
                ? "text-green-700 dark:text-green-400"
                : "text-red-600 dark:text-red-400"
            }`}
          >
            {message.text}
          </p>
        )}
      </div>
    </section>
  );
}

// ---------- NAS-Backup ----------

// Automatisches Backup in ein per NFS eingehaengtes NAS-Verzeichnis (JSON-Inventar
// inkl. Historie + Foto-Archiv). Die NAS-Bindung selbst (Share, Pfad) wird einmalig
// auf dem Host eingerichtet (NFS-Mount) und ueber NAS_BACKUP_DIR in .env konfiguriert
// — ein Passwort gibt es nicht. Hier wird nur das Backup-Verhalten gesteuert:
// Aktivieren, Intervall, Aufbewahrung, optionaler Unterordner.
function NasBackupSection() {
  const [cfg, setCfg] = useState<BackupConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const load = async () => {
    try {
      setCfg(await api.backupConfig());
    } catch {
      // Backend nicht erreichbar — die Sektion bleibt versteckt
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async (patch: {
    enabled?: boolean;
    interval_hours?: number;
    keep?: number;
    subfolder?: string;
  }) => {
    setBusy(true);
    setMessage(null);
    try {
      setCfg(await api.updateBackupConfig(patch));
      setMessage({ kind: "ok", text: "Einstellung gespeichert." });
    } catch (e) {
      setMessage({ kind: "err", text: `Speichern fehlgeschlagen: ${e instanceof Error ? e.message : e}` });
    } finally {
      setBusy(false);
    }
  };

  const runNow = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.runBackup();
      if (res.status === "ok") {
        setMessage({
          kind: "ok",
          text:
            `Sicherung erstellt: ${res.json} + ${res.uploads}` +
            (res.removed ? ` · ${res.removed} älteres Set(s) gelöscht` : ""),
        });
      } else {
        setMessage({ kind: "err", text: `Backup fehlgeschlagen: ${res.error}` });
      }
      await load();
    } catch (e) {
      setMessage({ kind: "err", text: `Backup fehlgeschlagen: ${e instanceof Error ? e.message : e}` });
    } finally {
      setBusy(false);
    }
  };

  if (!cfg) return null;

  return (
    <section className="mt-6">
      <h3 className="mb-2 font-bold">🗄️ NAS-Backup</h3>
      <div className="rounded-xl bg-white p-4 shadow-sm dark:bg-slate-900">
        <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
          Automatische Sicherung in ein per NFS eingehängtes NAS-Verzeichnis (JSON-Inventar
          inkl. Historie + Foto-Archiv). Die NAS-Bindung selbst wird auf dem Host eingerichtet
          (NFS-Mount, <code>NAS_BACKUP_DIR</code> in .env) — ein Passwort gibt es nicht.
        </p>

        <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className={cfg.target_ok ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}>
            {cfg.target_ok ? "● Ziel beschreibbar" : "● Ziel nicht beschreibbar"}
          </span>
          <span className="text-slate-400">({cfg.target_dir})</span>
          {cfg.last_run_at && (
            <span className="text-slate-500 dark:text-slate-400">
              · Letzte Sicherung: {new Date(cfg.last_run_at).toLocaleString("de-DE")} (
              {cfg.last_status === "ok" ? "erfolgreich" : "Fehler"})
            </span>
          )}
        </div>
        {cfg.last_status === "error" && cfg.last_error && (
          <p className="mb-3 text-sm text-red-600 dark:text-red-400">Letzter Fehler: {cfg.last_error}</p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={cfg.enabled}
              disabled={busy}
              onChange={(e) => void save({ enabled: e.target.checked })}
            />
            Automatische Sicherung aktiv
          </label>
          <label className="flex items-center gap-2 text-sm">
            Intervall (Stunden)
            <input
              type="number"
              min={1}
              value={cfg.interval_hours}
              disabled={busy || !cfg.enabled}
              onChange={(e) => setCfg({ ...cfg, interval_hours: Number(e.target.value) })}
              onBlur={(e) => {
                const v = Number(e.target.value);
                if (v >= 1) void save({ interval_hours: v });
              }}
              className="w-20 rounded-lg border border-slate-300 px-2 py-1 dark:border-slate-600"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            Letzte
            <input
              type="number"
              min={1}
              value={cfg.keep}
              disabled={busy}
              onChange={(e) => setCfg({ ...cfg, keep: Number(e.target.value) })}
              onBlur={(e) => {
                const v = Number(e.target.value);
                if (v >= 1) void save({ keep: v });
              }}
              className="w-20 rounded-lg border border-slate-300 px-2 py-1 dark:border-slate-600"
            />
            Sicherungs-Sets behalten
          </label>
          <label className="flex items-center gap-2 text-sm">
            Unterordner (optional)
            <input
              type="text"
              value={cfg.subfolder}
              disabled={busy}
              placeholder="z. B. vaultgrid"
              onChange={(e) => setCfg({ ...cfg, subfolder: e.target.value })}
              onBlur={(e) => void save({ subfolder: e.target.value })}
              className="w-40 rounded-lg border border-slate-300 px-2 py-1 dark:border-slate-600"
            />
          </label>
        </div>

        <div className="mt-3">
          <button
            onClick={runNow}
            disabled={busy || !cfg.target_ok}
            className="rounded-lg bg-vault-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-sky-600"
          >
            ▶️ Jetzt sichern
          </button>
        </div>

        {message && (
          <p
            className={`mt-3 whitespace-pre-line text-sm ${
              message.kind === "ok"
                ? "text-green-700 dark:text-green-400"
                : "text-red-600 dark:text-red-400"
            }`}
          >
            {message.text}
          </p>
        )}
      </div>
    </section>
  );
}

function LocationView({
  locationId,
  tree,
  refreshTree,
  onOpenLocation,
  onOpenFurniture,
  onAddItem,
  openItem,
  showQr,
}: {
  locationId: number | null;
  tree: LocationTree[] | null;
  refreshTree: () => void;
  onOpenLocation: (id: number, name: string) => void;
  onOpenFurniture: (id: number, name: string) => void;
  onAddItem?: () => void;
  openItem: (id: number) => void;
  showQr: (kind: QrKind, id: number, title: string) => void;
}) {
  const [furniture, setFurniture] = useState<Furniture[]>([]);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [addingLoc, setAddingLoc] = useState(false);
  const [locName, setLocName] = useState("");
  const [editLocId, setEditLocId] = useState<number | null>(null);
  const [editLocName, setEditLocName] = useState("");
  const [editFurId, setEditFurId] = useState<number | null>(null);
  const [editFurName, setEditFurName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const reloadFurniture = useCallback(() => {
    if (locationId == null) {
      setFurniture([]);
      return;
    }
    api.furniture(locationId).then(setFurniture).catch((e) => setError(String(e.message ?? e)));
  }, [locationId]);

  useEffect(reloadFurniture, [reloadFurniture]);

  const children: LocationTree[] =
    locationId == null
      ? tree ?? []
      : findLocation(tree ?? [], locationId)?.children ?? [];

  const addLocation = async () => {
    if (!locName.trim()) return;
    try {
      await api.createLocation({ name: locName.trim(), parent_id: locationId });
      setLocName("");
      setAddingLoc(false);
      refreshTree();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  const renameLocation = async (id: number) => {
    const v = editLocName.trim();
    setEditLocId(null);
    if (!v) return;
    try {
      await api.updateLocation(id, { name: v });
      refreshTree();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  const removeLocation = async (node: LocationTree) => {
    if (!window.confirm(`Ort „${node.name}" wirklich löschen?\nNur leer löschbar (sonst Fehler).`)) return;
    try {
      await api.deleteLocation(node.id);
      refreshTree();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  const renameFurniture = async (id: number) => {
    const v = editFurName.trim();
    setEditFurId(null);
    if (!v) return;
    try {
      await api.updateFurniture(id, { name: v });
      reloadFurniture();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  const removeFurniture = async (f: Furniture) => {
    if (!window.confirm(`Möbel „${f.name}" inkl. Fächern löschen?`)) return;
    try {
      await api.deleteFurniture(f.id);
      reloadFurniture();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  const addFurniture = async () => {
    if (!newName.trim() || locationId == null) return;
    try {
      await api.createFurniture({ location_id: locationId, name: newName.trim() });
      setNewName("");
      setAdding(false);
      reloadFurniture();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  return (
    <div>
      {error && <p className="mb-2 text-sm text-red-600 dark:text-red-400">{error}</p>}

      <SectionTitle>
        {locationId == null ? "Etagen & Räume" : "Unter-Orte"}
        <button onClick={() => setAddingLoc((a) => !a)} className="float-right text-sm font-normal text-vault-700 dark:text-sky-300">
          {locationId == null ? "+ Etage / Bereich" : "+ Unter-Ort"}
        </button>
      </SectionTitle>
      {addingLoc && (
        <div className="mb-2 flex gap-2">
          <input
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2"
            placeholder={locationId == null ? "z. B. 2.OG oder Dachboden" : "z. B. Abstellkammer"}
            value={locName}
            onChange={(e) => setLocName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addLocation()}
          />
          <button onClick={addLocation} className="rounded-lg bg-vault-800 dark:bg-sky-600 px-4 text-white">
            OK
          </button>
        </div>
      )}
      {children.length === 0 && tree === null && <p className="text-sm text-slate-500 dark:text-slate-400">Lade …</p>}
      {children.length === 0 && tree !== null && (
        <p className="text-sm text-slate-400 dark:text-slate-500">Noch keine — oben „+ {locationId == null ? "Etage / Bereich" : "Unter-Ort"}" tippen.</p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {children.map((c) => (
          <div key={c.id} className="rounded-xl bg-white dark:bg-slate-900 p-3 shadow-sm">
            {editLocId === c.id ? (
              <div className="flex gap-1.5">
                <input
                  autoFocus
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 text-sm"
                  defaultValue={c.name}
                  onChange={(e) => setEditLocName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") renameLocation(c.id);
                    if (e.key === "Escape") setEditLocId(null);
                  }}
                />
                <button onClick={() => renameLocation(c.id)} className="rounded-lg bg-vault-800 dark:bg-sky-600 px-2.5 text-sm text-white">
                  OK
                </button>
              </div>
            ) : (
              <>
                <button onClick={() => onOpenLocation(c.id, c.name)} className="block w-full text-left">
                  <span className="block font-semibold">🚪 {c.name}</span>
                  <span className="mt-1 block text-xs font-normal text-slate-400 dark:text-slate-500">
                    {countLocations(c)} Orte · {countFurniture(c)} Möbel
                  </span>
                </button>
                <div className="mt-2 flex items-center gap-3 border-t border-slate-100 dark:border-slate-800 pt-1.5 text-xs text-vault-700 dark:text-sky-300">
                  <button
                    onClick={() => {
                      setEditLocId(c.id);
                      setEditLocName(c.name);
                    }}
                  >
                    ✏️ Umbenennen
                  </button>
                  <button onClick={() => showQr("l", c.id, c.name)} className="ml-auto" title="QR-Label">
                    🏷️
                  </button>
                  <button onClick={() => removeLocation(c)} className="text-red-600 dark:text-red-400">
                    🗑
                  </button>
                </div>
              </>
            )}
          </div>
        ))}
      </div>

      {locationId != null && (
        <>
          <SectionTitle>
            Möbel & Stauraum
            <button onClick={() => setAdding((a) => !a)} className="float-right text-sm font-normal text-vault-700 dark:text-sky-300">
              + Möbel
            </button>
          </SectionTitle>
          {adding && (
            <div className="mb-2 flex gap-2">
              <input
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2"
                placeholder="z. B. Wandschrank"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addFurniture()}
              />
              <button onClick={addFurniture} className="rounded-lg bg-vault-800 dark:bg-sky-600 px-4 text-white">
                OK
              </button>
            </div>
          )}
          {furniture.length === 0 && <p className="text-sm text-slate-400 dark:text-slate-500">Noch keine Möbel hier.</p>}
          <ul className="space-y-2">
            {furniture.map((f) => (
              <li key={f.id} className="rounded-xl bg-white dark:bg-slate-900 shadow-sm">
                {editFurId === f.id ? (
                  <div className="flex gap-1.5 p-2.5">
                    <input
                      autoFocus
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 text-sm"
                      defaultValue={f.name}
                      onChange={(e) => setEditFurName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") renameFurniture(f.id);
                        if (e.key === "Escape") setEditFurId(null);
                      }}
                    />
                    <button onClick={() => renameFurniture(f.id)} className="rounded-lg bg-vault-800 dark:bg-sky-600 px-2.5 text-sm text-white">
                      OK
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      onClick={() => onOpenFurniture(f.id, f.name)}
                      className="flex w-full items-center justify-between p-4 text-left active:bg-slate-50"
                    >
                      <span className="font-semibold">🗄️ {f.name}</span>
                      <span className="text-xs text-slate-400 dark:text-slate-500">
                        {f.slot_count} Fächer · {f.item_count} Items
                      </span>
                    </button>
                    <div className="flex items-center gap-3 border-t border-slate-100 dark:border-slate-800 px-4 py-1.5 text-xs text-vault-700 dark:text-sky-300">
                      <button
                        onClick={() => {
                          setEditFurId(f.id);
                          setEditFurName(f.name);
                        }}
                      >
                        ✏️ Umbenennen
                      </button>
                      <button onClick={() => showQr("f", f.id, f.name)} className="ml-auto" title="QR-Label">
                        🏷️
                      </button>
                      <button onClick={() => removeFurniture(f)} className="text-red-600 dark:text-red-400">
                        🗑 Löschen
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>

          <SectionTitle>Items direkt im Raum</SectionTitle>
          <DirectItems locationId={locationId} openItem={openItem} />

          {onAddItem && (
            <button
              onClick={onAddItem}
              className="mt-4 w-full rounded-xl border-2 border-dashed border-vault-700 dark:border-sky-500 py-3 font-semibold text-vault-700 dark:text-sky-300"
            >
              + Item direkt hier erfassen
            </button>
          )}
        </>
      )}
    </div>
  );
}

function DirectItems({ locationId, openItem }: { locationId: number; openItem: (id: number) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    // Nur Items, die DIREKT am Ort liegen — nicht die in Moebeln/Faechern
    // darunter (die haben ihre eigene Ansichter); location_id ist bei
    // allen Items auf den Ort synchron gesetzt. Items direkt am Moebel
    // (furniture_id gesetzt) zeigen im Moebel-Ansicht.
    api.items({ location_id: locationId })
      .then((all) => setItems(all.filter((it) => it.slot_id == null && it.furniture_id == null)))
      .catch(() => setItems([]));
  }, [locationId]);
  if (items.length === 0) return <p className="text-sm text-slate-400 dark:text-slate-500">Keine Items direkt im Raum.</p>;
  return (
    <ul className="space-y-2">
      {items.map((it) => (
        <li key={it.id}>
          <button
            onClick={() => openItem(it.id)}
            className="w-full rounded-xl bg-white dark:bg-slate-900 p-3 text-left text-sm shadow-sm"
          >
            📦 {it.name}
          </button>
        </li>
      ))}
    </ul>
  );
}

// ---------- Möbel-Raster ----------

function FurnitureView({
  furnitureId,
  onOpenSlot,
  openItem,
  onAddItem,
  showQr,
}: {
  furnitureId: number;
  onOpenSlot: (id: number, name: string) => void;
  openItem: (id: number) => void;
  onAddItem: () => void;
  showQr: (kind: QrKind, id: number, title: string) => void;
}) {
  const [furniture, setFurniture] = useState<Furniture | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [directItems, setDirectItems] = useState<Item[]>([]);
  const [adding, setAdding] = useState(false);

  const reload = useCallback(() => {
    api.getFurniture(furnitureId).then(setFurniture).catch(() => {});
    api.slots(furnitureId).then(setSlots).catch(() => {});
    api.items({ furniture_id: furnitureId }).then(setDirectItems).catch(() => {});
  }, [furnitureId]);
  useEffect(reload, [reload]);

  if (!furniture) return <p className="text-sm text-slate-500 dark:text-slate-400">Lade …</p>;

  const roots = slots.filter((s) => s.parent_slot_id == null);
  const grid = furniture.grid_rows && furniture.grid_cols;
  const placed = grid ? roots.filter((s) => s.row_index != null && s.col_index != null) : [];
  const unplaced = grid ? roots.filter((s) => s.row_index == null || s.col_index == null) : roots;
  const cols = furniture.grid_cols ?? 1;

  const cellFor = (r: number, c: number) =>
    placed.find((s) => s.row_index === r && s.col_index === c);

  return (
    <div>
      <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">{furniture.notes || "Fächer antippen für Inhalt."}</p>

      <button
        onClick={() => showQr("f", furniture.id, furniture.name)}
        className="mb-3 text-sm text-vault-700 dark:text-sky-300"
      >
        🏷️ QR-Label für dieses Möbel
      </button>

      <SectionTitle>
        Direkt am Möbel
        <button onClick={onAddItem} className="float-right text-sm font-normal text-vault-700 dark:text-sky-300">
          + Item
        </button>
      </SectionTitle>
      {directItems.length === 0 ? (
        <p className="mb-3 text-sm text-slate-400 dark:text-slate-500">
          Nichts direkt am Möbel — z. B. Kartons, die darauf stehen.
        </p>
      ) : (
        <ul className="mb-3 space-y-2">
          {directItems.map((it) => (
            <li key={it.id}>
              <button
                onClick={() => openItem(it.id)}
                className="w-full rounded-xl bg-white dark:bg-slate-900 p-3 text-left text-sm shadow-sm active:bg-slate-50"
              >
                📦 {it.name}
                {it.quantity > 1 && <span className="ml-1 text-xs text-slate-400 dark:text-slate-500">× {it.quantity}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      <SectionTitle>
        Fächer
        <button onClick={() => setAdding((a) => !a)} className="float-right text-sm font-normal text-vault-700 dark:text-sky-300">
          + Fach
        </button>
      </SectionTitle>

      {adding && (
        <AddSlotForm
          furniture={furniture}
          parentSlotId={null}
          onCreated={() => {
            setAdding(false);
            reload();
          }}
        />
      )}

      {grid && placed.length > 0 && (
        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: (furniture.grid_rows ?? 1) * cols }).map((_, i) => {
            const r = Math.floor(i / cols);
            const c = i % cols;
            const slot = cellFor(r, c);
            return slot ? (
              <button
                key={slot.id}
                onClick={() => onOpenSlot(slot.id, slot.name)}
                className="min-h-20 rounded-xl bg-white dark:bg-slate-900 p-2 text-left shadow-sm active:bg-slate-50"
              >
                <span className="block text-sm font-semibold leading-tight">{slot.name}</span>
                <span className="text-xs text-slate-400 dark:text-slate-500">
                  {SLOT_TYPE_LABEL[slot.slot_type]}
                  {slot.item_count > 0 && ` · ${slot.item_count} 📦`}
                  {slot.child_count > 0 && ` · ${slot.child_count} 🗃️`}
                </span>
              </button>
            ) : (
              <div
                key={`empty-${i}`}
                className="min-h-20 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800"
              />
            );
          })}
        </div>
      )}

      <ul className="mt-2 space-y-2">
        {unplaced.map((s) => (
          <li key={s.id}>
            <button
              onClick={() => onOpenSlot(s.id, s.name)}
              className="flex w-full items-center justify-between rounded-xl bg-white dark:bg-slate-900 p-3.5 text-left shadow-sm active:bg-slate-50"
            >
              <span>
                {slotIcon(s.slot_type)} {s.name}
                {s.code && <span className="ml-2 text-xs text-slate-400 dark:text-slate-500">[{s.code}]</span>}
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-500">
                {SLOT_TYPE_LABEL[s.slot_type]}
                {s.item_count > 0 && ` · ${s.item_count} 📦`}
                {s.child_count > 0 && ` · ${s.child_count} 🗃️`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {slots.length === 0 && !adding && (
        <p className="text-sm text-slate-400 dark:text-slate-500">Noch keine Fächer — oben „+ Fach“ tippen.</p>
      )}
    </div>
  );
}

// ---------- Slot-Detail ----------

function SlotView({
  slotId,
  onOpenSlot,
  openItem,
  onAddItem,
  onDeleted,
  showQr,
}: {
  slotId: number;
  onOpenSlot: (id: number, name: string) => void;
  openItem: (id: number) => void;
  onAddItem: () => void;
  onDeleted: () => void;
  showQr: (kind: QrKind, id: number, title: string) => void;
}) {
  const [children, setChildren] = useState<Slot[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [furnitureId, setFurnitureId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editType, setEditType] = useState<SlotType>("compartment");
  const [editCode, setEditCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    api.childSlots(slotId).then(setChildren).catch(() => {});
    api.items({ slot_id: slotId }).then(setItems).catch(() => {});
    api
      .getSlot(slotId)
      .then((s) => {
        setSlot(s);
        setFurnitureId(s.furniture_id);
      })
      .catch(() => {});
  }, [slotId]);
  useEffect(reload, [reload]);

  const save = async () => {
    const v = editName.trim();
    if (!v) return;
    try {
      await api.updateSlot(slotId, {
        name: v,
        slot_type: editType,
        code: editCode.trim() || null,
      });
      setEditing(false);
      reload();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  const remove = async () => {
    if (!slot || !window.confirm(`Fach „${slot.name}" wirklich löschen?\nNur leer löschbar (sonst Fehler).`)) return;
    try {
      await api.deleteSlot(slotId);
      onDeleted();
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };

  return (
    <div>
      {error && <p className="mb-2 text-sm text-red-600 dark:text-red-400">{error}</p>}

      {slot && (
        <div className="mb-3 rounded-xl bg-white dark:bg-slate-900 p-3 shadow-sm">
          {editing ? (
            <div className="space-y-2">
              <input
                autoFocus
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 text-sm"
                placeholder="Name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") save();
                  if (e.key === "Escape") setEditing(false);
                }}
              />
              <div className="flex gap-2">
                <select
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5 text-sm"
                  value={editType}
                  onChange={(e) => setEditType(e.target.value as SlotType)}
                >
                  {(Object.keys(SLOT_TYPE_LABEL) as SlotType[]).map((t) => (
                    <option key={t} value={t}>
                      {SLOT_TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
                <input
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 text-sm"
                  placeholder="Code (optional)"
                  value={editCode}
                  onChange={(e) => setEditCode(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <button onClick={save} disabled={!editName.trim()} className="rounded-lg bg-vault-800 dark:bg-sky-600 px-3 py-1.5 text-sm text-white disabled:opacity-40">
                  Speichern
                </button>
                <button onClick={() => setEditing(false)} className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm">
                  Abbrechen
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="font-semibold">
                {slotIcon(slot.slot_type)} {slot.name}
                {slot.code && <span className="ml-2 text-xs font-normal text-slate-400 dark:text-slate-500">[{slot.code}]</span>}
              </p>
              <p className="text-xs text-slate-400 dark:text-slate-500">Typ: {SLOT_TYPE_LABEL[slot.slot_type]}</p>
              <div className="mt-1.5 flex items-center gap-3 border-t border-slate-100 dark:border-slate-800 pt-1.5 text-xs text-vault-700 dark:text-sky-300">
                <button
                  onClick={() => {
                    setEditName(slot.name);
                    setEditType(slot.slot_type);
                    setEditCode(slot.code ?? "");
                    setEditing(true);
                  }}
                >
                  ✏️ Bearbeiten
                </button>
                <button onClick={() => showQr("s", slotId, slot.name)} className="ml-auto" title="QR-Label">
                  🏷️
                </button>
                <button onClick={remove} className="text-red-600 dark:text-red-400">
                  🗑 Fach löschen
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {children.length > 0 && (
        <>
          <SectionTitle>Enthält</SectionTitle>
          <ul className="space-y-2">
            {children.map((s) => (
              <li key={s.id}>
                <button
                  onClick={() => onOpenSlot(s.id, s.name)}
                  className="flex w-full items-center justify-between rounded-xl bg-white dark:bg-slate-900 p-3.5 text-left shadow-sm active:bg-slate-50"
                >
                  <span>
                    {slotIcon(s.slot_type)} {s.name}
                    {s.code && <span className="ml-2 text-xs text-slate-400 dark:text-slate-500">[{s.code}]</span>}
                  </span>
                  <span className="text-xs text-slate-400 dark:text-slate-500">
                    {s.item_count > 0 && `${s.item_count} 📦`}
                    {s.child_count > 0 && ` ${s.child_count} 🗃️`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <SectionTitle>Items in diesem Fach</SectionTitle>
      {items.length === 0 && <p className="text-sm text-slate-400 dark:text-slate-500">Noch keine Items hier.</p>}
      <ul className="space-y-2">
        {items.map((it) => (
          <li key={it.id}>
            <button
              onClick={() => openItem(it.id)}
              className="flex w-full items-center gap-3 rounded-xl bg-white dark:bg-slate-900 p-3 text-left shadow-sm active:bg-slate-50"
            >
              {it.images[0] ? (
                <img src={it.images[0].thumb_url} alt="" loading="lazy" decoding="async" className="h-12 w-12 rounded-lg object-cover" />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-slate-200 dark:bg-slate-700">📦</div>
              )}
              <span className="min-w-0">
                <span className="block truncate font-medium">{it.name}</span>
                {it.code && <span className="text-xs text-slate-400 dark:text-slate-500">[{it.code}]</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-4 space-y-2">
        <button
          onClick={onAddItem}
          className="w-full rounded-xl border-2 border-dashed border-vault-700 dark:border-sky-500 py-3 font-semibold text-vault-700 dark:text-sky-300"
        >
          + Item hier erfassen
        </button>
        {furnitureId != null && (
          <>
            <button
              onClick={() => setAdding((a) => !a)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 py-2.5 text-sm font-medium"
            >
              🗃️ Unter-Karton / Fach anlegen
            </button>
            {adding && (
              <AddSlotForm
                furniture={{ id: furnitureId } as Furniture}
                parentSlotId={slotId}
                onCreated={() => {
                  setAdding(false);
                  reload();
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---------- Slot-Form ----------

function AddSlotForm({
  furniture,
  parentSlotId,
  onCreated,
}: {
  furniture: Furniture;
  parentSlotId: number | null;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<SlotType>("box");
  const [row, setRow] = useState("");
  const [col, setCol] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await api.createSlot({
        furniture_id: furniture.id,
        parent_slot_id: parentSlotId,
        name: name.trim(),
        slot_type: type,
        row_index: row === "" ? null : parseInt(row, 10) - 1,
        col_index: col === "" ? null : parseInt(col, 10) - 1,
      });
      onCreated();
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-3 space-y-2 rounded-xl bg-white dark:bg-slate-900 p-3 shadow-sm">
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <input
        className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2"
        placeholder="Name, z. B. Karton 05"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="flex gap-2">
        <select
          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2"
          value={type}
          onChange={(e) => setType(e.target.value as SlotType)}
        >
          {(Object.keys(SLOT_TYPE_LABEL) as SlotType[]).map((t) => (
            <option key={t} value={t}>
              {SLOT_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          className="w-16 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-2"
          placeholder="Reihe"
          value={row}
          onChange={(e) => setRow(e.target.value)}
        />
        <input
          type="number"
          min={1}
          className="w-16 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-2"
          placeholder="Spalte"
          value={col}
          onChange={(e) => setCol(e.target.value)}
        />
      </div>
      <button
        onClick={submit}
        disabled={busy || !name.trim()}
        className="w-full rounded-lg bg-vault-800 dark:bg-sky-600 py-2.5 font-semibold text-white disabled:opacity-50"
      >
        Anlegen
      </button>
    </div>
  );
}

// ---------- Kleinigkeiten ----------

// Pfad von der Baum-Wurzel bis zu einem Ort (inkl. dieses Ortes); [] wenn nicht gefunden.
function locChain(tree: LocationTree[], id: number | null | undefined, acc: LocationTree[] = []): LocationTree[] {
  if (id == null) return [];
  for (const n of tree) {
    const path = [...acc, n];
    if (n.id === id) return path;
    const deeper = locChain(n.children ?? [], id, path);
    if (deeper.length > 0) return deeper;
  }
  return [];
}

function useLocations(): [LocationTree[] | null, () => void] {
  const [tree, setTree] = useState<LocationTree[] | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const refresh = useCallback(() => {
    window.clearTimeout(timer.current);
    const attempt = (): void => {
      api
        .locationTree()
        .then(setTree)
        .catch(() => {
          // Nach Kaltstart (docker compose up) ist das Backend oft noch nicht
          // bereit — nicht still lehr anzeigen, sondern automatisch weiter versuchen.
          timer.current = window.setTimeout(attempt, 2000);
        });
    };
    attempt();
  }, []);
  useEffect(() => {
    refresh();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);
  return [tree, refresh];
}

function findLocation(nodes: LocationTree[], id: number): LocationTree | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = findLocation(n.children, id);
    if (hit) return hit;
  }
  return null;
}

function countLocations(node: LocationTree): number {
  return 1 + node.children.reduce((a, c) => a + countLocations(c), 0);
}

function countFurniture(node: LocationTree): number {
  return node.children.reduce((a, c) => a + countFurniture(c), 0);
}

function slotIcon(t: SlotType): string {
  return { shelf: "📚", drawer: "🗄️", box: "🗃️", compartment: "📁" }[t];
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 mt-5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
      {children}
    </h3>
  );
}

// Versionsanzeige aus der API (einzige Quelle: backend/app/__init__.py)
function VersionFooter() {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setVersion(typeof d.version === "string" ? d.version : null))
      .catch(() => {});
  }, []);

  if (!version) return null;
  return (
    <p className="mt-8 pb-2 text-center text-xs text-slate-400 dark:text-slate-500">VaultGrid v{version}</p>
  );
}
