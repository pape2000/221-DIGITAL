'use strict';
/* Domaines personnalisés : preuve de propriété (TXT), rattachement au projet Vercel de 221 Digital,
   contrôle de la configuration DNS et du certificat HTTPS. Aucune modification des DNS du client :
   l'interface lui indique les enregistrements à créer chez son registraire. */
const dns = require('dns').promises;

let fetchImpl = (...a) => fetch(...a);
let resolveTxt = (h) => dns.resolveTxt(h);
function _set({ fetch: f, txt }) { if (f) fetchImpl = f; if (txt) resolveTxt = txt; }

function vercel() {
  const token = process.env.VERCEL_API_TOKEN || '', project = process.env.VERCEL_PROJECT_ID_221 || '', team = process.env.VERCEL_TEAM_ID_221 || '';
  if (!token || !project) { const e = new Error('Connexion Vercel de 221 Digital non configurée.'); e.status = 503; e.code = 'config'; throw e; }
  const q = team ? '?teamId=' + encodeURIComponent(team) : '';
  const api = async (method, path, body) => {
    const r = await fetchImpl('https://api.vercel.com' + path + (path.includes('?') ? q.replace('?', '&') : q), { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, body: j };
  };
  return { api, project };
}

async function ownershipProved(hostname, token) {
  try {
    const recs = await resolveTxt('_221digital.' + hostname);
    return recs.some((parts) => parts.join('') === '221-verification=' + token);
  } catch (e) { return false; }
}

/* Une vérification complète ; renvoie le nouvel état à enregistrer */
async function check(domain) {
  const host = domain.hostname;
  if (!(await ownershipProved(host, domain.verification_token))) {
    return { status: 'pending', ssl: 'pending', error: 'Enregistrement TXT de vérification introuvable (la propagation DNS peut prendre jusqu’à quelques heures).', detail: { step: 'txt' } };
  }
  const { api, project } = vercel();
  let pd = await api('GET', `/v9/projects/${encodeURIComponent(project)}/domains/${encodeURIComponent(host)}`);
  if (pd.status === 404) {
    const add = await api('POST', `/v10/projects/${encodeURIComponent(project)}/domains`, { name: host });
    if (add.status >= 400 && !(add.body.error && add.body.error.code === 'domain_already_in_use_by_project')) {
      const code = add.body.error && add.body.error.code;
      return { status: 'error', ssl: 'pending', error: code === 'domain_already_in_use' ? 'Ce domaine est déjà utilisé par un autre projet Vercel.' : 'Rattachement du domaine refusé par l’hébergeur.', detail: { step: 'attach', code: code || add.status } };
    }
    pd = await api('GET', `/v9/projects/${encodeURIComponent(project)}/domains/${encodeURIComponent(host)}`);
  }
  if (pd.status >= 400) return { status: 'error', ssl: 'pending', error: 'Hébergeur injoignable, nouvel essai plus tard.', detail: { step: 'attach', code: pd.status } };
  if (pd.body.verified === false) {
    await api('POST', `/v9/projects/${encodeURIComponent(project)}/domains/${encodeURIComponent(host)}/verify`);
    return { status: 'verifying', ssl: 'pending', error: 'Vérification en cours chez l’hébergeur.', detail: { step: 'vercel_verify', verification: pd.body.verification || [] } };
  }
  const conf = await api('GET', `/v6/domains/${encodeURIComponent(host)}/config`);
  if (conf.status >= 400) return { status: 'verifying', ssl: 'pending', error: 'Contrôle DNS indisponible, nouvel essai plus tard.', detail: { step: 'config', code: conf.status } };
  if (conf.body.misconfigured) return { status: 'verifying', ssl: 'pending', error: 'Les enregistrements DNS ne pointent pas encore vers 221 Digital.', detail: { step: 'dns' } };
  return { status: 'active', ssl: 'active', error: null, detail: { step: 'done' } };
}

/* Registre public (RDAP) : registraire et dates réelles d'enregistrement / d'expiration */
async function registry(hostname) {
  const parts = hostname.split('.'); const apex = parts.slice(-2).join('.');
  const r = await fetchImpl('https://rdap.org/domain/' + encodeURIComponent(apex), { headers: { Accept: 'application/rdap+json' }, redirect: 'follow' });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null); if (!j) return null;
  const ev = (a) => ((j.events || []).find((e) => e.eventAction === a) || {}).eventDate || null;
  const ent = (j.entities || []).find((e) => (e.roles || []).includes('registrar'));
  const name = ent && Array.isArray(ent.vcardArray) && ((ent.vcardArray[1] || []).find((v) => v[0] === 'fn') || [])[3];
  return { registrar: name || null, registered: ev('registration'), expires: ev('expiration') };
}

async function detach(hostname) {
  const { api, project } = vercel();
  const r = await api('DELETE', `/v9/projects/${encodeURIComponent(project)}/domains/${encodeURIComponent(hostname)}`);
  return r.status < 400 || r.status === 404;
}

module.exports = { check, detach, registry, ownershipProved, _set };
