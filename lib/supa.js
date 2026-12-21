'use strict';
/* Accès serveur au projet Supabase de 221 Digital (jamais celui de TerangaResto).
   - rpcAnon / rpcUser : appels soumis aux politiques RLS (clé publique + jeton de l'utilisateur)
   - rpcService : fonctions srv_* réservées au serveur (clé secrète, uniquement côté serveur)
   La clé secrète n'est jamais renvoyée au navigateur ni écrite dans un journal. */

function cfg() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const anon = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !anon) { const e = new Error('Configuration Supabase absente.'); e.status = 503; e.code = 'config'; throw e; }
  return { url, anon, secret };
}
let fetchImpl = (...a) => fetch(...a);
function setFetch(f) { fetchImpl = f; }

async function call(path, { method = 'POST', body, key, jwt, headers } = {}) {
  const c = cfg();
  const r = await fetchImpl(c.url + path, {
    method,
    headers: Object.assign({ apikey: key, Authorization: 'Bearer ' + (jwt || key), 'Content-Type': 'application/json', Accept: 'application/json' }, headers || {}),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text(); let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!r.ok) {
    const e = new Error((data && (data.message || data.msg || data.error_description || data.error)) || ('Supabase ' + r.status));
    e.status = r.status >= 500 ? 502 : (r.status === 401 ? 401 : (r.status === 403 ? 403 : 400)); e.code = (data && data.code) || 'supabase'; e.hint = data && data.hint; throw e;
  }
  return data;
}

const rpcAnon = (fn, args) => call('/rest/v1/rpc/' + fn, { body: args || {}, key: cfg().anon });
const rpcUser = (fn, args, jwt) => call('/rest/v1/rpc/' + fn, { body: args || {}, key: cfg().anon, jwt });
/* Fonctions serveur : clé service_role si disponible, sinon passerelle srv_call avec la clé serveur dédiée */
function rpcService(fn, args) {
  const c = cfg();
  if (c.secret) return call('/rest/v1/rpc/' + fn, { body: args || {}, key: c.secret });
  const k = process.env.SERVER_GATEWAY_KEY || '';
  if (!k) { const e = new Error('Clé serveur absente (SUPABASE_SECRET_KEY ou SERVER_GATEWAY_KEY).'); e.status = 503; e.code = 'config'; throw e; }
  return call('/rest/v1/rpc/srv_call', { body: { p_key: k, p_fn: fn, p_args: args || {} }, key: c.anon });
}
const hasServerAccess = () => { const c = cfg(); return !!(c.secret || process.env.SERVER_GATEWAY_KEY); };
const hasAuthAdmin = () => !!cfg().secret;
const selectUser = (table, query, jwt) => call('/rest/v1/' + table + '?' + query, { method: 'GET', key: cfg().anon, jwt });

/* Vérifie un jeton de session auprès de Supabase Auth et renvoie l'utilisateur */
async function userFromJwt(jwt) {
  if (!jwt || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(jwt)) return null;
  try { return await call('/auth/v1/user', { method: 'GET', key: cfg().anon, jwt }); } catch (e) { if (e.status === 401 || e.status === 403 || e.status === 400) return null; throw e; }
}

/* Lien de connexion à usage unique généré par Supabase Auth (accès privé propriétaire) */
async function magicLink(email, redirectTo) {
  const c = cfg();
  if (!c.secret) { const e = new Error('Connexion par lien indisponible : clé service_role absente.'); e.status = 503; e.code = 'config'; throw e; }
  const d = await call('/auth/v1/admin/generate_link', { body: { type: 'magiclink', email, options: { redirect_to: redirectTo } }, key: c.secret });
  return (d && (d.action_link || (d.properties && d.properties.action_link))) || null;
}

function bearer(req) { const h = String(req.headers.authorization || ''); return h.startsWith('Bearer ') ? h.slice(7).trim() : ''; }

module.exports = { hasServerAccess, hasAuthAdmin, cfg, setFetch, rpcAnon, rpcUser, rpcService, selectUser, userFromJwt, magicLink, bearer };
