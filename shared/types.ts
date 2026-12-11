// Shapes shared by the Worker (worker/) and the React app (web/).

export interface Warehouse {
  id: string;
  /** Full name, e.g. "Abuman warehouse 212". */
  label: string;
  /** Short tag shown on rows, e.g. "212". */
  short: string;
}

/** One row of one warehouse's sheet. The same code can appear in several warehouses. */
export interface Item {
  warehouse: string;
  code: string;
  name: string;
  /** Maker's part number, taken from "(12036) Dead Man Handle Button". */
  ref: string | null;
  /** Bin or rack location. null when the sheet has none. */
  location: string | null;
  stock: number;
  photoCount: number;
  /** Thumbnail URL of the main photo. */
  cover: string | null;
}

export interface Photo {
  id: string;
  thumb: string;
  full: string;
  width: number;
  height: number;
  isCover: boolean;
  uploadedBy: string;
  createdAt: string;
}

/** Where a part is kept in one warehouse. */
export interface Place {
  warehouse: string;
  location: string | null;
  stock: number;
}

export interface ItemDetail {
  code: string;
  name: string;
  ref: string | null;
  places: Place[];
  photos: Photo[];
}

export interface ItemsResponse {
  items: Item[];
  warehouses: Warehouse[];
  lowStockAt: number;
  lastSync: string | null;
  version: string;
}

export interface FeedbackEntry {
  id: number;
  name: string | null;
  email: string | null;
  kind: 'suggestion' | 'bug' | 'other';
  message: string;
  createdAt: string;
}

export interface SyncResult {
  changed: boolean;
  items: number;
  written: number;
  deactivated: number;
  /** Warehouses whose sheet could not be read; the others still synced. */
  failed: { warehouse: string; error: string }[];
}

export interface ApiError {
  error: string;
  code: string;
}

export const LIMITS = {
  photosPerItem: 12,
  fullMaxBytes: 1536 * 1024,
  thumbMaxBytes: 300 * 1024,
  fullMaxEdge: 1280,
  thumbMaxEdge: 360,
} as const;
