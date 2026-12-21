// TerangaResto — acces-221-recevoir : reçoit (POST de formulaire) le jeton émis par 221 Digital et ouvre
// une session TerangaResto PROPRE au propriétaire (lien de connexion à usage unique de Supabase Auth).
// verify_jwt = false (appel navigateur sans session TerangaResto). Contrôles : signature Ed25519 avec la clé
// PUBLIQUE de 221 Digital, émetteur, audience, expiration ≤ 60 s, usage unique en base, adresse = propriétaire.
// Secrets : DIGITAL221_SSO_PUBLIC_KEY, TR_PROPRIETAIRE_EMAIL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
import { createClient } from "npm:@supabase/supabase-js@2";
import { verifier } from "../_partage/jeton-proprietaire.ts";

const page = (statut: number, titre: string, texte: string) => new Response(
  `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titre}</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}main{max-width:440px;padding:24px;text-align:center}</style></head><body><main><h1>${titre}</h1><p>${texte}</p><p><a href="https://www.terangaresto.com/?admin=1">Connexion TerangaResto</a></p></main></body></html>`,
  { status: statut, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return page(405, "Accès refusé", "Méthode non autorisée.");
  const form = new URLSearchParams(await req.text());
  const v = await verifier(form.get("token") ?? "", "221-digital", "terangaresto", Deno.env.get("DIGITAL221_SSO_PUBLIC_KEY") ?? "");
  if (!v.ok) { console.warn(JSON.stringify({ evenement: "acces_221_refuse", raison: v.raison })); return page(401, "Accès refusé", "Lien expiré ou invalide. Recommencez depuis 221 Digital."); }
  const proprio = (Deno.env.get("TR_PROPRIETAIRE_EMAIL") ?? "").trim().toLowerCase();
  if (!proprio || v.charge.sub !== proprio) return page(403, "Accès refusé", "Ce compte n’est pas le propriétaire de TerangaResto.");
  const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false } });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 60);
  const { error: dejaVu } = await admin.from("tr_acces_221_jetons").insert({ jti: v.charge.jti, sens: "recu", adresse: v.charge.sub, expire_le: new Date(v.charge.exp * 1000).toISOString(), ip });
  if (dejaVu) return page(401, "Accès refusé", "Ce lien a déjà été utilisé.");
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: v.charge.sub, options: { redirectTo: "https://www.terangaresto.com/?admin=1" } });
  const lien = data?.properties?.action_link;
  if (error || !lien) return page(502, "Accès indisponible", "Le service de connexion ne répond pas. Réessayez.");
  console.log(JSON.stringify({ evenement: "acces_221_accepte", jti: v.charge.jti.slice(0, 8) }));
  return new Response(null, { status: 303, headers: { Location: lien, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
});
