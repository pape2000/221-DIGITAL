'use strict';
/* Accès privé entre les administrations TerangaResto ⇄ 221 Digital (propriétaire uniquement).
   Ce n'est PAS un partage de session : chaque produit garde ses cookies et ses comptes.
   L'émetteur (produit A) signe un jeton Ed25519 très court (60 s, usage unique, audience précise)
   après avoir vérifié côté serveur que l'utilisateur est son propriétaire ; le récepteur (produit B)
   vérifie la signature avec la clé PUBLIQUE de A, l'audience, l'expiration, l'usage unique (base),
   puis vérifie que l'adresse correspond à SON propre propriétaire avant d'ouvrir SA propre session.
   Format : base64url(en-tête).base64url(charge).base64url(signature) — compatible JWT EdDSA. */
const crypto = require('crypto');

const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const ISSUERS = ['terangaresto', '221-digital'];
const MAX_TTL = 120;

function loadKey(pem, kind) {
  if (!pem) throw new Error('clé ' + kind + ' absente');
  const text = String(pem).includes('BEGIN') ? String(pem).replace(/\\n/g, '\n') : Buffer.from(pem, 'base64').toString('utf8');
  return kind === 'privée' ? crypto.createPrivateKey(text) : crypto.createPublicKey(text);
}

function sign({ issuer, audience, subject, ttl = 60, privateKeyPem, now = Date.now() }) {
  if (!ISSUERS.includes(issuer) || !ISSUERS.includes(audience) || issuer === audience) throw new Error('émetteur ou audience invalide');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(subject || ''))) throw new Error('adresse invalide');
  const t = Math.min(MAX_TTL, Math.max(10, ttl | 0));
  const header = { alg: 'EdDSA', typ: 'JWT', kid: issuer };
  const iat = Math.floor(now / 1000);
  const payload = { iss: issuer, aud: audience, sub: String(subject).toLowerCase(), iat, exp: iat + t, jti: crypto.randomBytes(18).toString('hex'), purpose: 'owner-admin-access' };
  const data = b64u(JSON.stringify(header)) + '.' + b64u(JSON.stringify(payload));
  const sig = crypto.sign(null, Buffer.from(data), loadKey(privateKeyPem, 'privée'));
  return { token: data + '.' + b64u(sig), payload };
}

function verify(token, { expectedIssuer, expectedAudience, publicKeyPem, now = Date.now() }) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) return { ok: false, reason: 'format' };
  let header, payload;
  try { header = JSON.parse(unb64u(parts[0])); payload = JSON.parse(unb64u(parts[1])); } catch (e) { return { ok: false, reason: 'format' }; }
  if (header.alg !== 'EdDSA') return { ok: false, reason: 'algorithme' };
  let valid = false;
  try { valid = crypto.verify(null, Buffer.from(parts[0] + '.' + parts[1]), loadKey(publicKeyPem, 'publique'), unb64u(parts[2])); } catch (e) { valid = false; }
  if (!valid) return { ok: false, reason: 'signature' };
  const t = Math.floor(now / 1000);
  if (payload.iss !== expectedIssuer) return { ok: false, reason: 'émetteur' };
  if (payload.aud !== expectedAudience) return { ok: false, reason: 'audience' };
  if (payload.purpose !== 'owner-admin-access') return { ok: false, reason: 'usage' };
  if (!(payload.exp > t) || payload.exp - payload.iat > MAX_TTL || payload.iat > t + 30) return { ok: false, reason: 'expiré' };
  if (!/^[a-f0-9]{36}$/.test(String(payload.jti || ''))) return { ok: false, reason: 'identifiant' };
  return { ok: true, payload };
}

function generateKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

module.exports = { sign, verify, generateKeyPair, MAX_TTL };
