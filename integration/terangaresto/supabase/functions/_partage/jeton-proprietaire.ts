// Jeton d'accès propriétaire TerangaResto ⇄ 221 Digital — même format que lib/owner-sso.js de 221 Digital.
// Ed25519 (WebCrypto), 60 s, usage unique (contrôlé en base par l'appelant), audience précise.
const enc = new TextEncoder();
const b64u = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const unb64u = (s: string): Uint8Array => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
function pemBody(pem: string): Uint8Array {
  const t = pem.includes("BEGIN") ? pem.replace(/\\n/g, "\n") : atob(pem);
  return unb64u(t.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
}
export type Charge = { iss: string; aud: string; sub: string; iat: number; exp: number; jti: string; purpose: string };
const EMETTEURS = ["terangaresto", "221-digital"];

export async function signer(emetteur: string, audience: string, adresse: string, clePriveePem: string, ttl = 60): Promise<{ jeton: string; charge: Charge }> {
  if (!EMETTEURS.includes(emetteur) || !EMETTEURS.includes(audience) || emetteur === audience) throw new Error("émetteur ou audience invalide");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adresse)) throw new Error("adresse invalide");
  const cle = await crypto.subtle.importKey("pkcs8", pemBody(clePriveePem), { name: "Ed25519" }, false, ["sign"]);
  const iat = Math.floor(Date.now() / 1000);
  const jti = Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, "0")).join("");
  const charge: Charge = { iss: emetteur, aud: audience, sub: adresse.toLowerCase(), iat, exp: iat + Math.min(120, Math.max(10, ttl)), jti, purpose: "owner-admin-access" };
  const donnees = b64u(enc.encode(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: emetteur }))) + "." + b64u(enc.encode(JSON.stringify(charge)));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, cle, enc.encode(donnees)));
  return { jeton: donnees + "." + b64u(sig), charge };
}

export async function verifier(jeton: string, emetteurAttendu: string, audienceAttendue: string, clePubliquePem: string): Promise<{ ok: true; charge: Charge } | { ok: false; raison: string }> {
  const p = String(jeton || "").split(".");
  if (p.length !== 3 || p.some((x) => !/^[A-Za-z0-9_-]+$/.test(x))) return { ok: false, raison: "format" };
  let entete: { alg?: string }, charge: Charge;
  try { entete = JSON.parse(new TextDecoder().decode(unb64u(p[0]))); charge = JSON.parse(new TextDecoder().decode(unb64u(p[1]))); } catch { return { ok: false, raison: "format" }; }
  if (entete.alg !== "EdDSA") return { ok: false, raison: "algorithme" };
  let valide = false;
  try {
    const cle = await crypto.subtle.importKey("spki", pemBody(clePubliquePem), { name: "Ed25519" }, false, ["verify"]);
    valide = await crypto.subtle.verify({ name: "Ed25519" }, cle, unb64u(p[2]), enc.encode(p[0] + "." + p[1]));
  } catch { valide = false; }
  if (!valide) return { ok: false, raison: "signature" };
  const t = Math.floor(Date.now() / 1000);
  if (charge.iss !== emetteurAttendu) return { ok: false, raison: "émetteur" };
  if (charge.aud !== audienceAttendue) return { ok: false, raison: "audience" };
  if (charge.purpose !== "owner-admin-access") return { ok: false, raison: "usage" };
  if (!(charge.exp > t) || charge.exp - charge.iat > 120 || charge.iat > t + 30) return { ok: false, raison: "expiré" };
  if (!/^[a-f0-9]{36}$/.test(String(charge.jti || ""))) return { ok: false, raison: "identifiant" };
  return { ok: true, charge };
}
