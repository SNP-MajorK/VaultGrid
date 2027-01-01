export interface Location {
  id: number;
  name: string;
  parent_id: number | null;
}

export interface LocationTree extends Location {
  children: LocationTree[];
}

export interface Furniture {
  id: number;
  location_id: number;
  name: string;
  grid_rows: number | null;
  grid_cols: number | null;
  notes: string | null;
  slot_count: number;
  item_count: number;
}

export type SlotType = "shelf" | "drawer" | "box" | "compartment";

export interface Slot {
  id: number;
  furniture_id: number;
  parent_slot_id: number | null;
  name: string;
  slot_type: SlotType;
  code: string | null;
  row_index: number | null;
  col_index: number | null;
  item_count: number;
  child_count: number;
}

export interface ItemImage {
  id: number;
  item_id: number;
  sort_order: number;
  url: string;
  thumb_url: string;
}

export interface ItemAttribute {
  id: number;
  key: string;
  value: string;
}

/** Ein Eintrag im Item-Verlauf (Audit-Log) — Timeline auf der Item-Seite. */
export interface ItemEvent {
  id: number;
  item_id: number;
  event_type: "created" | "updated" | "moved" | "lent" | "returned" | "duplicated";
  payload: Record<string, unknown> | null;
  created_at: string;
}

/** Ergebnis eines JSON-Imports (Voll-Ersatz): wie viele Datensätze wurden wiederhergestellt. */
export interface ImportResult {
  locations: number;
  furniture: number;
  slots: number;
  tags: number;
  items: number;
  images: number;
  skipped_images: number;
  pre_restore_backup: string;
}

/** Ein Item im Dashboard — Verweis auf die Item-Seite plus Kontext. */
export interface DashboardEntry {
  id: number;
  name: string;
  path: string;
  thumb_url: string | null;
  /** Nur Garantie-Karten: Ablaufdatum (ISO). */
  expires?: string | null;
  /** Nur Verleih-Karte: an wen / wohin. */
  lent_to?: string | null;
  lent_where?: string | null;
  /** Nur "zuletzt erfasst": Erfassungszeitpunkt (ISO). */
  created_at?: string | null;
}

/** Antwort von GET /dashboard — vier Karten. */
export interface DashboardResult {
  warranty_expired: DashboardEntry[];
  warranty_soon: DashboardEntry[];
  lent: DashboardEntry[];
  recent: DashboardEntry[];
  no_photo_count: number;
  no_photo_items: DashboardEntry[];
}

/** NAS-Auto-Backup-Konfiguration (GET/PATCH /backup/config). */
export interface BackupConfig {
  enabled: boolean;
  interval_hours: number;
  keep: number;
  subfolder: string;
  last_run_at: string | null;
  last_status: string; // "none" | "ok" | "error"
  last_error: string | null;
  target_dir: string;
  target_ok: boolean;
}

/** Ergebnis eines Backup-Laufs (POST /backup/run). */
export interface BackupRunResult {
  status: string; // "ok" | "error"
  json?: string;
  uploads?: string;
  removed?: number;
  at?: string;
  error?: string;
}

export interface Item {
  id: number;
  name: string;
  code: string | null;
  quantity: number;
  notes: string | null;
  location_id: number | null;
  slot_id: number | null;
  furniture_id?: number | null;
  created_at: string;
  updated_at: string;
  lent_to: string | null;
  lent_where: string | null;
  lent_at: string | null;
  purchase_date: string | null;
  order_number: string | null;
  purchase_location: string | null;
  warranty_months: number | null;
  warranty_expires: string | null;
  tags: string[];
  attributes: ItemAttribute[];
  path: string[];
  path_str: string;
  /** Pfad-Segmente mit Typ+ID — klickbar in der Item-Seite (Optional:_altere Backends). */
  path_targets?: { kind: "l" | "f" | "s"; id: number; name: string }[];
  images: ItemImage[];
}

export interface ItemBrief {
  id: number;
  name: string;
  code: string | null;
  quantity: number;
  tags: string[];
  path_str: string;
  thumb_url: string | null;
  lent_to: string | null;
  lent_where: string | null;
  lent_at: string | null;
}

export interface SearchResult {
  query: string;
  count: number;
  results: ItemBrief[];
}

export interface PlaceHit {
  kind: "s" | "f" | "l";
  id: number;
  name: string;
  path_str: string;
  item_count: number;
  names: string[];
}

export interface SearchPlacesResult {
  query: string;
  count: number;
  results: PlaceHit[];
}

export interface SearchAllResult {
  query: string;
  items: SearchResult;
  places: SearchPlacesResult;
}

export interface Tag {
  id: number;
  name: string;
  item_count: number;
}

export const SLOT_TYPE_LABEL: Record<SlotType, string> = {
  shelf: "Boden",
  drawer: "Schublade",
  box: "Karton",
  compartment: "Fach",
};
