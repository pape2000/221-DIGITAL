'use strict';
/* PayTech — paiements de 221 Digital (clés et compte PayTech PROPRES à 221 Digital).
   Vérification IPN : HMAC-SHA256 de « montant|ref_command|API_KEY » signé avec API_SECRET ;
   à défaut, empreintes SHA-256 des deux clés (méthode alternative documentée par PayTech).
   Un paiement n'est jamais considéré comme réussi sur la seule foi du navigateur. */
const crypto = require('crypto');

const norm = (v) => String(v == null ? '' : v).trim();
function amountOf(v) {
  let s = norm(v).replace(/\s+/g, '');
  if (!s) return null;
  if (/^\d{1,3}(?:,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
  if (/^\d+\.0+$/.test(s)) s = s.slice(0, s.indexOf('.'));
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s); return Number.isSafeInteger(n) ? n : null;
}
function safeEq(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (m, k) => crypto.createHmac('sha256', k).update(m).digest('hex');

function parseParams(raw, contentType) {
  raw = String(raw || '');
  const ct = String(contentType || '').toLowerCase();
  const flat = (o) => { const out = {}; if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) if (v != null && typeof v !== 'object') out[k] = String(v); return out; };
  if (ct.includes('application/json') || (raw.trim().startsWith('{') && !raw.includes('='))) { try { return flat(JSON.parse(raw)); } catch (e) { /* formulaire */ } }
  return Object.fromEntries(new URLSearchParams(raw));
}

function verifyIpn(p, apiKey, apiSecret) {
  if (!apiKey || !apiSecret) return { ok: false, reason: 'configuration PayTech absente' };
  const ref = norm(p.ref_command);
  if (!ref) return { ok: false, reason: 'ref_command manquant' };
  const h = norm(p.hmac_compute);
  if (h) {
    const amount = norm(p.final_item_price) || norm(p.item_price);
    if (!amount) return { ok: false, reason: 'HMAC sans montant' };
    return safeEq(h.toLowerCase(), hmac(`${amount}|${ref}|${apiKey}`, apiSecret)) ? { ok: true, method: 'hmac' } : { ok: false, reason: 'HMAC invalide' };
  }
  const k = norm(p.api_key_sha256).toLowerCase(), s = norm(p.api_secret_sha256).toLowerCase();
  if (k && s && safeEq(k, sha256(apiKey)) && safeEq(s, sha256(apiSecret))) return { ok: true, method: 'sha256' };
  return { ok: false, reason: 'signature absente ou invalide' };
}

/* Contrôles d'une vente : devise et environnement attendus */
function checkSale(p, envExpected) {
  const cur = norm(p.currency).toUpperCase(); if (cur && cur !== 'XOF') return 'devise';
  const env = norm(p.env).toLowerCase(); if (env && envExpected && env !== envExpected) return 'environnement';
  return null;
}

/* Données publiques de l'IPN conservées (jamais les empreintes ni la signature) */
function publicPayload(p) {
  const keep = ['type_event', 'ref_command', 'item_price', 'final_item_price', 'currency', 'payment_method', 'client_phone', 'env', 'token'];
  const out = {}; for (const k of keep) if (p[k] != null) out[k] = String(p[k]).slice(0, 200);
  if (out.client_phone) out.client_phone = out.client_phone.replace(/\d(?=\d{2})/g, '•');
  return out;
}

async function requestPayment({ apiKey, apiSecret, env, payment, itemName, ipnUrl, successUrl, cancelUrl, fetchImpl, timeoutMs }) {
  const f = fetchImpl || fetch;
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), timeoutMs || 15000);
  try {
    const r = await f('https://paytech.sn/api/payment/request-payment', {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', API_KEY: apiKey, API_SECRET: apiSecret },
      body: JSON.stringify({ item_name: itemName, item_price: payment.amount_xof, currency: 'XOF', ref_command: payment.ref_command, command_name: itemName, env: env || 'prod', ipn_url: ipnUrl, success_url: successUrl, cancel_url: cancelUrl, custom_field: JSON.stringify({ payment_id: payment.id }) }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || +j.success !== 1 || !j.redirect_url) return { ok: false, error: 'PayTech a refusé la demande.', status: r.status };
    return { ok: true, redirectUrl: j.redirect_url, token: j.token || '' };
  } catch (e) {
    return { ok: false, error: ctl.signal.aborted ? 'PayTech ne répond pas.' : 'PayTech injoignable.', indeterminate: true };
  } finally { clearTimeout(to); }
}

module.exports = { parseParams, verifyIpn, checkSale, amountOf, publicPayload, requestPayment, _hmac: hmac, _sha256: sha256 };
