import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { Item, ItemsResponse, Photo, Place, Warehouse } from '../../shared/types';
import { fetchItem, fetchItems, loadSavedList, storage, syncNow } from './api';
import { HexMark, Icon } from './components/bits';
import { Feedback } from './components/Feedback';
import { ItemList } from './components/ItemList';
import { ItemSheet, type Part } from './components/ItemSheet';
import { Splash, wantSplash } from './components/Splash';
import { MessagesDialog } from './components/MessagesDialog';
import { useApp } from './context';
import { LANGS } from './i18n';
import { applyFilter, applySort, buildIndex, counts, search, type Filter, type Sort } from './search';

type Load = { state: 'loading' } | { state: 'ready'; offline?: boolean } | { state: 'failed'; message: string };

const itemFromUrl = () => new URLSearchParams(location.search).get('item');
const atFromUrl = () => new URLSearchParams(location.search).get('at');

/** Warehouse to show: ?wh= in the link, then the last one used on this device. */
const initialScope = () => new URLSearchParams(location.search).get('wh') ?? storage.get<string>('ah.scope') ?? 'all';

export function App() {
  const { t, f, num, ago, lang, setLang, toast, toasts } = useApp();
  const [data, setData] = useState<ItemsResponse | null>(loadSavedList);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('relevance');
  const [scope, setScopeState] = useState<string>(initialScope);
  const [openCode, setOpenCode] = useState<string | null>(itemFromUrl);
  const [openAt, setOpenAt] = useState<string | null>(atFromUrl);
  const [extraPart, setExtraPart] = useState<Part | null>(null);
  const [dialog, setDialog] = useState<'messages' | null>(null);
  const [menu, setMenu] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [splash, setSplash] = useState(wantSplash);
  const endSplash = useCallback(() => setSplash(false), []);
  const searchRef = useRef<HTMLInputElement>(null);
  const deferredQuery = useDeferredValue(query);

  const refresh = useCallback(async () => {
    try {
      setData(await fetchItems());
      setLoad({ state: 'ready' });
    } catch (e) {
      const saved = loadSavedList();
      if (saved) {
        setData(saved);
        setLoad({ state: 'ready', offline: true });
      } else setLoad({ state: 'failed', message: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => {
    refresh();
    // Pick up sheet changes when staff come back to the tab, and every 5 minutes.
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(refresh, 5 * 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [refresh]);

  // "/" jumps to search on a keyboard, like most search tools.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Item links (?item=CODE) from QR codes, shared links and the back button.
  useEffect(() => {
    const onPop = () => {
      setOpenCode(itemFromUrl());
      setOpenAt(atFromUrl());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const lowAt = data?.lowStockAt ?? 5;
  const allItems = data?.items ?? [];
  const warehouses: Warehouse[] = data?.warehouses ?? [];
  const multi = warehouses.length > 1;
  const activeScope = scope !== 'all' && warehouses.some((w) => w.id === scope) ? scope : 'all';
  const items = useMemo(() => (activeScope === 'all' ? allItems : allItems.filter((i) => i.warehouse === activeScope)), [allItems, activeScope]);
  const whName = useCallback((id: string) => t.warehouseNames[id] ?? warehouses.find((w) => w.id === id)?.label ?? id, [t, warehouses]);
  const setScope = (id: string) => {
    setScopeState(id);
    storage.set('ah.scope', id);
  };
  const partCount = useMemo(() => new Set(items.map((i) => i.code)).size, [items]);
  const index = useMemo(() => buildIndex(items), [items]);
  const result = useMemo(() => search(index, deferredQuery), [index, deferredQuery]);
  const found = result.items;
  const tally = useMemo(() => counts(found, lowAt), [found, lowAt]);
  const shown = useMemo(() => applySort(applyFilter(found, filter, lowAt), sort), [found, filter, lowAt, sort]);
  const words = result.highlight;

  // A part can be in several warehouses: the sheet shows all of them,
  // starting with the one the row was opened from.
  const openPart = useMemo<Part | null>(() => {
    if (!openCode) return null;
    const entries = allItems.filter((i) => i.code === openCode);
    if (!entries.length) return extraPart?.code === openCode ? extraPart : null;
    const order = (id: string) => (id === openAt ? -1 : warehouses.findIndex((w) => w.id === id));
    const places: Place[] = entries
      .map((i) => ({ warehouse: i.warehouse, location: i.location, stock: i.stock }))
      .sort((a, b) => order(a.warehouse) - order(b.warehouse));
    const named = entries.find((i) => i.ref) ?? entries[0];
    return { code: openCode, name: named.name, ref: named.ref, places };
  }, [openCode, openAt, allItems, warehouses, extraPart]);

  // A QR code can point at a code the list doesn't have (e.g. removed from the sheet).
  useEffect(() => {
    if (!openCode || load.state !== 'ready' || allItems.some((i) => i.code === openCode) || extraPart?.code === openCode) return;
    fetchItem(openCode)
      .then((d) => setExtraPart({ code: d.code, name: d.name, ref: d.ref, places: d.places }))
      .catch(() => {
        setQuery(openCode);
        setOpenCode(null);
        history.replaceState(null, '', location.pathname);
      });
  }, [openCode, load.state, allItems, extraPart]);

  const open = (code: string, at?: string, replace = false) => {
    setOpenCode(code);
    setOpenAt(at ?? null);
    const atParam = at && multi ? `&at=${encodeURIComponent(at)}` : '';
    const url = `?item=${encodeURIComponent(code)}${atParam}`;
    // "pushed" marks entries this app added, so closing knows whether Back is safe.
    // Moving to the next part replaces the entry, so Back still closes the sheet.
    if (replace) history.replaceState({ item: code, pushed: !!history.state?.pushed }, '', url);
    else history.pushState({ item: code, pushed: true }, '', url);
  };

  // For photographing parts one after another: the next part in the list as
  // currently filtered and sorted that still has no photo.
  const nextWithoutPhoto = useMemo(() => {
    if (!openCode) return null;
    const start = shown.findIndex((i) => i.code === openCode);
    const after = [...shown.slice(start + 1), ...shown.slice(0, Math.max(0, start))];
    return after.find((i) => i.code !== openCode && !i.photoCount) ?? null;
  }, [openCode, shown]);
  const close = () => {
    if (history.state?.pushed) history.back();
    else {
      history.replaceState(null, '', location.pathname);
      setOpenCode(null);
    }
  };

  const onPhotosChanged = (code: string, photos: Photo[]) => {
    const cover = photos.find((p) => p.isCover)?.thumb ?? null;
    setData((d) => d && { ...d, items: d.items.map((i) => (i.code === code ? { ...i, photoCount: photos.length, cover } : i)) });
  };

  async function runSync() {
    setMenu(false);
    setSyncing(true);
    try {
      const r = await syncNow();
      for (const fail of r.failed) toast(f(t.whFailed, { wh: whName(fail.warehouse) }), 'error');
      toast(r.changed ? f(t.syncedChanged, { n: r.written + r.deactivated }) : t.synced);
      await refresh();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSyncing(false);
    }
  }

  const filters: { id: Filter; label: string; n: number }[] = [
    { id: 'all', label: t.all, n: tally.all },
    { id: 'in', label: t.inStock, n: tally.in },
    { id: 'low', label: t.lowStock, n: tally.low },
    { id: 'out', label: t.outOfStock, n: tally.out },
    { id: 'nophoto', label: t.noPhoto, n: tally.nophoto },
  ];

  return (
    <>
      <a className="skip" href="#search">
        {t.searchLabel}
      </a>
      <header className="band">
        <div className="band-top wrap">
          <a className="brand" href="./" aria-label={`${t.brand}, ${t.store}`}>
            <img src="/mark-white.png" alt="" width={34} height={34} />
            <span className="brand-name">{t.brand}</span>
            <span className="brand-store">{t.store}</span>
          </a>
          <nav className="langs" aria-label={t.language}>
            {LANGS.map((l) => (
              <button key={l.id} type="button" lang={l.id} className={`lang${l.id === lang ? ' is-on' : ''}`} aria-pressed={l.id === lang} onClick={() => setLang(l.id)} title={l.name} aria-label={l.name}>
                <span className="lang-long">{l.label}</span>
                <span className="lang-short" aria-hidden="true">
                  {l.short}
                </span>
              </button>
            ))}
          </nav>
        </div>
        <div className="hero wrap">
          <div className="hero-copy">
            <h1 className="find">{t.findPart}</h1>
            <p id="search-hint" className="lede">
              {multi && activeScope === 'all'
                ? f(t.lede, { n: num(partCount), w: num(warehouses.length) })
                : multi
                  ? f(t.ledeOne, { n: num(partCount), wh: whName(activeScope) })
                  : f(t.searchHint, { n: num(partCount) })}
            </p>
            <form className="search" role="search" onSubmit={(e) => (e.preventDefault(), searchRef.current?.blur())}>
              <Icon name="search" />
              <input
                ref={searchRef}
                id="search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                aria-label={t.searchLabel}
                aria-describedby="search-hint"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                enterKeyHint="search"
              />
              {query ? (
                <button type="button" className="search-clear" onClick={() => (setQuery(''), searchRef.current?.focus())} aria-label={t.clearSearch}>
                  <Icon name="close" />
                </button>
              ) : (
                <kbd className="search-key" aria-hidden="true">
                  /
                </kbd>
              )}
            </form>
            {multi && (
              <div className="scopes" role="group" aria-label={t.warehouse}>
                {[{ id: 'all', label: t.allWarehouses }, ...warehouses.map((w) => ({ id: w.id, label: whName(w.id) }))].map((w) => (
                  <button key={w.id} type="button" className={`scope${activeScope === w.id ? ' is-on' : ''}`} aria-pressed={activeScope === w.id} onClick={() => setScope(w.id)}>
                    {w.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* What the store sells, standing on the edge of the band. Decorative. */}
          <div className="shelf" aria-hidden="true">
            <img className="shelf-helmet" src="/hero/blast-helmet.webp" alt="" width={462} height={520} />
            <img className="shelf-pot" src="/hero/blast-pot.webp" alt="" width={296} height={520} />
            <img className="shelf-pump" src="/hero/airless-pump.webp" alt="" width={330} height={520} />
          </div>
        </div>
      </header>

      <main className="wrap main">
        <div className="toolbar">
          <div className="filters" role="group" aria-label={t.filterLabel}>
            {filters.map((x) => (
              <button key={x.id} type="button" className={`filter${filter === x.id ? ' is-on' : ''}${x.id === 'out' ? ' filter-out' : ''}${x.id === 'low' ? ' filter-low' : ''}`} aria-pressed={filter === x.id} onClick={() => setFilter(x.id)}>
                <span>{x.label}</span>
                <span className="filter-n">{num(x.n)}</span>
              </button>
            ))}
          </div>
          <div className="tools">
            <label className="sort">
              <span>{t.sortBy}</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="relevance">{t.sortRelevance}</option>
                <option value="code">{t.sortCode}</option>
                <option value="name">{t.sortName}</option>
                <option value="bin">{t.sortBin}</option>
                <option value="stockHigh">{t.sortStockHigh}</option>
                <option value="stockLow">{t.sortStockLow}</option>
              </select>
              <Icon name="chevron" />
            </label>
            <div className="staff">
              <button type="button" className="text-btn" aria-expanded={menu} aria-controls="staff-menu" onClick={() => setMenu(!menu)}>
                {t.menu} <Icon name="chevron" />
              </button>
              {menu && (
                    <div id="staff-menu" className="menu" role="menu" onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}>
                      <button type="button" role="menuitem" onClick={runSync} disabled={syncing}>
                        <Icon name="sync" /> {syncing ? t.syncing : t.syncNow}
                      </button>
                      <button type="button" role="menuitem" onClick={() => (setMenu(false), setDialog('messages'))}>
                        <Icon name="mail" /> {t.messages}
                      </button>
                    </div>
              )}
            </div>
          </div>
        </div>

        <p className="status" aria-live="polite">
          {load.state === 'ready' && load.offline ? t.savedCopy : data ? f(t.updated, { time: ago(data.lastSync) }) : ''}
          {data && (query || filter !== 'all') && <span className="status-count">{f(t.shown, { shown: num(shown.length), total: num(items.length) })}</span>}
        </p>

        {result.corrected && shown.length > 0 && (
          <p className="corrected" role="status">
            {f(t.closeMatches, { q: deferredQuery.trim(), words: result.corrected.slice(0, 3).join(', ') })}
          </p>
        )}

        {load.state === 'loading' && !data ? (
          <div className="state" role="status">
            <HexMark className="state-hex spin" />
            <p>{t.loading}</p>
          </div>
        ) : load.state === 'failed' && !data ? (
          <div className="state" role="alert">
            <p>{t.loadFailed}</p>
            <p className="muted small">{load.message}</p>
            <button type="button" className="btn btn-primary" onClick={() => (setLoad({ state: 'loading' }), refresh())}>
              {t.tryAgain}
            </button>
          </div>
        ) : shown.length === 0 ? (
          <div className="state">
            <p>{deferredQuery ? f(t.emptySearch, { q: deferredQuery }) : t.emptyFilter}</p>
            <button type="button" className="btn" onClick={() => (setQuery(''), setFilter('all'), searchRef.current?.focus())}>
              {t.showAll}
            </button>
          </div>
        ) : (
          <ItemList items={shown} words={words} lowAt={lowAt} sort={sort} onSort={setSort} onOpen={open} tagOf={multi && activeScope === 'all' ? (id) => warehouses.find((w) => w.id === id)?.short ?? id : undefined} whName={whName} />
        )}

        <Feedback />
      </main>

      <footer className="foot">
        <div className="wrap foot-in">
          <p className="foot-name">Al Humaidi Est.</p>
          <p>{t.address}</p>
          <ul className="foot-links" dir="ltr">
            <li>
              <a href="tel:+96638173265">+966 3 817 3265</a>
            </li>
            <li>
              <a href="mailto:info@alhumaidiest.com">info@alhumaidiest.com</a>
            </li>
            <li>
              <a href="https://alhumaidiest.com">alhumaidiest.com</a>
            </li>
          </ul>
        </div>
      </footer>

      <ItemSheet part={openPart} lowAt={lowAt} whName={multi ? whName : undefined} onClose={close} onPhotosChanged={onPhotosChanged}
        onNextWithoutPhoto={nextWithoutPhoto ? () => open(nextWithoutPhoto.code, nextWithoutPhoto.warehouse, true) : undefined}
      />
      <MessagesDialog open={dialog === 'messages'} onClose={() => setDialog(null)} />

      {splash && <Splash ready={load.state !== 'loading'} onDone={endSplash} />}

      <div className="toasts" aria-live="polite">
        {toasts.map((x) => (
          <p key={x.id} className={`toast toast-${x.tone}`} role={x.tone === 'error' ? 'alert' : 'status'}>
            {x.text}
          </p>
        ))}
      </div>
    </>
  );
}
