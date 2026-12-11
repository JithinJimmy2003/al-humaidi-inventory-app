import { useState, type FormEvent } from 'react';
import { ApiError, sendFeedback } from '../api';
import { useApp } from '../context';

export function Feedback() {
  const { t } = useApp();
  const [form, setForm] = useState({ name: '', email: '', kind: 'suggestion', message: '' });
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setState('sending');
    setError(null);
    try {
      await sendFeedback(form);
      setForm({ name: form.name, email: form.email, kind: 'suggestion', message: '' });
      setState('sent');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
      setState('idle');
    }
  }

  return (
    <section className="feedback" aria-labelledby="fb-title">
      <div className="feedback-intro">
        <h2 id="fb-title">{t.fbTitle}</h2>
        <p className="muted">{t.fbSub}</p>
      </div>
      <form className="feedback-form" onSubmit={submit}>
        <label className="field">
          <span>
            {t.fbName} <em>{t.optional}</em>
          </span>
          <input value={form.name} onChange={set('name')} maxLength={80} autoComplete="name" />
        </label>
        <label className="field">
          <span>
            {t.fbEmail} <em>{t.optional}</em>
          </span>
          <input type="email" value={form.email} onChange={set('email')} maxLength={120} autoComplete="email" dir="ltr" />
        </label>
        <fieldset className="field kind">
          <legend>{t.fbType}</legend>
          {(['suggestion', 'bug', 'other'] as const).map((k) => (
            <label key={k} className="kind-opt">
              <input type="radio" name="kind" value={k} checked={form.kind === k} onChange={set('kind')} />
              <span>{{ suggestion: t.fbSuggestion, bug: t.fbBug, other: t.fbOther }[k]}</span>
            </label>
          ))}
        </fieldset>
        <label className="field field-wide">
          <span>{t.fbMessage}</span>
          <textarea value={form.message} onChange={(e) => (set('message')(e), state === 'sent' && setState('idle'))} required minLength={3} maxLength={2000} rows={4} />
        </label>
        <div className="feedback-foot">
          <button className="btn btn-primary" disabled={state === 'sending'}>
            {state === 'sending' ? t.fbSending : t.fbSend}
          </button>
          <p className="form-status" role="status">
            {state === 'sent' && t.fbSent}
          </p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </form>
    </section>
  );
}
