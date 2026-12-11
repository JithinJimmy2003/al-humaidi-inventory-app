import { useEffect, useRef, useState } from 'react';
import type { FeedbackEntry } from '../../../shared/types';
import { deleteFeedback, listFeedback } from '../api';
import { useApp } from '../context';
import { Icon } from './bits';

function useModal(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return ref;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Head({ id, title, onClose }: { id: string; title: string; onClose?: () => void }) {
  const { t } = useApp();
  return (
    <header className="modal-head">
      <h2 id={id}>{title}</h2>
      {onClose && (
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t.close}>
          <Icon name="close" />
        </button>
      )}
    </header>
  );
}

// ── Sign in ──────────────────────────────────────────────

export function MessagesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, toast, date } = useApp();
  const ref = useModal(open);
  const [entries, setEntries] = useState<FeedbackEntry[] | null>(null);

  useEffect(() => {
    if (!open) return;
    setEntries(null);
    listFeedback()
      .then((r) => setEntries(r.entries))
      .catch((e) => {
        toast(message(e), 'error');
        setEntries([]);
      });
  }, [open, toast]);

  async function remove(id: number) {
    try {
      await deleteFeedback(id);
      setEntries((all) => all?.filter((e) => e.id !== id) ?? null);
    } catch (e) {
      toast(message(e), 'error');
    }
  }

  const kind = { suggestion: t.fbSuggestion, bug: t.fbBug, other: t.fbOther };

  return (
    <dialog ref={ref} className="modal modal-wide" aria-labelledby="msg-title" onCancel={(e) => (e.preventDefault(), onClose())}>
      <div className="modal-body">
        <Head id="msg-title" title={t.messages} onClose={onClose} />
        {entries === null ? (
          <p className="muted">{t.loading}</p>
        ) : entries.length === 0 ? (
          <p className="muted">{t.noMessages}</p>
        ) : (
          <ul className="messages">
            {entries.map((m) => (
              <li key={m.id}>
                <p className="msg-meta">
                  <strong>{kind[m.kind]}</strong> {m.name ?? ''} {m.email && <a href={`mailto:${m.email}`}>{m.email}</a>} <span className="muted">{date(m.createdAt)}</span>
                </p>
                <p className="msg-text">{m.message}</p>
                <button type="button" className="text-btn danger" onClick={() => remove(m.id)}>
                  <Icon name="trash" /> {t.deleteMessage}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  );
}
