import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { storage } from './api';
import { fill, isRtl, LANGS, locale, STRINGS, type Lang, type Strings } from './i18n';

interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

interface AppState {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: Strings;
  f: (template: string, values: Record<string, string | number>) => string;
  num: (n: number) => string;
  ago: (iso: string | null) => string;
  date: (iso: string) => string;
  toast: (text: string, tone?: Toast['tone']) => void;
  toasts: Toast[];
}

const Ctx = createContext<AppState | null>(null);

function initialLang(): Lang {
  const fromUrl = new URLSearchParams(location.search).get('lang');
  const saved = storage.get<Lang>('ah.lang');
  const pick = (fromUrl ?? saved ?? '') as Lang;
  return LANGS.some((l) => l.id === pick) ? pick : 'en';
}

// Sign-in was removed; clear tokens left on phones by the old version.
storage.remove('ah.session');

export function AppProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    storage.set('ah.lang', l);
  }, []);

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = nextId.current++;
    setToasts((all) => [...all.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 3500);
  }, []);

  const value = useMemo<AppState>(() => {
    const t = STRINGS[lang];
    const nf = new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 2 });
    const df = new Intl.DateTimeFormat(locale(lang), { day: 'numeric', month: 'short', year: 'numeric' });
    return {
      lang,
      setLang,
      t,
      f: fill,
      num: (n) => nf.format(n),
      date: (iso) => df.format(new Date(iso)),
      ago: (iso) => {
        if (!iso) return '—';
        const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
        if (mins < 1) return t.justNow;
        if (mins < 60) return fill(t.minutesAgo, { n: mins });
        if (mins < 48 * 60) return fill(t.hoursAgo, { n: Math.round(mins / 60) });
        return df.format(new Date(iso));
      },
      toast,
      toasts,
    };
  }, [lang, toasts, setLang, toast]);

  // Keep <html lang dir> in step so screen readers and Arabic layout follow.
  document.documentElement.lang = lang;
  document.documentElement.dir = isRtl(lang) ? 'rtl' : 'ltr';

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}
