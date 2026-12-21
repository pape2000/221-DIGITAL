'use strict';
/* Contrôles techniques documentés. Chaque contrôle renvoie ok | warning | problem | down | skipped.
   Note globale = somme des points / somme des poids de TOUS les contrôles (un contrôle non effectué vaut 0) :
   la note ne peut donc jamais atteindre 100 si un contrôle n'a pas été exécuté. */
const S = require('./supa');
const M = require('./mail');
const CHECKS = [
  ['backend', 15, 'Fonction serveur Vercel répondant à cette requête'],
  ['database', 20, 'Appel RPC srv_ping (aller-retour base) ; > 800 ms = avertissement'],
  ['auth', 15, 'GET /auth/v1/health de Supabase Auth'],
  ['storage', 10, 'Lecture du compartiment site-media (API Storage)'],
  ['publication', 10, 'Lecture d’un site publié via get_published_site (si au moins un site est publié)'],
  ['domains', 5, 'Connexion à l’API Vercel (projet 221 Digital) pour les domaines'],
  ['payments', 10, 'Configuration PayTech présente (aucun paiement réel n’est déclenché)'],
  ['emails', 5, 'Fournisseur d’e-mails configuré et joignable'],
  ['crons', 5, 'Dernière tâche planifiée réussie il y a moins de 26 h'],
  ['queue', 5, 'Aucun message resté « en cours d’envoi » (traitement interrompu)'],
];
const POINTS = { ok: 1, warning: 0.5, problem: 0, down: 0, skipped: 0 };
let fetchImpl = (...a) => fetch(...a);
const _setFetch = (f) => { fetchImpl = f; };
async function timed(fn) { const t = Date.now(); try { const r = await fn(); return { ...r, latency: r.latency != null ? r.latency : Date.now() - t }; } catch (e) { return { status: 'down', detail: String(e.message || e).slice(0, 200), latency: Date.now() - t }; } }

async function runAll() {
  const c = S.cfg(); const out = {};
  out.backend = { status: 'ok', detail: 'Région ' + (process.env.VERCEL_REGION || 'locale'), latency: 0 };
  out.database = await timed(async () => { const t = Date.now(); await S.rpcService('srv_ping', {}); const l = Date.now() - t; return { status: l > 800 ? 'warning' : 'ok', detail: l + ' ms', latency: l }; });
  out.auth = await timed(async () => { const r = await fetchImpl(c.url + '/auth/v1/health', { headers: { apikey: c.anon } }); return { status: r.ok ? 'ok' : 'problem', detail: 'HTTP ' + r.status }; });
  // service de stockage : une lecture publique d'un objet absent doit être servie (réponse < 500)
  out.storage = await timed(async () => { const r = await fetchImpl(c.url + '/storage/v1/object/public/site-media/__sante__.txt', { headers: { apikey: c.anon } }); return { status: r.status < 500 ? 'ok' : 'problem', detail: 'Service de stockage HTTP ' + r.status }; });
  let probe = null; try { probe = await S.rpcService('srv_health_probe', {}); } catch (e) { probe = null; }
  out.publication = await timed(async () => {
    if (!probe) return { status: 'problem', detail: 'Sonde serveur indisponible' };
    if (!probe.published_host) return { status: 'skipped', detail: 'Aucun site publié à contrôler' };
    const snap = await S.rpcAnon('get_published_site', { p_host: probe.published_host });
    return { status: snap ? 'ok' : 'problem', detail: probe.published_host };
  });
  out.domains = (process.env.VERCEL_API_TOKEN && process.env.VERCEL_PROJECT_ID_221)
    ? await timed(async () => { const r = await fetchImpl('https://api.vercel.com/v9/projects/' + encodeURIComponent(process.env.VERCEL_PROJECT_ID_221) + (process.env.VERCEL_TEAM_ID_221 ? '?teamId=' + process.env.VERCEL_TEAM_ID_221 : ''), { headers: { Authorization: 'Bearer ' + process.env.VERCEL_API_TOKEN } }); return { status: r.ok ? 'ok' : 'problem', detail: 'HTTP ' + r.status }; })
    : { status: 'skipped', detail: 'Connexion Vercel non configurée' };
  out.payments = (process.env.PAYTECH_API_KEY && process.env.PAYTECH_API_SECRET) ? { status: 'ok', detail: 'Clés présentes, environnement ' + (process.env.PAYTECH_ENV || 'prod') } : { status: 'skipped', detail: 'PayTech non configuré' };
  out.emails = M.configured() ? await timed(async () => { const r = await fetchImpl('https://api.resend.com/domains', { headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY } }); return { status: r.ok ? 'ok' : 'problem', detail: 'HTTP ' + r.status }; }) : { status: 'skipped', detail: 'E-mails non configurés' };
  out.crons = !probe ? { status: 'problem', detail: 'Sonde serveur indisponible' } : !probe.last_cron ? { status: 'skipped', detail: 'Aucune exécution enregistrée' } : (() => {
    const age = (Date.now() - new Date(probe.last_cron.at)) / 3600000;
    return { status: !probe.last_cron.ok ? 'problem' : age > 26 ? 'warning' : 'ok', detail: 'Il y a ' + age.toFixed(1) + ' h' };
  })();
  out.queue = !probe ? { status: 'problem', detail: 'Sonde serveur indisponible' } : { status: probe.sending ? 'warning' : 'ok', detail: probe.sending ? probe.sending + ' message(s) restés en cours d’envoi' : 'File saine' };
  return out;
}
function score(results) {
  let got = 0, total = 0, executed = 0;
  for (const [k, w] of CHECKS) { total += w; const s = (results[k] || {}).status || 'skipped'; if (s !== 'skipped') executed++; got += w * (POINTS[s] || 0); }
  return { score: Math.round((got / total) * 100), executed, total: CHECKS.length };
}
module.exports = { CHECKS, runAll, score, _setFetch };
