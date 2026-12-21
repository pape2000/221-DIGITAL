'use strict';
/* Tests serveur : rendu sûr, thèmes, PayTech (signature, idempotence côté API), accès privé (jetons),
   domaines (Vercel simulé), aiguillage de l'API. Les services externes sont SIMULÉS ici ;
   la base est testée séparément (supabase/tests/test_db.py). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), { Readable } = require('stream');
const R = require('../lib/render');
const PT = require('../lib/paytech');
const SSO = require('../lib/owner-sso');
const D = require('../lib/domains');
const S = require('../lib/supa');

const themes = fs.readdirSync(path.join(__dirname, '..', 'themes')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'themes', f))));
const snapOf = (t, extra) => ({ site: Object.assign({ name: 'Démo', settings: t.definition.defaults.settings, navigation: t.definition.defaults.navigation, branding: true }, extra || {}), theme: { tokens: t.definition.tokens, version: t.version }, pages: t.definition.defaults.pages.map((p) => ({ ...p, sections: p.sections.map((s, i) => ({ id: 's' + i, ...s })) })), rev: 1 });

test('chaque thème rend toutes ses pages, sans script', () => {
  for (const t of themes) for (const p of t.definition.defaults.pages) {
    const html = R.renderPage(snapOf(t), p.path, { mediaBase: 'https://x/' });
    assert.ok(html && html.startsWith('<!DOCTYPE html>'), t.slug + p.path);
    assert.ok(!/<script/i.test(html), 'script dans ' + t.slug);
    assert.ok(html.includes(t.definition.tokens.colors.primary), 'jetons du thème');
  }
});
test('le texte saisi par le client est échappé (pas d’injection HTML)', () => {
  const t = themes[0]; const s = snapOf(t);
  s.pages[0].sections[0].content.title = '<img src=x onerror=alert(1)>"\'';
  s.site.settings = { identity: { name: '<script>alert(1)</script>' } };
  const html = R.renderPage(s, '/', {});
  assert.ok(!html.includes('<img src=x'), 'balise non échappée');
  assert.ok(!html.includes('<script>alert'), 'script non échappé');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});
test('les liens dangereux sont neutralisés', () => {
  const t = themes[0]; const s = snapOf(t);
  s.pages[0].sections[0].content.buttons = [{ label: 'Clic', url: 'javascript:alert(1)' }, { label: 'Ok', url: '/contact' }];
  s.site.navigation = [{ label: 'X', url: 'data:text/html,<b>' }, { label: 'Accueil', url: '/' }];
  const html = R.renderPage(s, '/', {});
  assert.ok(!/javascript:/i.test(html) && !/data:text/i.test(html));
  assert.ok(html.includes('href="/contact"'));
});
test('les images ne proviennent que du stockage de la plateforme ou de https', () => {
  const t = themes[0]; const s = snapOf(t);
  s.pages[0].sections[0].content.image = 'media:WS/abc.webp';
  const html = R.renderPage(s, '/', { mediaBase: 'https://cdn.example/m/' });
  assert.ok(html.includes('https://cdn.example/m/WS/abc.webp'));
  s.pages[0].sections[0].content.image = 'http://insecure/x.png';
  assert.ok(!R.renderPage(s, '/', {}).includes('insecure'));
});
test('la personnalisation du client surcharge le thème sans le modifier', () => {
  const t = themes[0]; const before = JSON.stringify(t.definition.tokens);
  const s = snapOf(t); s.site.settings = { ...s.site.settings, design: { colors: { primary: '#FF0055' }, fonts: { heading: 'Lora' } } };
  const html = R.renderPage(s, '/', {});
  assert.ok(html.includes('--c-primary:#FF0055') && html.includes("'Lora'"));
  assert.strictEqual(JSON.stringify(t.definition.tokens), before);
  s.site.settings.design.colors.primary = 'red;}body{display:none';
  assert.ok(R.renderPage(s, '/', {}).includes('--c-primary:' + t.definition.tokens.colors.primary));
});
test('page inconnue → null ; mention 221 Digital selon la formule', () => {
  const t = themes[0];
  assert.strictEqual(R.renderPage(snapOf(t), '/nexiste-pas', {}), null);
  assert.ok(R.renderPage(snapOf(t), '/', {}).includes('Site créé avec'));
  assert.ok(!R.renderPage(snapOf(t, { branding: false }), '/', {}).includes('Site créé avec'));
});

const KEY = 'pk_test_221', SECRET = 'sk_test_221';
test('IPN PayTech : HMAC valide accepté, falsifié refusé', () => {
  const p = { ref_command: '221-x', final_item_price: '12000', hmac_compute: PT._hmac('12000|221-x|' + KEY, SECRET) };
  assert.deepStrictEqual(PT.verifyIpn(p, KEY, SECRET), { ok: true, method: 'hmac' });
  assert.strictEqual(PT.verifyIpn({ ...p, final_item_price: '1' }, KEY, SECRET).ok, false);
  assert.strictEqual(PT.verifyIpn({ ...p, hmac_compute: 'f'.repeat(64) }, KEY, SECRET).ok, false);
  assert.strictEqual(PT.verifyIpn({ ref_command: 'x' }, KEY, SECRET).ok, false);
  assert.strictEqual(PT.verifyIpn(p, '', '').ok, false, 'sans configuration rien n’est accepté');
});
test('IPN PayTech : méthode SHA-256 des clés', () => {
  const p = { ref_command: 'r', api_key_sha256: PT._sha256(KEY), api_secret_sha256: PT._sha256(SECRET) };
  assert.strictEqual(PT.verifyIpn(p, KEY, SECRET).ok, true);
  assert.strictEqual(PT.verifyIpn({ ...p, api_secret_sha256: PT._sha256('autre') }, KEY, SECRET).ok, false);
});
test('montants et contrôles de vente', () => {
  assert.strictEqual(PT.amountOf('12,000'), 12000); assert.strictEqual(PT.amountOf('12000.00'), 12000); assert.strictEqual(PT.amountOf('12a'), null);
  assert.strictEqual(PT.checkSale({ currency: 'EUR' }, 'prod'), 'devise'); assert.strictEqual(PT.checkSale({ env: 'test' }, 'prod'), 'environnement'); assert.strictEqual(PT.checkSale({ currency: 'XOF', env: 'prod' }, 'prod'), null);
  assert.ok(!('hmac_compute' in PT.publicPayload({ hmac_compute: 'x', ref_command: 'r', client_phone: '771234567' })));
  assert.strictEqual(PT.publicPayload({ client_phone: '771234567' }).client_phone, '•••••••67');
});

const A = SSO.generateKeyPair(), B = SSO.generateKeyPair();
test('jeton propriétaire : signé par TerangaResto, accepté par 221 Digital', () => {
  const { token } = SSO.sign({ issuer: 'terangaresto', audience: '221-digital', subject: 'Owner@Ex.com', privateKeyPem: A.privateKeyPem });
  const v = SSO.verify(token, { expectedIssuer: 'terangaresto', expectedAudience: '221-digital', publicKeyPem: A.publicKeyPem });
  assert.ok(v.ok); assert.strictEqual(v.payload.sub, 'owner@ex.com');
});
test('jeton propriétaire : mauvaise clé, audience, émetteur, expiration, altération → refus', () => {
  const { token } = SSO.sign({ issuer: 'terangaresto', audience: '221-digital', subject: 'o@ex.com', privateKeyPem: A.privateKeyPem });
  const o = { expectedIssuer: 'terangaresto', expectedAudience: '221-digital', publicKeyPem: A.publicKeyPem };
  assert.strictEqual(SSO.verify(token, { ...o, publicKeyPem: B.publicKeyPem }).reason, 'signature');
  assert.strictEqual(SSO.verify(token, { ...o, expectedAudience: 'terangaresto' }).reason, 'audience');
  assert.strictEqual(SSO.verify(token, { ...o, expectedIssuer: '221-digital' }).reason, 'émetteur');
  assert.strictEqual(SSO.verify(token, { ...o, now: Date.now() + 61000 }).reason, 'expiré');
  const [h, p, s] = token.split('.');
  const forged = JSON.parse(Buffer.from(p, 'base64')); forged.sub = 'pirate@ex.com';
  const p2 = Buffer.from(JSON.stringify(forged)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  assert.strictEqual(SSO.verify([h, p2, s].join('.'), o).reason, 'signature');
  assert.strictEqual(SSO.verify('abc', o).reason, 'format');
  assert.throws(() => SSO.sign({ issuer: 'terangaresto', audience: 'terangaresto', subject: 'o@ex.com', privateKeyPem: A.privateKeyPem }));
});

test('domaines : TXT absent → en attente ; TXT + Vercel OK → actif ; conflit → erreur', async () => {
  process.env.VERCEL_API_TOKEN = 't'; process.env.VERCEL_PROJECT_ID_221 = 'prj_221';
  const dom = { hostname: 'client.sn', verification_token: 'abc' };
  D._set({ txt: async () => [] });
  assert.strictEqual((await D.check(dom)).status, 'pending');
  const calls = [];
  D._set({ txt: async () => [['221-verification=abc']], fetch: async (u, o) => { calls.push(o.method + ' ' + u.replace('https://api.vercel.com', '')); const j = (b, s = 200) => ({ status: s, json: async () => b });
    if (o.method === 'GET' && u.includes('/v9/projects/') && calls.filter((c) => c.startsWith('GET /v9')).length === 1) return j({}, 404);
    if (o.method === 'POST' && u.includes('/v10/projects/')) return j({ name: 'client.sn' });
    if (u.includes('/v9/projects/')) return j({ verified: true });
    if (u.includes('/config')) return j({ misconfigured: false });
    return j({}, 500); } });
  const r = await D.check(dom);
  assert.strictEqual(r.status, 'active', JSON.stringify(r));
  assert.ok(calls.some((c) => c.startsWith('POST /v10/projects/prj_221/domains')));
  D._set({ fetch: async (u, o) => ({ status: o.method === 'POST' ? 409 : 404, json: async () => (o.method === 'POST' ? { error: { code: 'domain_already_in_use' } } : {}) }) });
  assert.strictEqual((await D.check(dom)).status, 'error');
});

/* ---------- API de bout en bout avec Supabase et PayTech simulés ---------- */
function mkReq(method, url, body, headers) { const r = Readable.from(body ? [Buffer.from(body)] : []); r.method = method; r.url = url; r.headers = Object.assign({ host: 'www.221.digital' }, headers || {}); return r; }
function mkRes() { const res = { headers: {}, statusCode: 200, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b || ''; this.done && this.done(); } }; return res; }
async function call(api, req) { const res = mkRes(); await api(req, res); return res; }
process.env.SUPABASE_URL = 'https://sb.test'; process.env.SUPABASE_PUBLISHABLE_KEY = 'anon'; process.env.SUPABASE_SECRET_KEY = 'secret';
process.env.PAYTECH_API_KEY = KEY; process.env.PAYTECH_API_SECRET = SECRET; process.env.PAYTECH_ENV = 'prod';
process.env.TERANGARESTO_SSO_PUBLIC_KEY = A.publicKeyPem; process.env.OWNER_SSO_PRIVATE_KEY = B.privateKeyPem; process.env.TERANGARESTO_OWNER_ACCEPT_URL = 'https://www.terangaresto.com/acces-proprietaire';
const api = require('../api/index.js');
const rpcLog = [];
let published = null;
const usedJti = new Set();
S.setFetch(async (u, o) => {
  const body = o.body ? JSON.parse(o.body) : null; const key = o.headers.apikey; const auth = o.headers.Authorization;
  const j = (b, s = 200) => ({ ok: s < 400, status: s, text: async () => JSON.stringify(b) });
  const path = u.replace('https://sb.test', '');
  rpcLog.push({ path, key, auth, body });
  if (path === '/auth/v1/user') return auth === 'Bearer ' + 'a.b.c' ? j({ id: 'u1', email: 'owner@221.digital' }) : j({ msg: 'invalid' }, 401);
  if (path === '/rest/v1/rpc/get_published_site') return j(body.p_host === 'awa.221.digital' ? published : null);
  if (path === '/rest/v1/rpc/srv_create_payment') return key === 'secret' ? j({ id: 'p1', ref_command: '221-r1', amount_xof: 12000, plan_id: 'pro', period: 'month' }) : j({}, 403);
  if (path === '/rest/v1/rpc/srv_confirm_payment') return j({ ok: true, invoice: '221D-2026-000001' });
  if (path === '/rest/v1/rpc/srv_fail_payment') return j({ ok: true });
  if (path.startsWith('/rest/v1/platform_admins')) return j([{ role: 'owner' }]);
  if (path === '/rest/v1/rpc/srv_consume_owner_token') { const f = !usedJti.has(body.p_jti); usedJti.add(body.p_jti); return j(f); }
  if (path === '/rest/v1/rpc/srv_owner_user_by_email') return j(body.p_email === 'owner@221.digital' ? 'u1' : null);
  if (path === '/auth/v1/admin/generate_link') return key === 'secret' ? j({ action_link: 'https://sb.test/auth/v1/verify?token=x' }) : j({}, 403);
  return j({ message: 'inconnu ' + path }, 404);
});
const realFetch = global.fetch;

test('API rendu : site publié servi par son sous-domaine, avec CSP sans script', async () => {
  published = { ...snapOf(themes[0]), rev: 3 };
  const r = await call(api, mkReq('GET', '/api/index?r=render&p=/services', null, { host: 'awa.221.digital' }));
  assert.strictEqual(r.statusCode, 200); assert.ok(r.body.includes('<!DOCTYPE html>'));
  assert.ok(/script-src|default-src 'none'/.test(r.headers['content-security-policy']));
  const r404 = await call(api, mkReq('GET', '/api/index?r=render&p=/', null, { host: 'inconnu.221.digital' }));
  assert.strictEqual(r404.statusCode, 404);
  const p404 = await call(api, mkReq('GET', '/api/index?r=render&p=/absente', null, { host: 'awa.221.digital' }));
  assert.strictEqual(p404.statusCode, 404);
});
test('API paiement : session obligatoire ; montant décidé par la base ; secret jamais renvoyé', async () => {
  const no = await call(api, mkReq('POST', '/api/payments/checkout', '{}', {}));
  assert.strictEqual(no.statusCode, 401);
  global.fetch = async (u, o) => { assert.ok(u.startsWith('https://paytech.sn/')); const b = JSON.parse(o.body); assert.strictEqual(b.item_price, 12000); assert.strictEqual(b.ipn_url, 'https://www.221.digital/api/payments/ipn'); return { ok: true, status: 200, json: async () => ({ success: 1, redirect_url: 'https://paytech.sn/payment/checkout/tok', token: 'tok' }) }; };
  const r = await call(api, mkReq('POST', '/api/payments/checkout', JSON.stringify({ workspace_id: 'w1', plan: 'pro', period: 'month', amount: 1 }), { authorization: 'Bearer a.b.c' }));
  global.fetch = realFetch;
  assert.strictEqual(r.statusCode, 200, r.body); const j = JSON.parse(r.body);
  assert.strictEqual(j.amount_xof, 12000); assert.ok(!r.body.includes('secret') && !r.body.includes(SECRET));
});
test('API IPN : signature invalide refusée ; valide → confirmation serveur', async () => {
  const bad = await call(api, mkReq('POST', '/api/payments/ipn', 'type_event=sale_complete&ref_command=221-r1&final_item_price=12000&hmac_compute=00', { 'content-type': 'application/x-www-form-urlencoded' }));
  assert.strictEqual(bad.statusCode, 401);
  const body = new URLSearchParams({ type_event: 'sale_complete', ref_command: '221-r1', final_item_price: '12000', currency: 'XOF', env: 'prod', token: 'tok', payment_method: 'Wave', hmac_compute: PT._hmac('12000|221-r1|' + KEY, SECRET) }).toString();
  rpcLog.length = 0;
  const ok = await call(api, mkReq('POST', '/api/payments/ipn', body, { 'content-type': 'application/x-www-form-urlencoded' }));
  assert.strictEqual(ok.statusCode, 200); assert.strictEqual(JSON.parse(ok.body).invoice, '221D-2026-000001');
  const c = rpcLog.find((x) => x.path === '/rest/v1/rpc/srv_confirm_payment');
  assert.strictEqual(c.key, 'secret'); assert.strictEqual(c.body.p_amount, 12000); assert.ok(!JSON.stringify(c.body.p_payload).includes('hmac'));
});
test('API accès privé : jeton TerangaResto → lien de connexion 221 ; rejeu refusé', async () => {
  const { token } = SSO.sign({ issuer: 'terangaresto', audience: '221-digital', subject: 'owner@221.digital', privateKeyPem: A.privateKeyPem });
  const r = await call(api, mkReq('POST', '/api/owner-sso/accept', 'token=' + token, { 'content-type': 'application/x-www-form-urlencoded' }));
  assert.strictEqual(r.statusCode, 303); assert.ok(r.headers.location.startsWith('https://sb.test/auth/v1/verify'));
  const replay = await call(api, mkReq('POST', '/api/owner-sso/accept', 'token=' + token, { 'content-type': 'application/x-www-form-urlencoded' }));
  assert.strictEqual(replay.statusCode, 401);
  const getr = await call(api, mkReq('GET', '/api/owner-sso/accept?token=' + token));
  assert.strictEqual(getr.statusCode, 405);
  const other = SSO.sign({ issuer: 'terangaresto', audience: '221-digital', subject: 'client@ex.com', privateKeyPem: A.privateKeyPem });
  const r2 = await call(api, mkReq('POST', '/api/owner-sso/accept', 'token=' + other.token, { 'content-type': 'application/x-www-form-urlencoded' }));
  assert.strictEqual(r2.statusCode, 403);
  const forged = SSO.sign({ issuer: 'terangaresto', audience: '221-digital', subject: 'owner@221.digital', privateKeyPem: B.privateKeyPem });
  assert.strictEqual((await call(api, mkReq('POST', '/api/owner-sso/accept', 'token=' + forged.token, { 'content-type': 'application/x-www-form-urlencoded' }))).statusCode, 401);
});
test('API accès privé : émission vers TerangaResto réservée au propriétaire connecté', async () => {
  assert.strictEqual((await call(api, mkReq('POST', '/api/owner-sso/issue', '{}', {}))).statusCode, 401);
  const r = await call(api, mkReq('POST', '/api/owner-sso/issue', '{}', { authorization: 'Bearer a.b.c' }));
  assert.strictEqual(r.statusCode, 200); const j = JSON.parse(r.body);
  const v = SSO.verify(j.token, { expectedIssuer: '221-digital', expectedAudience: 'terangaresto', publicKeyPem: B.publicKeyPem });
  assert.ok(v.ok && v.payload.sub === 'owner@221.digital');
});
test('robots.txt et sitemap.xml par site client', async () => {
  published = { ...snapOf(themes[0]), rev: 3 };
  const r = await call(api, mkReq('GET', '/api/index?r=render&p=/sitemap.xml', null, { host: 'awa.221.digital' }));
  assert.ok(r.body.includes('<loc>https://awa.221.digital/services</loc>'));
  const rb = await call(api, mkReq('GET', '/api/index?r=render&p=/robots.txt', null, { host: 'awa.221.digital' }));
  assert.ok(rb.body.includes('Sitemap: https://awa.221.digital/sitemap.xml'));
  published.site.settings = { seo: { noindex: true } };
  assert.ok((await call(api, mkReq('GET', '/api/index?r=render&p=/robots.txt', null, { host: 'awa.221.digital' }))).body.includes('Disallow: /'));
});
test('adresse de prévisualisation /s/<site>/ : liens internes préfixés, pixel avec hôte', async () => {
  published = { ...snapOf(themes[0]), rev: 3 };
  const r = await call(api, mkReq('GET', '/api/index?r=render&site=awa&p=/', null, { host: 'test.vercel.app' }));
  assert.strictEqual(r.statusCode, 200); assert.ok(r.body.includes('href="/s/awa/services"')); assert.ok(r.body.includes('&amp;h=awa.221.digital'));
});
test('pixel de fréquentation : empreinte serveur, robots ignorés', async () => {
  rpcLog.length = 0;
  const r = await call(api, mkReq('GET', '/api/t?p=%2Fcontact&h=awa.221.digital', null, { 'user-agent': 'Mozilla/5.0 (iPhone) Mobile', 'x-real-ip': '1.2.3.4' }));
  assert.strictEqual(r.headers['content-type'], 'image/gif');
  const c = rpcLog.find((x) => x.path === '/rest/v1/rpc/srv_track');
  assert.ok(c && c.key === 'secret' && /^[a-f0-9]{32}$/.test(c.body.p_visitor) && c.body.p_device === 'mobile' && c.body.p_path === '/contact');
  assert.ok(!JSON.stringify(c.body).includes('1.2.3.4'), 'aucune IP stockée');
  rpcLog.length = 0; await call(api, mkReq('GET', '/api/t?p=/', null, { 'user-agent': 'Googlebot/2.1' }));
  assert.ok(!rpcLog.some((x) => x.path === '/rest/v1/rpc/srv_track'));
});
test('santé : la note ne peut pas atteindre 100 si un contrôle n’est pas effectué', () => {
  const H = require('../lib/health');
  const all = Object.fromEntries(H.CHECKS.map(([k]) => [k, { status: 'ok' }]));
  assert.strictEqual(H.score(all).score, 100);
  assert.ok(H.score({ ...all, emails: { status: 'skipped' } }).score < 100);
  assert.ok(H.score({ ...all, database: { status: 'down' } }).score <= 80);
  assert.strictEqual(H.score({ ...all, database: { status: 'down' } }).executed, H.CHECKS.length);
});
test('webhook e-mail : signature Svix vérifiée', () => {
  const M = require('../lib/mail'); const crypto = require('crypto');
  const secret = 'whsec_' + Buffer.from('cle-de-test').toString('base64'); const ts = String(Math.floor(Date.now() / 1000)); const body = '{"type":"email.delivered"}';
  const sig = crypto.createHmac('sha256', Buffer.from('cle-de-test')).update(`m1.${ts}.${body}`).digest('base64');
  assert.ok(M.verifyWebhook({ 'svix-id': 'm1', 'svix-timestamp': ts, 'svix-signature': 'v1,' + sig }, body, secret));
  assert.ok(!M.verifyWebhook({ 'svix-id': 'm1', 'svix-timestamp': ts, 'svix-signature': 'v1,' + sig }, body + ' ', secret));
  assert.ok(!M.verifyWebhook({ 'svix-id': 'm1', 'svix-timestamp': String(+ts - 900), 'svix-signature': 'v1,' + sig }, body, secret));
  assert.ok(!M.textToHtml('<script>x</script>').includes('<script>'));
});
test('e-mail non configuré : aucun envoi, erreur explicite', async () => {
  const M = require('../lib/mail'); delete process.env.RESEND_API_KEY;
  const r = await M.send({ to: 'a@b.c', subject: 's', text: 't' }); assert.ok(r.notConfigured && !r.ok);
});
