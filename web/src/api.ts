import type { FeedbackEntry, ItemDetail, ItemsResponse, Photo, SyncResult } from '../../shared/types';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const LIST_KEY = 'ah.items';

export const storage = {
  get<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage full or blocked: the app still works without it */
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {}
  },
};

export const loadSavedList = () => storage.get<ItemsResponse>(LIST_KEY);

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && typeof init.body === 'string') headers.set('content-type', 'application/json');
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError(0, 'offline', 'No connection. Check the network and try again.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.code ?? 'error', data?.error ?? `Request failed (${res.status}).`);
  return data as T;
}

export async function fetchItems(): Promise<ItemsResponse> {
  // The server sends an ETag; the browser re-checks it, so an unchanged list is cheap.
  const data = await request<ItemsResponse>('/api/items', { cache: 'no-cache' });
  storage.set(LIST_KEY, data);
  return data;
}

export const fetchItem = (code: string) => request<ItemDetail>(`/api/items/${encodeURIComponent(code)}`);

export function uploadPhoto(code: string, photo: { full: Blob; thumb: Blob; width: number; height: number }) {
  const form = new FormData();
  const ext = (b: Blob) => (b.type === 'image/webp' ? 'webp' : 'jpg');
  form.set('full', photo.full, `full.${ext(photo.full)}`);
  form.set('thumb', photo.thumb, `thumb.${ext(photo.thumb)}`);
  form.set('width', String(photo.width));
  form.set('height', String(photo.height));
  return request<{ photos: Photo[] }>(`/api/items/${encodeURIComponent(code)}/photos`, { method: 'POST', body: form });
}

export const deletePhoto = (id: string) =>
  request<{ photos: Photo[] }>(`/api/photos/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const setCover = (id: string) =>
  request<{ photos: Photo[] }>(`/api/photos/${encodeURIComponent(id)}/cover`, { method: 'POST' });

export const syncNow = () => request<SyncResult>('/api/sync', { method: 'POST' });

export const sendFeedback = (body: { name: string; email: string; kind: string; message: string }) =>
  request<{ ok: true }>('/api/feedback', { method: 'POST', body: JSON.stringify(body) });

export const listFeedback = () => request<{ entries: FeedbackEntry[] }>('/api/feedback');

export const deleteFeedback = (id: number) =>
  request<{ ok: true }>(`/api/feedback/${id}`, { method: 'DELETE' });
