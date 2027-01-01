import type {
  BackupConfig,
  BackupRunResult,
  DashboardResult,
  Furniture,
  ImportResult,
  Item,
  ItemBrief,
  ItemEvent,
  ItemImage,
  Location,
  LocationTree,
  SearchPlacesResult,
  SearchResult,
  SearchAllResult,
  Slot,
  Tag,
} from "./types";

const BASE = "/api/v1";

// Kleiner In-Memory-Cache für GETs: Tab-Wechsel und Zurück-Navigieren
// laden innerhalb von CACHE_TTL_MS sofort aus dem Cache statt neue
// Runden zum Pi zu drehen. Jeder Schreibvorgang invalidiert alles.
const _cache = new Map<string, { at: number; data: unknown }>();
const CACHE_TTL_MS = 4000;
// Laeuft bei jedem Write: GETs, die schon liefen und NACH dem Write
// antworten, duerfen ihren (dann veralteten) Response nicht mehr cachen.
let _gen = 0;

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const method = options?.method ?? "GET";
  const gen = _gen;
  if (method !== "GET") {
    _cache.clear();
    _gen++;
  }
  const key = `${method} ${path}`;
  if (method === "GET") {
    const hit = _cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data as T;
  }
  const res = await fetch(`${BASE}${path}`, options);
  if (!res.ok) {
    let detail = `Fehler ${res.status}`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") detail = body.detail;
      else if (Array.isArray(body.detail)) detail = body.detail.map((d: any) => d.msg).join(", ");
    } catch {
      /* HTML-Fehlerseite etc. */
    }
    throw new Error(detail);
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json()) as T;
  if (method === "GET" && gen === _gen) _cache.set(key, { at: Date.now(), data });
  return data;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  // Locations
  locationTree: () => request<LocationTree[]>("/locations/tree"),
  locations: () => request<Location[]>("/locations"),
  createLocation: (p: { name: string; parent_id: number | null }) =>
    request<Location>("/locations", jsonInit("POST", p)),
  updateLocation: (id: number, p: Partial<Pick<Location, "name" | "parent_id">>) =>
    request<Location>(`/locations/${id}`, jsonInit("PATCH", p)),
  deleteLocation: (id: number) => request<void>(`/locations/${id}`, { method: "DELETE" }),

  // Furniture
  furniture: (locationId?: number) =>
    request<Furniture[]>(`/furniture${locationId != null ? `?location_id=${locationId}` : ""}`),
  getFurniture: (id: number) => request<Furniture>(`/furniture/${id}`),
  createFurniture: (p: Partial<Furniture> & { location_id: number; name: string }) =>
    request<Furniture>("/furniture", jsonInit("POST", p)),
  updateFurniture: (
    id: number,
    p: Partial<Pick<Furniture, "name" | "notes" | "grid_rows" | "grid_cols" | "location_id">>
  ) => request<Furniture>(`/furniture/${id}`, jsonInit("PATCH", p)),
  deleteFurniture: (id: number) => request<void>(`/furniture/${id}`, { method: "DELETE" }),

  // Slots
  slots: (furnitureId: number) => request<Slot[]>(`/slots?furniture_id=${furnitureId}`),
  getSlot: (id: number) => request<Slot>(`/slots/${id}`),
  slotPath: (id: number) => request<string[]>(`/slots/${id}/path`),
  childSlots: (parentSlotId: number) =>
    request<Slot[]>(`/slots?parent_slot_id=${parentSlotId}`),
  createSlot: (p: Partial<Slot> & { furniture_id: number; name: string }) =>
    request<Slot>("/slots", jsonInit("POST", p)),
  updateSlot: (
    id: number,
    p: Partial<Pick<Slot, "name" | "slot_type" | "code" | "row_index" | "col_index">>
  ) => request<Slot>(`/slots/${id}`, jsonInit("PATCH", p)),
  deleteSlot: (id: number) => request<void>(`/slots/${id}`, { method: "DELETE" }),

  // Items
  items: (params: { slot_id?: number; location_id?: number; furniture_id?: number }) => {
    const qs = Object.entries(params)
      .map(([k, v]) => `${k}=${v}`)
      .join("&");
    return request<Item[]>(`/items${qs ? `?${qs}` : ""}`);
  },
  getItem: (id: number) => request<Item>(`/items/${id}`),
  lentItems: () => request<ItemBrief[]>(`/items/lent`),
  createItem: (p: {
    name: string;
    code?: string | null;
    quantity: number;
    notes?: string | null;
    location_id?: number | null;
    slot_id?: number | null;
    furniture_id?: number | null;
    tags: string[];
    attributes?: { key: string; value: string }[];
    purchase_date?: string | null;
    order_number?: string | null;
    purchase_location?: string | null;
    warranty_months?: number | null;
  }) => request<Item>("/items", jsonInit("POST", p)),
  updateItem: (id: number, p: Record<string, unknown>) =>
    request<Item>(`/items/${id}`, jsonInit("PATCH", p)),
  deleteItem: (id: number) => request<void>(`/items/${id}`, { method: "DELETE" }),
  duplicateItem: (id: number, count: number, deleteSource = false) =>
    request<Item[]>(`/items/${id}/duplicate`, jsonInit("POST", { count, delete_source: deleteSource })),
  // Bisher genutzte Attribut-Schluessel (Autovervollstaendigung im Attribut-Formular)
  attributeKeys: () => request<string[]>("/items/attributes/keys"),
  // Verlauf (Audit-Log) eines Items — neuestes Ereignis zuerst
  itemEvents: (id: number) => request<ItemEvent[]>(`/items/${id}/events`),

  // Tags
  tags: () => request<Tag[]>("/tags"),
  createTag: (name: string) => request<Tag>("/tags", jsonInit("POST", { name })),
  updateTag: (id: number, name: string) => request<Tag>(`/tags/${id}`, jsonInit("PATCH", { name })),
  deleteTag: (id: number) => request<void>(`/tags/${id}`, { method: "DELETE" }),

  // Suche
  search: (q: string, tag?: string, signal?: AbortSignal) =>
    request<SearchResult>(
      `/search?q=${encodeURIComponent(q)}${tag ? `&tag=${encodeURIComponent(tag)}` : ""}`,
      signal ? { signal } : undefined
    ),
  searchPlaces: (q: string, tag?: string, signal?: AbortSignal) =>
    request<SearchPlacesResult>(
      `/search/places?q=${encodeURIComponent(q)}${tag ? `&tag=${encodeURIComponent(tag)}` : ""}`,
      signal ? { signal } : undefined
    ),
  // Kombinierte Suche: Items + Lagerorte in einem Request (ein Roundtrip,
  // ein gemeinsamer Backend-Index)
  searchAll: (q: string, tag?: string, signal?: AbortSignal) =>
    request<SearchAllResult>(
      `/search/all?q=${encodeURIComponent(q)}${tag ? `&tag=${encodeURIComponent(tag)}` : ""}`,
      signal ? { signal } : undefined
    ),

  // Bilder
  uploadImages: (itemId: number, files: File[]) => {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    return request<ItemImage[]>(`/images/upload/${itemId}`, { method: "POST", body: form });
  },
  deleteImage: (id: number) => request<void>(`/images/${id}`, { method: "DELETE" }),
  rotateImage: (id: number) => request<ItemImage>(`/images/${id}/rotate`, { method: "POST" }),

  // Sicherung: JSON-Export und Restore (Voll-Ersatz des Inventars!)
  exportJson: () => request<Record<string, unknown>>("/export/json"),
  importJson: (data: unknown) => request<ImportResult>("/import/json", jsonInit("POST", data)),

  // Dashboard: Uebersicht ueber Garantie, Verleih, Neu-Erfassungen, fehlende Fotos
  dashboard: () => request<DashboardResult>("/dashboard"),

  // NAS-Auto-Backup: Konfiguration lesen/aendern + manueller Lauf
  backupConfig: () => request<BackupConfig>("/backup/config"),
  updateBackupConfig: (body: {
    enabled?: boolean;
    interval_hours?: number;
    keep?: number;
    subfolder?: string;
  }) => request<BackupConfig>("/backup/config", { method: "PATCH", body: JSON.stringify(body) }),
  runBackup: () => request<BackupRunResult>("/backup/run", { method: "POST" }),
};
