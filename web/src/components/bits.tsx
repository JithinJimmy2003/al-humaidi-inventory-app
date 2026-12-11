import { highlight, stockState } from '../search';
import { useApp } from '../context';

/** A bin location drawn as a yellow rack label. */
export function Plate({ location, size = 'small', words = [] }: { location: string | null; size?: 'small' | 'large'; words?: string[] }) {
  const { t } = useApp();
  if (!location) return <span className={`plate plate-${size} plate-none`}>{t.noBin}</span>;
  // Most bins are short ("B1-1H"); a few are sentences ("C1-BOTTOM (Carton box also there)").
  const length = location.length > 22 ? ' plate-xlong' : location.length > 9 ? ' plate-long' : '';
  // Rack codes (B1-1H, PGB4-TOP) look like labels; places ("Display area") read as text in the list.
  const place = size === 'small' && !/^[a-z]{1,4}\d/i.test(location) ? ' plate-place' : '';
  return (
    <span className={`plate plate-${size}${length}${place}`} dir="ltr">
      <Marked text={location} words={words} />
    </span>
  );
}

export function Marked({ text, words }: { text: string; words: string[] }) {
  return (
    <>
      {highlight(text, words).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  );
}

/** Stock number with its state in words, not colour alone. */
export function Stock({ stock, lowAt }: { stock: number; lowAt: number }) {
  const { t, num } = useApp();
  const state = stockState(stock, lowAt);
  if (state === 'out') return <span className="stock stock-out">{t.out}</span>;
  return (
    <span className={`stock stock-${state}`}>
      <span className="stock-n">{num(stock)}</span>
      {state === 'low' && <span className="stock-tag">{t.low}</span>}
    </span>
  );
}

/** Hexagon from the company mark, used where a part has no photo yet. */
export function HexMark({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 2.5 20.2 7.25v9.5L12 21.5 3.8 16.75v-9.5Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

export function Thumb({ src }: { src: string | null }) {
  return src ? (
    <img className="thumb" src={src} alt="" loading="lazy" decoding="async" width={48} height={48} />
  ) : (
    <span className="thumb thumb-empty">
      <HexMark />
    </span>
  );
}

export function Icon({ name }: { name: 'search' | 'close' | 'plus' | 'link' | 'trash' | 'star' | 'chevron' | 'sync' | 'mail' | 'out' | 'camera' | 'image' | 'people' | 'key' }) {
  const paths: Record<typeof name, string> = {
    search: 'M10.5 4a6.5 6.5 0 1 0 4.03 11.6l4.43 4.43 1.06-1.06-4.43-4.43A6.5 6.5 0 0 0 10.5 4Zm0 1.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z',
    close: 'M6.53 5.47 12 10.94l5.47-5.47 1.06 1.06L13.06 12l5.47 5.47-1.06 1.06L12 13.06l-5.47 5.47-1.06-1.06L10.94 12 5.47 6.53Z',
    plus: 'M11.25 4h1.5v7.25H20v1.5h-7.25V20h-1.5v-7.25H4v-1.5h7.25Z',
    link: 'M10.6 13.4a3.5 3.5 0 0 0 4.95 0l3.18-3.18a3.5 3.5 0 0 0-4.95-4.95l-1.4 1.41 1.06 1.06 1.4-1.4a2 2 0 1 1 2.83 2.82l-3.18 3.19a2 2 0 0 1-2.83 0Zm2.8-2.8a3.5 3.5 0 0 0-4.95 0l-3.18 3.18a3.5 3.5 0 0 0 4.95 4.95l1.4-1.41-1.06-1.06-1.4 1.4a2 2 0 1 1-2.83-2.82l3.18-3.19a2 2 0 0 1 2.83 0Z',
    trash: 'M9 3h6l.75 1.5H20V6H4V4.5h4.25ZM5.5 7.5H7l.9 11h8.2l.9-11h1.5l-1 12.5H6.5Z',
    star: 'm12 3.5 2.6 5.3 5.9.85-4.25 4.15 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.65l5.9-.85Z',
    chevron: 'm7.47 9.47 1.06-1.06L12 11.88l3.47-3.47 1.06 1.06L12 14Z',
    sync: 'M12 5a7 7 0 0 1 6.32 4H15.5v1.5h5.25V5.25h-1.5v2.3A8.5 8.5 0 0 0 3.6 10.9l1.48.27A7 7 0 0 1 12 5Zm6.92 7.83A7 7 0 0 1 5.68 15H8.5v-1.5H3.25v5.25h1.5v-2.3a8.5 8.5 0 0 0 15.65-3.35Z',
    mail: 'M3.5 5.5h17v13h-17Zm1.5 1.6v9.9h14V7.1l-7 5.1Zm1.3-.1L12 11.15 17.7 7Z',
    out: 'M5 4h8v1.5H6.5v13H13V20H5Zm10.47 3.47 4.06 4.03-4.06 4.03-1.06-1.06 2.22-2.22H9v-1.5h7.63l-2.22-2.22Z',
    camera: 'M9.1 4h5.8l1.5 2.25H20A1.5 1.5 0 0 1 21.5 7.75v10.5A1.5 1.5 0 0 1 20 19.75H4a1.5 1.5 0 0 1-1.5-1.5V7.75A1.5 1.5 0 0 1 4 6.25h3.6Zm.8 1.5L8.4 7.75H4v10.5h16V7.75h-4.4l-1.5-2.25ZM12 9a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 1.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
    people: 'M9 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Zm0 1.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm7 .5a2.75 2.75 0 1 1 0 5.5 2.75 2.75 0 0 1 0-5.5Zm0 1.5a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5ZM9 13c3.3 0 6 1.8 6 4.5V19.5H3v-2C3 14.8 5.7 13 9 13Zm0 1.5c-2.5 0-4.5 1.2-4.5 3v.5h9v-.5c0-1.8-2-3-4.5-3Zm7-.6c2.6.1 5 1.4 5 3.6v2h-4.5V18h3v-.5c0-1.2-1.5-2-3.5-2.1Z',
    key: 'M8 9.5a4.5 4.5 0 1 1 8.6 1.9l4.4 4.4V19.5h-3.7v-1.8H15.5v-1.8h-1.8l-1.3-1.3A4.5 4.5 0 0 1 8 9.5Zm4.5-3a3 3 0 1 0 1 5.83l.44-.15 1.88 1.88H17v1.8h1.8v1.8h.7v-1.47L15.1 11.8l.2-.45A3 3 0 0 0 12.5 6.5Zm-.5 1.75a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Z',
    image: 'M3.5 4.5h17v15h-17Zm1.5 1.5v9.4l4-4 3.5 3.5 2.5-2.5 4 4V6Zm0 12h12.4l-3.4-3.4-2.5 2.5L9 13.1l-4 4Zm10-9.75a1.75 1.75 0 1 1 0 3.5 1.75 1.75 0 0 1 0-3.5Z',
  };
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={paths[name]} fill="currentColor" />
    </svg>
  );
}
