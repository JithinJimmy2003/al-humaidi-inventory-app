// Browser stand-in for the Worker API, used only to make a clickable preview
// of the real React app without Cloudflare. Data lives in memory on the page.
import type { Item, ItemsResponse, Photo } from '../../shared/types';

declare const DEMO_DATA: ItemsResponse;
declare const DEMO_PHOTOS: Record<string, string>; // code -> image data URI

const data: ItemsResponse = { ...DEMO_DATA, lastSync: new Date(Date.now() - 4 * 60_000).toISOString() };
const photos = new Map<string, Photo[]>();
const feedback: { id: number; name: string | null; email: string | null; kind: 'suggestion' | 'bug' | 'other'; message: string; createdAt: string }[] = [];
let nextId = 1;

// Staff accounts, in memory. Starts empty, so the preview begins with first-time setup.
interface DemoStaff { id: string; username: string; name: string; role: 'admin' | 'staff'; password: string; active: boolean; version: number; mustChange: boolean; createdAt: string; lastLoginAt: string | null }
const staffList: DemoStaff[] = [];
const activeCount = () => staffList.filter((s) => s.active).length;
const member = (s: DemoStaff) => ({ id: s.id, username: s.username, name: s.name, role: s.role, active: s.active, createdAt: s.createdAt, lastLoginAt: s.lastLoginAt });
const members = () => staffList.map(member);
const sessionFor = (s: DemoStaff) => ({ token: `demo:${s.id}:${s.version}`, name: s.name, role: s.role, username: s.username, expiresAt: Date.now() + 86_400_000, mustChange: s.mustChange });
function whoIs(init?: RequestInit): { id: string | null; name: string; role: string } | null {
  const token = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '') ?? '';
  const [, id, version, name] = token.split(':');
  if (id === 'shared') return activeCount() ? null : { id: null, name: decodeURIComponent(name ?? ''), role: 'admin' };
  const s = staffList.find((x) => x.id === id);
  return s && s.active && String(s.version) === version ? { id: s.id, name: s.name, role: s.role } : null;
}

for (const [code, src] of Object.entries(DEMO_PHOTOS)) {
  photos.set(code, [{ id: `seed-${code}`, thumb: src, full: src, width: 600, height: 800, isCover: true, uploadedBy: 'Jithin', createdAt: new Date().toISOString() }]);
}
const refreshCounts = () => {
  for (const i of data.items as Item[]) {
    const list = photos.get(i.code) ?? [];
    i.photoCount = list.length;
    i.cover = list.find((p) => p.isCover)?.thumb ?? null;
  }
};
refreshCounts();

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (status: number, code: string, error: string) => ok({ code, error }, status);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api(method: string, path: string, init?: RequestInit): Promise<Response> {
  await wait(120);
  const user = whoIs(init);
  const staff = true; // no sign-in: everyone can change photos
  let m: RegExpMatchArray | null;
  if (method === 'GET' && path === '/api/items') return ok(data);
  if (method === 'GET' && (m = path.match(/^\/api\/items\/([^/]+)$/))) {
    const code = decodeURIComponent(m[1]);
    const rows = data.items.filter((i) => i.code === code);
    if (!rows.length) return fail(404, 'item_not_found', `No item with code ${code}.`);
    const named = rows.find((r) => r.ref) ?? rows[0];
    return ok({ code, name: named.name, ref: named.ref, places: rows.map((r) => ({ warehouse: r.warehouse, location: r.location, stock: r.stock })), photos: photos.get(code) ?? [] });
  }
  if (method === 'GET' && path === '/api/auth-status') return ok({ accounts: activeCount() > 0 });
  if (method === 'POST' && path === '/api/session') {
    const body = JSON.parse(String(init?.body ?? '{}'));
    if (!activeCount()) {
      if (body.password !== 'demo') return fail(401, 'wrong_password', "That password isn't right. In this preview it is: demo");
      return ok({ token: `demo:shared:0:${encodeURIComponent(body.username)}`, name: body.username, role: 'admin', username: null, expiresAt: Date.now() + 86_400_000, mustChange: false });
    }
    const s = staffList.find((x) => x.active && x.username === String(body.username).trim().toLowerCase());
    if (!s || s.password !== body.password) return fail(401, 'wrong_password', 'Wrong username or password.');
    s.lastLoginAt = new Date().toISOString();
    return ok(sessionFor(s));
  }
  if (method === 'GET' && path === '/api/session') return user ? ok(user) : fail(401, 'signed_out', 'Sign in as staff to do this.');
  if (method === 'POST' && path === '/api/session/password') {
    const s = staffList.find((x) => x.id === user?.id);
    const b = JSON.parse(String(init?.body ?? '{}'));
    if (!s) return fail(400, 'no_account', 'Create your own account first.');
    if (s.password !== b.current) return fail(400, 'wrong_password', "Your current password isn't right.");
    if (String(b.next).length < 8) return fail(400, 'invalid', 'next: Use at least 8 characters');
    s.password = b.next;
    s.version++;
    s.mustChange = false;
    return ok(sessionFor(s));
  }
  if (path.startsWith('/api/staff')) {
    if (!user) return fail(401, 'signed_out', 'Sign in as staff to do this.');
    if (user.role !== 'admin') return fail(403, 'admins_only', 'Only an admin can do this.');
    const b = init?.body ? JSON.parse(String(init.body)) : {};
    if (method === 'GET') return ok({ staff: members() });
    if (method === 'POST' && path === '/api/staff') {
      const first = activeCount() === 0;
      const username = String(b.username).trim().toLowerCase();
      if (first && b.role !== 'admin') return fail(400, 'first_admin', 'The first account must be an admin.');
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) return fail(400, 'invalid', 'username: Use 3–30 letters, digits, dots, dashes or underscores');
      if (String(b.password).length < 8) return fail(400, 'invalid', 'password: Use at least 8 characters');
      if (staffList.some((x) => x.username === username)) return fail(409, 'username_taken', `The username ${username} is already used.`);
      staffList.push({ id: `s${nextId++}`, username, name: b.name, role: b.role, password: b.password, active: true, version: 1, mustChange: !first, createdAt: new Date().toISOString(), lastLoginAt: null });
      return ok({ staff: members(), firstAccount: first }, 201);
    }
    const m2 = path.match(/^\/api\/staff\/([^/]+)(\/password)?$/);
    const s = staffList.find((x) => x.id === decodeURIComponent(m2?.[1] ?? ''));
    if (!s) return fail(404, 'staff_not_found', 'That account no longer exists.');
    if (m2?.[2]) {
      if (String(b.password).length < 8) return fail(400, 'invalid', 'password: Use at least 8 characters');
      s.password = b.password;
      s.mustChange = true;
      s.version++;
      return ok({ staff: members() });
    }
    const admins = staffList.filter((x) => x.active && x.role === 'admin').length;
    if (s.role === 'admin' && s.active && (b.role === 'staff' || b.active === false) && admins <= 1) return fail(409, 'last_admin', 'Keep at least one active admin, or nobody can manage staff.');
    if (b.role && b.role !== s.role) (s.role = b.role), s.version++;
    if (typeof b.active === 'boolean' && b.active !== s.active) (s.active = b.active), s.version++;
    return ok({ staff: members() });
  }
  if (!staff && method !== 'POST') return fail(401, 'signed_out', 'Sign in as staff to do this.');
  if (method === 'POST' && (m = path.match(/^\/api\/items\/([^/]+)\/photos$/))) {
    if (!staff) return fail(401, 'signed_out', 'Sign in as staff to do this.');
    const code = decodeURIComponent(m[1]);
    const form = init?.body as FormData;
    const full = URL.createObjectURL(form.get('full') as Blob);
    const thumb = URL.createObjectURL(form.get('thumb') as Blob);
    const list = photos.get(code) ?? [];
    list.push({ id: `p${nextId++}`, full, thumb, width: Number(form.get('width')), height: Number(form.get('height')), isCover: list.length === 0, uploadedBy: '', createdAt: new Date().toISOString() });
    photos.set(code, list);
    refreshCounts();
    return ok({ photos: list }, 201);
  }
  if ((m = path.match(/^\/api\/photos\/([^/]+)(\/cover)?$/))) {
    if (!staff) return fail(401, 'signed_out', 'Sign in as staff to do this.');
    const id = decodeURIComponent(m[1]);
    for (const [code, list] of photos) {
      const at = list.findIndex((p) => p.id === id);
      if (at < 0) continue;
      if (m[2]) list.forEach((p) => (p.isCover = p.id === id));
      else {
        const [gone] = list.splice(at, 1);
        if (gone.isCover && list[0]) list[0].isCover = true;
      }
      list.sort((a, b) => Number(b.isCover) - Number(a.isCover));
      refreshCounts();
      return ok({ photos: list });
    }
    return fail(404, 'photo_not_found', 'That photo was already deleted.');
  }
  if (method === 'POST' && path === '/api/sync') {
    if (!staff) return fail(401, 'signed_out', 'Sign in as staff to do this.');
    data.lastSync = new Date().toISOString();
    return ok({ changed: false, items: data.items.length, written: 0, deactivated: 0, failed: [] });
  }
  if (method === 'POST' && path === '/api/feedback') {
    const b = JSON.parse(String(init?.body ?? '{}'));
    if (!b.message || b.message.trim().length < 3) return fail(400, 'invalid', 'message: Write a few words');
    feedback.unshift({ id: nextId++, name: b.name || null, email: b.email || null, kind: b.kind, message: b.message, createdAt: new Date().toISOString() });
    return ok({ ok: true }, 201);
  }
  if (method === 'GET' && path === '/api/feedback') return ok({ entries: feedback });
  if (method === 'DELETE' && (m = path.match(/^\/api\/feedback\/(\d+)$/))) {
    const i = feedback.findIndex((f) => f.id === Number(m![1]));
    if (i >= 0) feedback.splice(i, 1);
    return ok({ ok: true });
  }
  return fail(404, 'not_found', 'Not found.');
}

const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const path = url.startsWith('/') ? url : new URL(url, location.href).pathname;
  if (path.startsWith('/api/')) return api((init?.method ?? 'GET').toUpperCase(), path.split('?')[0], init);
  return realFetch(input, init);
};

// The preview frame may refuse history changes and dialogs; keep the app working.
for (const k of ['pushState', 'replaceState'] as const) {
  const orig = history[k].bind(history);
  history[k] = (...args: Parameters<History['pushState']>) => {
    try {
      orig(...args);
    } catch {}
  };
}
window.confirm = () => true;

// In the preview, show the first-visit splash on every load so it can be seen.
try {
  localStorage.removeItem('ah.splashSeen');
  localStorage.removeItem('ah.items');
} catch {}
