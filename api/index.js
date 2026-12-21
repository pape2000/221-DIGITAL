'use strict';
/* 221 DIGITAL — point d'entrée serveur unique (Vercel). Routes :
   GET  render                      rendu public d'un site client (par nom d'hôte)
   GET  config                      configuration publique du navigateur (URL + clé publique Supabase)
   POST payments/checkout           démarre un paiement PayTech (jeton de session obligatoire)
   POST payments/ipn                notification PayTech (signature vérifiée, idempotente)
   POST domains/check               vérifie un domaine personnalisé du client
   POST owner-sso/issue             propriétaire 221 → jeton vers l'administration TerangaResto
   POST owner-sso/accept            jeton TerangaResto → session propriétaire 221 Digital
   *    legacy/*                    ancien site vitrine mono-client (lecture du contenu Blob existant)
*/
const S = require('../lib/supa');
const PT = require('../lib/paytech');
const SSO = require('../lib/owner-sso');
const D = require('../lib/domains');
const R = require('../lib/render');
const M = require('../lib/mail');
const H = require('../lib/health');
const crypto = require('crypto');

const ROOT_HOSTS = new Set(['221.digital', 'www.221.digital']);
const env = (k, d) => process.env[k] || d || '';
const SITE = () => env('PUBLIC_SITE_URL', 'https://www.221.digital');

function send(res, status, obj, headers) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const k in headers || {}) res.setHeader(k, headers[k]);
  res.end(JSON.stringify(obj));
}
const fail = (res, status, error, code) => send(res, status, { ok: false, error, code: code || '' });

function readBody(req, limit = 65536) {
  if (req.body !== undefined && typeof req.body === 'string') return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(Object.assign(new Error('Contenu trop volumineux.'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function readJson(req) { const t = await readBody(req); try { const j = JSON.parse(t || '{}'); if (j && typeof j === 'object') return j; } catch (e) { /* */ } throw Object.assign(new Error('Corps JSON invalide.'), { status: 400 }); }
const clientIp = (req) => String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || '').trim().slice(0, 60);
const hostOf = (req) => String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase().split(':')[0];

async function requireUser(req) {
  const jwt = S.bearer(req); const user = await S.userFromJwt(jwt);
  if (!user || !user.id) throw Object.assign(new Error('Session expirée : reconnectez-vous.'), { status: 401, code: 'auth' });
  return { user, jwt };
}

/* ---------------- Rendu public des sites ---------------- */
function mediaBase() { return env('SUPABASE_URL').replace(/\/$/, '') + '/storage/v1/object/public/site-media/'; }
async function render(req, res, url) {
  // /s/<sous-domaine>/… : adresse de prévisualisation d'un site publié (environnement de test, liens partageables)
  const viaPath = /^[a-z0-9-]{3,42}$/.test(url.searchParams.get('site') || '') ? url.searchParams.get('site') : null;
  const host = viaPath ? viaPath + '.221.digital' : hostOf(req);
  const prefix = viaPath ? '/s/' + viaPath : '';
  const path = (url.searchParams.get('p') || '/').split('?')[0];
  if (path === '/robots.txt' || path === '/sitemap.xml') return seoFiles(req, res, host, path);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // aucune exécution de script dans les sites : la politique de sécurité l'interdit
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src https: data:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; base-uri 'none'; form-action 'none'; frame-ancestors 'self'");
  let snap = null;
  try { snap = await S.rpcAnon('get_published_site', { p_host: host }); } catch (e) { console.error('[render]', host, e.message); res.statusCode = 503; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Retry-After', '30'); return res.end(R.renderNotFound('')); }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (!snap) { res.statusCode = 404; res.setHeader('Cache-Control', 'public, s-maxage=30'); return res.end(R.renderNotFound('')); }
  const html = R.renderPage(snap, path, { mediaBase: mediaBase(), baseUrl: viaPath ? '' : 'https://' + host, track: true, trackHost: viaPath ? host : '',
    link: (u) => (prefix && u.startsWith('/') ? prefix + (u === '/' ? '/' : u) : u) });
  if (!html) { res.statusCode = 404; res.setHeader('Cache-Control', 'public, s-maxage=30'); return res.end(R.renderNotFound((snap.site && snap.site.name) || '')); }
  res.statusCode = 200;
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
  res.setHeader('ETag', '"r' + snap.rev + '-' + Buffer.from(path).toString('hex').slice(0, 40) + '"');
  return res.end(html);
}

async function seoFiles(req, res, host, path) {
  let snap = null; try { snap = await S.rpcAnon('get_published_site', { p_host: host }); } catch (e) { snap = null; }
  const hidden = !snap || (((snap.site || {}).settings || {}).seo || {}).noindex;
  res.statusCode = snap ? 200 : 404; res.setHeader('Cache-Control', 'public, s-maxage=300');
  if (path === '/robots.txt') { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.end(hidden ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\nSitemap: https://${host}/sitemap.xml\n`); }
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  const urls = hidden ? [] : (snap.pages || []).map((p) => `  <url><loc>https://${R.esc(host)}${p.path === '/' ? '/' : R.esc(p.path)}</loc></url>`);
  return res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.join('\n') + '\n</urlset>\n');
}

/* ---------------- Fréquentation : pixel sans cookie ---------------- */
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|monitor|lighthouse|headless/i;
function deviceOf(ua) { return /ipad|tablet/i.test(ua) ? 'tablet' : /mobile|android|iphone/i.test(ua) ? 'mobile' : 'desktop'; }
async function track(req, res, url) {
  res.statusCode = 200; res.setHeader('Content-Type', 'image/gif'); res.setHeader('Cache-Control', 'no-store, max-age=0');
  const ua = String(req.headers['user-agent'] || '');
  const host = String(url.searchParams.get('h') || hostOf(req)).toLowerCase();
  if (!BOT.test(ua) && req.headers['sec-purpose'] !== 'prefetch') {
    // empreinte non réversible, renouvelée chaque mois : visiteurs uniques mesurables dans un mois civil
    const month = new Date().toISOString().slice(0, 7);
    const visitor = crypto.createHmac('sha256', env('TRACK_SALT_SECRET', env('SUPABASE_SECRET_KEY', 'local'))).update(month + '|' + clientIp(req) + '|' + ua).digest('hex').slice(0, 32);
    const ref = (() => { try { const r = new URL(String(req.headers.referer || '')); return r.hostname === host ? null : r.hostname; } catch (e) { return null; } })();
    await S.rpcService('srv_track', { p_host: host, p_path: String(url.searchParams.get('p') || '/').slice(0, 300), p_visitor: visitor, p_ref: ref, p_device: deviceOf(ua) }).catch((e) => console.warn('[track]', e.message));
  }
  return res.end(PIXEL);
}

/* ---------------- Administration : actions serveur ---------------- */
async function requireAdmin(req, min) {
  const { user, jwt } = await requireUser(req);
  const rows = await S.selectUser('platform_admins', 'select=role&user_id=eq.' + user.id, jwt);
  const rank = { support: 1, admin: 2, owner: 3 };
  if (!rows || !rows[0] || rank[rows[0].role] < rank[min || 'support']) throw Object.assign(new Error('Accès réservé à l’administration.'), { status: 403, code: 'forbidden' });
  return { user, jwt, role: rows[0].role };
}
async function runHealth() {
  const results = await H.runAll();
  const run = crypto.randomUUID();
  for (const [k] of H.CHECKS) { const r = results[k] || { status: 'skipped', detail: '' }; await S.rpcService('srv_health_record', { p_run: run, p_component: k, p_status: r.status, p_latency: r.latency == null ? null : Math.round(r.latency), p_detail: r.detail || '' }); }
  return { run, results, ...H.score(results), checks: H.CHECKS.map(([k, w, d]) => ({ key: k, weight: w, description: d })) };
}
async function processCampaigns(limit) {
  if (!M.configured()) return { processed: 0, notConfigured: true };
  const batch = await S.rpcService('srv_claim_campaign_batch', { p_limit: limit });
  let ok = 0, ko = 0;
  for (const m of batch || []) {
    const r = await M.send({ to: m.email, subject: m.subject, text: m.body, idempotencyKey: 'camp-' + m.id });
    await S.rpcService('srv_campaign_result', { p_id: m.id, p_ok: r.ok, p_provider_id: r.id || null, p_error: r.error || null });
    r.ok ? ok++ : ko++;
    await new Promise((x) => setTimeout(x, 120));   // limitation de débit (~8 envois / s)
  }
  return { processed: (batch || []).length, sent: ok, failed: ko };
}
async function processReminders(limit) {
  if (!M.configured()) return { processed: 0, notConfigured: true };
  const rows = await S.rpcService('srv_claim_reminders', { p_limit: limit });
  let ok = 0;
  for (const r of rows || []) {
    const when = new Date(r.period_end).toLocaleDateString('fr-FR');
    const subject = r.stage === 'j+1' ? 'Votre abonnement 221 Digital est arrivé à échéance' : 'Votre abonnement 221 Digital arrive à échéance';
    const text = `Bonjour ${r.full_name || ''},\n\nVotre formule ${r.plan_name} ${r.stage === 'j+1' ? 'est arrivée à échéance le' : 'arrive à échéance le'} ${when}.\n\nRenouvelez depuis votre espace pour garder vos sites en ligne : ${SITE()}/app/#/facturation`;
    const s = await M.send({ to: r.email, subject, text, idempotencyKey: 'rem-' + r.id });
    await S.rpcService('srv_reminder_result', { p_id: r.id, p_ok: s.ok, p_provider_id: s.id || null, p_error: s.error || null });
    if (s.ok) ok++;
  }
  return { processed: (rows || []).length, sent: ok };
}
async function cronDaily(req, res) {
  const secret = env('CRON_SECRET');
  if (!secret || String(req.headers.authorization || '') !== 'Bearer ' + secret) return fail(res, 401, 'Non autorisé.');
  const out = {};
  for (const [k, fn] of [['expire', () => S.rpcService('srv_expire_subscriptions', {})], ['plan_reminders', () => S.rpcService('srv_plan_reminders', {})],
    ['send_reminders', () => processReminders(50)], ['campaigns', () => processCampaigns(40)], ['health', async () => { const h = await runHealth(); return { score: h.score, executed: h.executed }; }]]) {
    try { out[k] = await fn(); } catch (e) { out[k] = { error: e.message }; }
  }
  const ok = !Object.values(out).some((v) => v && v.error);
  await S.rpcService('srv_cron_record', { p_job: 'daily', p_ok: ok, p_detail: out }).catch(() => {});
  return send(res, ok ? 200 : 500, { ok, ...out });
}
function configStatus() {
  const has = (k) => !!env(k);
  return { supabase: has('SUPABASE_URL') && S.hasServerAccess(), auth_admin: S.hasAuthAdmin(), paytech: has('PAYTECH_API_KEY') && has('PAYTECH_API_SECRET'), paytech_env: env('PAYTECH_ENV', 'non défini'),
    emails: M.configured(), email_webhook: has('RESEND_WEBHOOK_SECRET'), vercel_domains: has('VERCEL_API_TOKEN') && has('VERCEL_PROJECT_ID_221'), cron: has('CRON_SECRET'),
    owner_sso: has('OWNER_SSO_PRIVATE_KEY') && has('TERANGARESTO_SSO_PUBLIC_KEY') && has('TERANGARESTO_OWNER_ACCEPT_URL'), track_salt: has('TRACK_SALT_SECRET'),
    environment: env('APP_ENV', env('VERCEL_ENV', 'local')), region: env('VERCEL_REGION', 'locale') };
}

/* ---------------- Paiements ---------------- */
async function checkout(req, res) {
  const { user } = await requireUser(req);
  const b = await readJson(req);
  const purpose = b.purpose === 'theme' ? 'theme' : 'subscription';
  const pay = await S.rpcService('srv_create_payment', {
    p_user: user.id, p_workspace: String(b.workspace_id || ''), p_purpose: purpose,
    p_plan: purpose === 'subscription' ? String(b.plan || '') : null, p_period: purpose === 'subscription' ? (b.period === 'year' ? 'year' : 'month') : null,
    p_theme: purpose === 'theme' ? String(b.theme_id || '') : null,
  });
  const label = purpose === 'subscription' ? `Abonnement 221 Digital — ${pay.plan_id} (${pay.period === 'year' ? 'annuel' : 'mensuel'})` : 'Thème 221 Digital';
  const r = await PT.requestPayment({
    apiKey: env('PAYTECH_API_KEY'), apiSecret: env('PAYTECH_API_SECRET'), env: env('PAYTECH_ENV', 'prod'), payment: pay, itemName: label,
    ipnUrl: SITE() + '/api/payments/ipn', successUrl: SITE() + '/app/#/facturation?paiement=retour', cancelUrl: SITE() + '/app/#/facturation?paiement=annule',
  });
  if (!r.ok) return fail(res, 502, r.error + ' Aucun montant n’a été débité.', r.indeterminate ? 'provider_timeout' : 'provider');
  return send(res, 200, { ok: true, redirect_url: r.redirectUrl, ref: pay.ref_command, amount_xof: pay.amount_xof });
}

async function ipn(req, res) {
  const raw = await readBody(req);
  const p = PT.parseParams(raw, req.headers['content-type']);
  const v = PT.verifyIpn(p, env('PAYTECH_API_KEY'), env('PAYTECH_API_SECRET'));
  if (!v.ok) { console.warn('[ipn] refusée :', v.reason); return fail(res, 401, 'Notification refusée.', 'signature'); }
  const type = String(p.type_event || '').trim();
  const ref = String(p.ref_command).trim();
  const eventKey = ref + ':' + type + ':' + String(p.token || '').slice(0, 60);
  if (type === 'sale_complete') {
    const bad = PT.checkSale(p, env('PAYTECH_ENV', 'prod'));
    if (bad) { await S.rpcService('srv_fail_payment', { p_ref: ref, p_event_key: eventKey + ':' + bad, p_payload: PT.publicPayload(p) }); return send(res, 200, { ok: false, error: bad }); }
    const amount = PT.amountOf(p.final_item_price || p.item_price);
    const r = await S.rpcService('srv_confirm_payment', { p_ref: ref, p_amount: amount, p_event_key: eventKey, p_method: String(p.payment_method || ''), p_payload: PT.publicPayload(p) });
    return send(res, 200, r);
  }
  if (type === 'sale_canceled') return send(res, 200, await S.rpcService('srv_fail_payment', { p_ref: ref, p_event_key: eventKey, p_payload: PT.publicPayload(p) }));
  return send(res, 200, { ok: true, ignored: type });
}

/* ---------------- Domaines ---------------- */
async function domainCheck(req, res) {
  const { jwt } = await requireUser(req);
  const b = await readJson(req);
  const id = String(b.domain_id || '');
  if (!/^[0-9a-f-]{36}$/.test(id)) return fail(res, 400, 'Domaine invalide.');
  // lecture avec le jeton du client : RLS garantit qu'il ne voit que SES domaines
  const rows = await S.selectUser('domains', 'select=id,hostname,kind,status,verification_token&id=eq.' + id, jwt);
  const d = rows && rows[0];
  if (!d || d.kind !== 'custom' || d.status === 'removed') return fail(res, 404, 'Domaine introuvable.');
  const r = await D.check(d);
  const reg = await D.registry(d.hostname).catch(() => null);
  if (reg) await S.rpcService('srv_domain_registry', { p_domain: d.id, p_registrar: reg.registrar, p_registered: reg.registered, p_expires: reg.expires });
  await S.rpcService('srv_domain_status', { p_domain: d.id, p_status: r.status, p_ssl: r.ssl, p_error: r.error, p_detail: r.detail });
  return send(res, 200, { ok: true, status: r.status, ssl: r.ssl, error: r.error });
}

/* ---------------- Accès privé propriétaire ---------------- */
async function ownerIssue(req, res) {
  const { user, jwt } = await requireUser(req);
  const rows = await S.selectUser('platform_admins', 'select=role&user_id=eq.' + user.id, jwt);
  if (!rows || !rows[0] || rows[0].role !== 'owner') return fail(res, 403, 'Accès réservé au propriétaire.', 'forbidden');
  const target = env('TERANGARESTO_OWNER_ACCEPT_URL');
  if (!target || !env('OWNER_SSO_PRIVATE_KEY')) return fail(res, 503, 'Accès TerangaResto non configuré.', 'config');
  const { token, payload } = SSO.sign({ issuer: '221-digital', audience: 'terangaresto', subject: user.email, ttl: 60, privateKeyPem: env('OWNER_SSO_PRIVATE_KEY') });
  console.info('[owner-sso] jeton émis vers TerangaResto', payload.jti.slice(0, 8));
  return send(res, 200, { ok: true, action: target, token, expires_in: 60 });
}

function htmlPage(res, status, title, text) {
  res.statusCode = status; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'"); res.setHeader('Referrer-Policy', 'no-referrer');
  res.end(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${R.esc(title)}</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;color:#0E1628}main{max-width:460px;padding:24px;text-align:center}a{color:#2F6BFF}</style></head><body><main><h1>${R.esc(title)}</h1><p>${R.esc(text)}</p><p><a href="/app/">Aller à la connexion</a></p></main></body></html>`);
}
async function ownerAccept(req, res) {
  if (req.method !== 'POST') return htmlPage(res, 405, 'Accès refusé', 'Méthode non autorisée.');
  const p = PT.parseParams(await readBody(req, 8192), req.headers['content-type']);
  const v = SSO.verify(p.token, { expectedIssuer: 'terangaresto', expectedAudience: '221-digital', publicKeyPem: env('TERANGARESTO_SSO_PUBLIC_KEY') });
  if (!v.ok) { console.warn('[owner-sso] jeton refusé :', v.reason); return htmlPage(res, 401, 'Accès refusé', 'Lien expiré ou invalide. Recommencez depuis l’administration TerangaResto.'); }
  const fresh = await S.rpcService('srv_consume_owner_token', { p_jti: v.payload.jti, p_issuer: 'terangaresto', p_audience: '221-digital', p_subject: v.payload.sub, p_exp: new Date(v.payload.exp * 1000).toISOString(), p_ip: clientIp(req) });
  if (fresh !== true) return htmlPage(res, 401, 'Accès refusé', 'Ce lien a déjà été utilisé.');
  const uid = await S.rpcService('srv_owner_user_by_email', { p_email: v.payload.sub });
  if (!uid) return htmlPage(res, 403, 'Accès refusé', 'Aucun compte propriétaire 221 Digital ne correspond à cette adresse.');
  const link = await S.magicLink(v.payload.sub, SITE() + '/app/#/admin');
  if (!link) return htmlPage(res, 502, 'Accès indisponible', 'Le service de connexion ne répond pas. Réessayez.');
  res.statusCode = 303; res.setHeader('Location', link); res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer');
  return res.end();
}

/* ---------------- Aiguillage ---------------- */
module.exports = async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const rq = url.searchParams.get('r');
  const route = (rq !== null ? rq : url.pathname.replace(/^\/api\/?/, '')).replace(/^\/+|\/+$/g, '');
  try {
    if (route === 'render' && req.method === 'GET') return await render(req, res, url);
    if (route === 'config' && req.method === 'GET') {
      return send(res, 200, { ok: true, supabaseUrl: env('SUPABASE_URL'), supabaseKey: env('SUPABASE_PUBLISHABLE_KEY') || env('SUPABASE_ANON_KEY'), rootDomain: '221.digital', mediaBase: mediaBase(), terangarestoAdmin: !!env('TERANGARESTO_OWNER_ACCEPT_URL') }, { 'Cache-Control': 'public, max-age=300' });
    }
    if (route === 't' && req.method === 'GET') return await track(req, res, url);
    if (route === 'admin/setup' && req.method === 'POST') {
      // installation d'un environnement vide : protégée par un jeton dédié (comparaison à temps constant)
      const tok = String(req.headers['x-setup-token'] || ''), exp = env('SETUP_TOKEN');
      if (!exp || tok.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(tok), Buffer.from(exp))) return fail(res, 403, 'Refusé.');
      return send(res, 200, { ok: true, steps: await require('../lib/setup').run(process.env) });
    }
    if (route === 'cron/daily' && req.method === 'GET') return await cronDaily(req, res);
    if (route === 'admin/health/run' && req.method === 'POST') { await requireAdmin(req, 'support'); return send(res, 200, { ok: true, ...(await runHealth()) }); }
    if (route === 'admin/config-status' && req.method === 'GET') { await requireAdmin(req, 'support'); return send(res, 200, { ok: true, status: configStatus() }); }
    if (route === 'admin/mail/process' && req.method === 'POST') { await requireAdmin(req, 'admin'); return send(res, 200, { ok: true, ...(await processCampaigns(20)) }); }
    if (route === 'admin/mail/test' && req.method === 'POST') {
      const { user } = await requireAdmin(req, 'admin'); const b = await readJson(req);
      const r = await M.send({ to: user.email, subject: '[TEST] ' + String(b.subject || '').slice(0, 180), text: String(b.body || '').slice(0, 20000) });
      if (!r.ok) return fail(res, r.notConfigured ? 503 : 502, r.error, r.notConfigured ? 'config' : 'provider');
      return send(res, 200, { ok: true, to: user.email });
    }
    if (route === 'webhooks/resend' && req.method === 'POST') {
      const raw = await readBody(req, 262144);
      if (!M.verifyWebhook(req.headers, raw, env('RESEND_WEBHOOK_SECRET'))) return fail(res, 401, 'Signature invalide.');
      const ev = JSON.parse(raw); const map = { 'email.delivered': 'delivered', 'email.bounced': 'bounced' };
      if (map[ev.type] && ev.data && ev.data.email_id) await S.rpcService('srv_email_event', { p_provider_id: ev.data.email_id, p_event: map[ev.type] });
      return send(res, 200, { ok: true });
    }
    if (route === 'payments/checkout' && req.method === 'POST') return await checkout(req, res);
    if (route === 'payments/ipn' && req.method === 'POST') return await ipn(req, res);
    if (route === 'domains/check' && req.method === 'POST') return await domainCheck(req, res);
    if (route === 'owner-sso/issue' && req.method === 'POST') return await ownerIssue(req, res);
    if (route === 'owner-sso/accept') return await ownerAccept(req, res);
    // ancien gestionnaire mono-site (contenu Blob existant) : conservé tant que ce contenu n'est pas exporté
    if (/^(content|hit|media\/[^/]+|auth\/.+|admin\/.+)$/.test(route)) return require('./_legacy')(req, res);
    if (route.startsWith('legacy/')) { req.url = '/api/' + route.slice(7) + (url.search ? url.search.replace(/([?&])r=[^&]*&?/, '$1') : ''); return require('./_legacy')(req, res); }
    return fail(res, 404, 'Route inconnue.', 'not_found');
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error('[api]', route, e.message);
    return fail(res, status, status >= 500 && !e.code ? 'Erreur serveur. Réessayez dans un instant.' : e.message, e.code || '');
  }
};
module.exports._internals = { hostOf, ROOT_HOSTS, configStatus };
