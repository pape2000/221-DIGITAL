import { createClient } from '@supabase/supabase-js';

export let sb = null;
export let CONFIG = null;

export async function boot() {
  const r = await fetch('/api/config');
  const j = await r.json();
  if (!j.ok || !j.supabaseUrl || !j.supabaseKey) throw new Error('Plateforme non configurée.');
  CONFIG = j;
  sb = createClient(j.supabaseUrl, j.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } });
  return j;
}

/* Erreurs lisibles : les messages des fonctions serveur sont déjà en français */
export function errText(e) {
  if (!e) return '';
  const m = e.message || String(e);
  if (/Invalid login credentials/i.test(m)) return 'Adresse e-mail ou mot de passe incorrect.';
  if (/User already registered/i.test(m)) return 'Un compte existe déjà avec cette adresse.';
  if (/Email not confirmed/i.test(m)) return 'Confirmez votre adresse e-mail (lien reçu par e-mail) avant de vous connecter.';
  if (/Password should be/i.test(m)) return 'Mot de passe trop faible (8 caractères minimum).';
  if (/duplicate key.*subdomain|sites_subdomain_key/i.test(m)) return 'Ce sous-domaine est déjà pris.';
  if (/duplicate key.*hostname|domains_hostname_live/i.test(m)) return 'Ce domaine est déjà relié à un site.';
  if (/violates check constraint.*(path|subdomain|hostname)/i.test(m)) return 'Format invalide (lettres minuscules, chiffres et tirets uniquement).';
  if (/JWT expired|invalid JWT/i.test(m)) return 'Session expirée : reconnectez-vous.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Connexion impossible. Vérifiez votre accès à Internet.';
  return m;
}

export async function rpc(fn, args) {
  const { data, error } = await sb.rpc(fn, args || {});
  if (error) throw error;
  return data;
}
export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}
export async function api(path, body) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : '') }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({ ok: false, error: 'Réponse invalide du serveur.' }));
  if (!r.ok || j.ok === false) throw new Error(j.error || 'Erreur ' + r.status);
  return j;
}
export async function apiGet(path) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch('/api/' + path, { headers: { Authorization: 'Bearer ' + (session ? session.access_token : '') } });
  const j = await r.json().catch(() => ({ ok: false, error: 'Réponse invalide du serveur.' }));
  if (!r.ok || j.ok === false) throw new Error(j.error || 'Erreur ' + r.status);
  return j;
}
export const fmtXof = (n) => new Intl.NumberFormat('fr-FR').format(n || 0) + ' FCFA';
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const fmtBytes = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' Mo' : Math.max(1, Math.round((b || 0) / 1024)) + ' Ko');
