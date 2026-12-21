import { useEffect, useState, useCallback, createContext, useContext } from 'react';
import { errText } from '../lib/sb';
import { X } from 'lucide-react';

/* Petits composants partagés */
export const Btn = ({ kind = 'primary', busy, children, ...p }) => <button className={'btn btn-' + kind} disabled={busy || p.disabled} {...p}>{busy ? <span className="spin" /> : null}{children}</button>;
export const Field = ({ label, hint, children }) => <label className="field"><span className="field-label">{label}</span>{children}{hint ? <span className="field-hint">{hint}</span> : null}</label>;
export const Input = (p) => <input className="input" {...p} />;
export const Area = (p) => <textarea className="input" rows={p.rows || 4} {...p} />;
export const Select = ({ options, ...p }) => <select className="input" {...p}>{options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}</select>;
export const Card = ({ title, actions, children, className }) => <section className={'card ' + (className || '')}>{(title || actions) && <header className="card-head"><h2>{title}</h2><div className="row">{actions}</div></header>}{children}</section>;
export const Empty = ({ title, text, action }) => <div className="empty"><h3>{title}</h3>{text && <p>{text}</p>}{action}</div>;
export const Badge = ({ tone = 'grey', children }) => <span className={'badge badge-' + tone}>{children}</span>;
export const Loading = ({ label }) => <div className="loading"><span className="spin" /> {label || 'Chargement…'}</div>;
export function Modal({ title, onClose, children, wide }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true"><header className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Fermer"><X size={18} /></button></header><div className="modal-body">{children}</div></div></div>;
}

const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [items, set] = useState([]);
  const push = useCallback((text, tone = 'ok') => { const id = Math.random(); set((l) => [...l, { id, text, tone }]); setTimeout(() => set((l) => l.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 3500); }, []);
  return <ToastCtx.Provider value={push}>{children}<div className="toasts" role="status">{items.map((t) => <div key={t.id} className={'toast toast-' + t.tone}>{t.text}</div>)}</div></ToastCtx.Provider>;
}
export const useToast = () => useContext(ToastCtx);

/* Chargement de données avec état d'erreur réel (jamais de données fictives) */
export function useLoad(fn, deps) {
  const [st, set] = useState({ loading: true, data: null, error: null });
  const reload = useCallback(async () => {
    set((s) => ({ ...s, loading: true, error: null }));
    try { set({ loading: false, data: await fn(), error: null }); } catch (e) { set({ loading: false, data: null, error: errText(e) }); }
  }, deps); // eslint-disable-line
  useEffect(() => { reload(); }, [reload]);
  return { ...st, reload };
}
export const ErrorBox = ({ error, retry }) => error ? <div className="alert alert-error">{error}{retry && <button className="link" onClick={retry}>Réessayer</button>}</div> : null;

/* Action asynchrone avec retour visuel */
export function useAction() {
  const toast = useToast(); const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn, okText) => {
    setBusy(true);
    try { const r = await fn(); if (okText) toast(okText); return r; } catch (e) { toast(errText(e), 'error'); return undefined; } finally { setBusy(false); }
  }, [toast]);
  return [busy, run];
}
