import { useEffect, useRef, useState } from 'react';
import type { Photo, Place } from '../../../shared/types';
import { LIMITS } from '../../../shared/types';
import { ApiError, deletePhoto, fetchItem, setCover, uploadPhoto } from '../api';
import { useApp } from '../context';
import { looksLikeImage, preparePhoto } from '../image';
import { stockState } from '../search';
import { Icon, Plate } from './bits';

/** A part code with every warehouse that stocks it. */
export interface Part {
  code: string;
  name: string;
  ref: string | null;
  places: Place[];
}

interface Props {
  part: Part | null;
  lowAt: number;
  /** Given when there are several warehouses, so each place is labelled. */
  whName?: (warehouse: string) => string;
  onClose: () => void;
  onPhotosChanged: (code: string, photos: Photo[]) => void;
  /** Opens the next part in the list that has no photo yet. */
  onNextWithoutPhoto?: () => void;
}

interface Pending {
  key: number;
  code: string;
  file: File;
  preview: string;
  state: 'waiting' | 'preparing' | 'uploading' | 'failed';
}
let nextKey = 1;

export function ItemSheet({ part: item, lowAt, whName, onClose, onPhotosChanged, onNextWithoutPhoto }: Props) {
  const { t, f, num, toast, date } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const code = item?.code ?? null;
  const codeRef = useRef(code);
  codeRef.current = code;

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (item && !d.open) {
      d.showModal();
      // Start reading at the part's name rather than on the close button.
      title.current?.focus();
    }
    if (!item && d.open) d.close();
  }, [item]);

  useEffect(() => {
    setPhotos(null);
    setSelected(0);
    if (!code) return;
    let live = true;
    fetchItem(code)
      .then((d) => live && setPhotos(d.photos))
      .catch(() => live && setPhotos([]));
    return () => {
      live = false;
    };
  }, [code]);

  const update = (next: Photo[]) => {
    setPhotos(next);
    if (code) onPhotosChanged(code, next);
  };

  const showError = (e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error');

  // ── Upload queue ──
  // Photos appear in the strip straight away, upload one after another, and
  // a failed one can be retried without choosing it again.
  const queue = useRef<Pending[]>([]);
  const running = useRef(false);
  const [, redraw] = useState(0);
  const pending = queue.current.filter((p) => p.code === code);

  function setPending(key: number, state: Pending['state']) {
    const p = queue.current.find((x) => x.key === key);
    if (p) p.state = state;
    redraw((n) => n + 1);
  }

  async function run() {
    if (running.current) return;
    running.current = true;
    let added = 0;
    try {
      let next: Pending | undefined;
      while ((next = queue.current.find((p) => p.state === 'waiting'))) {
        const job = next;
        try {
          setPending(job.key, 'preparing');
          const prepared = await preparePhoto(job.file);
          setPending(job.key, 'uploading');
          const res = await uploadPhoto(job.code, prepared);
          queue.current = queue.current.filter((p) => p.key !== job.key);
          URL.revokeObjectURL(job.preview);
          if (job.code === codeRef.current) {
            setPhotos(res.photos);
            setSelected(res.photos.length - 1);
          }
          onPhotosChanged(job.code, res.photos);
          added++;
        } catch (e) {
          setPending(job.key, 'failed');
          showError(e);
          // Rate limited: stop here; the rest stay in the queue to retry.
          if (e instanceof ApiError && e.status === 429) {
            for (const p of queue.current) if (p.state === 'waiting') p.state = 'failed';
            break;
          }
        }
      }
    } finally {
      running.current = false;
      redraw((n) => n + 1);
    }
    if (added) toast(added === 1 ? t.photoAdded : f(t.photosAdded, { n: added }));
  }

  function addFiles(files: FileList | File[] | null) {
    if (!files || !code) return;
    const room = LIMITS.photosPerItem - (photos?.length ?? 0) - pending.length;
    const images = [...files].filter((file) => {
      if (looksLikeImage(file)) return true;
      toast(f(t.notImage, { file: file.name }), 'error');
      return false;
    });
    if (images.length > room) toast(f(t.photoLimit, { n: LIMITS.photosPerItem }), 'error');
    for (const file of images.slice(0, Math.max(0, room))) {
      queue.current.push({ key: nextKey++, code, file, preview: URL.createObjectURL(file), state: 'waiting' });
    }
    redraw((n) => n + 1);
    for (const input of [cameraInput.current, fileInput.current]) if (input) input.value = '';
    run();
  }

  function retry(key: number) {
    setPending(key, 'waiting');
    run();
  }

  function discard(key: number) {
    const p = queue.current.find((x) => x.key === key);
    if (p) URL.revokeObjectURL(p.preview);
    queue.current = queue.current.filter((x) => x.key !== key);
    redraw((n) => n + 1);
  }

  // Paste a photo (Ctrl+V) while the sheet is open.
  useEffect(() => {
    if (!code) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter(looksLikeImage);
      if (files.length) {
        e.preventDefault();
        addFiles(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  async function remove(p: Photo) {
    if (!confirm(t.confirmDelete)) return;
    setBusy(true);
    try {
      const res = await deletePhoto(p.id);
      update(res.photos);
      setSelected(0);
      toast(t.photoDeleted);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function makeMain(p: Photo) {
    setBusy(true);
    try {
      const res = await setCover(p.id);
      update(res.photos);
      setSelected(0);
      toast(t.mainPhoto);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!code) return;
    const url = `${location.origin}${location.pathname}?item=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast(t.linkCopied);
    } catch {
      prompt(t.copyLink, url);
    }
  }

  const stockLine = (stock: number) => {
    const state = stockState(stock, lowAt);
    return (
      <p className={`sheet-stock stock-${state}`}>
        {state === 'out' ? t.outOfStock : state === 'low' ? f(t.onlyN, { n: num(stock) }) : f(t.inStockN, { n: num(stock) })}
      </p>
    );
  };
  const current = photos?.[selected] ?? null;
  // Phones and tablets get "Take photo" first; computers get file choosing and drag-and-drop.
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby="sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === dialog.current && onClose()}
    >
      {item && (
        <div className="sheet-body">
          <header className="sheet-head">
            <p className="sheet-code code" dir="ltr">
              {item.code}
            </p>
            <button type="button" className="icon-btn" onClick={onClose} aria-label={t.close}>
              <Icon name="close" />
            </button>
          </header>
          <h2 id="sheet-title" className="sheet-title" tabIndex={-1} ref={title} dir="auto">
            {item.name}
          </h2>
          {item.ref && (
            <p className="sheet-ref">
              {t.ref} <span dir="ltr">{item.ref}</span>
            </p>
          )}

          <ul className="places">
            {item.places.map((p) => (
              <li key={p.warehouse} className="place">
                {whName && <p className="place-wh">{whName(p.warehouse)}</p>}
                <span className="visually-hidden">{t.bin}: </span>
                <Plate location={p.location} size="large" />
                {stockLine(p.stock)}
              </li>
            ))}
          </ul>

          <section
            className={`gallery${dragging ? ' is-drop' : ''}`}
            aria-label={t.photos}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={(e) => e.currentTarget.contains(e.relatedTarget as Node) || setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            {photos === null ? (
              <div className="stage stage-loading" aria-hidden="true" />
            ) : current ? (
              <figure className="stage">
                <a href={current.full} target="_blank" rel="noreferrer" title={t.openFull}>
                  <img src={current.full} alt={f(t.photoOf, { i: selected + 1, n: photos.length })} width={current.width} height={current.height} />
                </a>
                <figcaption>
                  <span>{current.uploadedBy ? f(t.addedBy, { name: current.uploadedBy, date: date(current.createdAt) }) : f(t.addedOn, { date: date(current.createdAt) })}</span>
                  <span className="stage-actions">
                      {!current.isCover && (
                        <button type="button" className="text-btn" disabled={busy} onClick={() => makeMain(current)}>
                          <Icon name="star" /> {t.makeMain}
                        </button>
                      )}
                      <button type="button" className="text-btn danger" disabled={busy} onClick={() => remove(current)}>
                        <Icon name="trash" /> {t.deletePhoto}
                      </button>
                    </span>
                </figcaption>
              </figure>
            ) : pending[0] ? (
              <figure className="stage">
                <a aria-hidden="true">
                  <img src={pending[0].preview} alt="" />
                </a>
              </figure>
            ) : (
              /* The empty frame is itself the button: tap to photograph this part. */
              <button type="button" className="stage stage-empty stage-add" onClick={() => (coarse ? cameraInput : fileInput).current?.click()}>
                <Icon name="camera" />
                <span className="stage-add-title">{coarse ? t.tapToPhotograph : t.clickToAdd}</span>
                <span className="muted small">{coarse ? t.noPhotosStaff : t.dropHint}</span>
              </button>
            )}

            {photos && (photos.length + pending.length > 1 || (pending.length > 0 && photos.length > 0)) && (
              <ul className="strip">
                {photos.map((p, i) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={`strip-btn${i === selected ? ' is-on' : ''}`}
                      onClick={() => setSelected(i)}
                      aria-label={f(t.photoOf, { i: i + 1, n: photos.length }) + (p.isCover ? ` (${t.mainPhoto})` : '')}
                      aria-current={i === selected}
                    >
                      <img src={p.thumb} alt="" loading="lazy" />
                    </button>
                  </li>
                ))}
                {pending.map((p) => (
                  <li key={`q${p.key}`} className={`strip-pending is-${p.state}`}>
                    <img src={p.preview} alt="" />
                    {p.state === 'failed' ? (
                      <span className="pending-fail">
                        <button type="button" onClick={() => retry(p.key)}>
                          {t.retry}
                        </button>
                        <button type="button" onClick={() => discard(p.key)} aria-label={t.discard}>
                          <Icon name="close" />
                        </button>
                      </span>
                    ) : (
                      <span className="pending-spin" aria-hidden="true" />
                    )}
                  </li>
                ))}
              </ul>
            )}

            {pending.length > 0 && (
              <p className={`progress${pending.some((p) => p.state === 'failed') && !running.current ? ' is-error' : ''}`} role="status">
                {pending.some((p) => p.state === 'failed') && !running.current ? t.uploadFailed : f(t.uploadingN, { n: pending.length })}
              </p>
            )}

            {photos !== null &&
              photos.length + pending.length < LIMITS.photosPerItem && (
                <div className="photo-actions">
                  <button type="button" className="btn btn-primary take-photo" onClick={() => cameraInput.current?.click()}>
                    <Icon name="camera" /> {t.takePhoto}
                  </button>
                  <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
                    <Icon name="image" /> {t.choosePhotos}
                  </button>
                  <span className="drop-hint muted small">{t.dropHint}</span>
                </div>
              )}

            {/* Camera opens the phone camera straight away; the other picks from the gallery or files. */}
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => addFiles(e.target.files)} />
            <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => addFiles(e.target.files)} />
            {dragging && <div className="drop-veil">{t.dropNow}</div>}
          </section>

          <footer className="sheet-foot">
            <button type="button" className="text-btn" onClick={copyLink}>
              <Icon name="link" /> {t.copyLink}
            </button>
            {onNextWithoutPhoto && (
              <button type="button" className="btn next-btn" onClick={onNextWithoutPhoto}>
                {t.nextNoPhoto}
              </button>
            )}
          </footer>
        </div>
      )}
    </dialog>
  );
}
