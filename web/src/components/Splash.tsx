import { useEffect, useState } from 'react';
import { storage } from '../api';
import { useApp } from '../context';

const SEEN = 'ah.splashSeen';
const MIN_MS = 900; // long enough for the mark to draw in
const MAX_MS = 1600; // never holds anyone up longer than this

/** Whether to show the splash: only on a device's first visit, when no list is saved yet. */
export const wantSplash = () => !storage.get(SEEN) && !storage.get('ah.items');

/**
 * Brand splash for the first visit. It covers the first load of the stock
 * list, leaves once the list is ready (or after MAX_MS), and a tap skips it.
 */
export function Splash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const { t } = useApp();
  const [start] = useState(() => Date.now());
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    storage.set(SEEN, true);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wait = reduced ? 0 : ready ? Math.max(0, MIN_MS - (Date.now() - start)) : MAX_MS - (Date.now() - start);
    const id = setTimeout(() => setLeaving(true), Math.max(0, wait));
    return () => clearTimeout(id);
  }, [ready, start]);

  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(onDone, 350);
    return () => clearTimeout(id);
  }, [leaving, onDone]);

  return (
    <div className={`splash${leaving ? ' is-leaving' : ''}`} onClick={() => setLeaving(true)} role="presentation">
      <div className="splash-mark">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <path className="splash-hex" d="M60 6 106.8 33v54L60 114 13.2 87V33Z" pathLength={1} />
        </svg>
        <img src="/mark-white.png" alt="" width={64} height={64} />
      </div>
      <p className="splash-name">{t.brand}</p>
      <p className="splash-store">{t.store}</p>
    </div>
  );
}
