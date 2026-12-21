'use strict';
/* E-mails de 221 Digital via Resend (compte et domaine d'envoi propres à 221 Digital).
   Sans clé configurée, aucun envoi n'est tenté et l'état « non configuré » est renvoyé. */
const crypto = require('crypto');
let fetchImpl = (...a) => fetch(...a);
const _setFetch = (f) => { fetchImpl = f; };
const configured = () => !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* Le corps est saisi en texte simple : il est échappé, puis mis en forme (paragraphes, liens https) */
function textToHtml(text) {
  return String(text || '').split(/\n{2,}/).map((p) => '<p style="margin:0 0 14px">' + esc(p.trim()).replace(/\n/g, '<br>').replace(/(https:\/\/[^\s<]+)/g, '<a href="$1">$1</a>') + '</p>').join('');
}
function layout(subject, text) {
  return `<!DOCTYPE html><html lang="fr"><body style="margin:0;background:#F5F7FB;font-family:Arial,sans-serif;color:#0E1628"><div style="max-width:560px;margin:0 auto;padding:24px"><div style="font-weight:800;font-size:20px;color:#142C6E;margin-bottom:16px">221 <span style="color:#2F6BFF">Digital</span></div><div style="background:#fff;border-radius:12px;padding:24px;font-size:15px;line-height:1.6"><h1 style="font-size:19px;margin:0 0 14px">${esc(subject)}</h1>${textToHtml(text)}</div><p style="font-size:12px;color:#5B6780;margin-top:16px">221 Digital · Dakar, Sénégal</p></div></body></html>`;
}
async function send({ to, subject, text, idempotencyKey }) {
  if (!configured()) return { ok: false, notConfigured: true, error: 'Service d’e-mail non configuré (RESEND_API_KEY, EMAIL_FROM).' };
  try {
    const r = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, html: layout(subject, text), text }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.id) return { ok: false, error: (j && (j.message || j.name)) || 'Refus du fournisseur (' + r.status + ')', retryable: r.status === 429 || r.status >= 500 };
    return { ok: true, id: j.id };
  } catch (e) { return { ok: false, error: 'Fournisseur injoignable', retryable: true }; }
}
/* Webhook Resend (format Svix) : signature HMAC-SHA256 de « id.timestamp.corps », horodatage ≤ 5 min */
function verifyWebhook(headers, rawBody, secret, now = Date.now()) {
  if (!secret) return false;
  const id = headers['svix-id'], ts = headers['svix-timestamp'], sig = String(headers['svix-signature'] || '');
  if (!id || !ts || !sig || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
  const expected = crypto.createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`).digest('base64');
  return sig.split(' ').some((s) => { const v = s.split(',')[1] || ''; const a = Buffer.from(v), b = Buffer.from(expected); return a.length === b.length && crypto.timingSafeEqual(a, b); });
}
module.exports = { send, configured, verifyWebhook, textToHtml, layout, _setFetch };
