// TerangaResto — acces-221 : émet le jeton d'accès vers l'administration propriétaire de 221 Digital.
// verify_jwt = true. Seul le PROPRIÉTAIRE (adresse fixée dans le secret TR_PROPRIETAIRE_EMAIL, et membre
// de tr_admins_plateforme avec adresse confirmée) obtient un jeton. Aucun cookie ni session partagés.
// Secrets : TR_OWNER_SSO_PRIVATE_KEY (clé privée Ed25519 de TerangaResto), TR_PROPRIETAIRE_EMAIL,
//           ACCES_221_URL (ex. https://www.221.digital/api/owner-sso/accept), SUPABASE_URL, SUPABASE_ANON_KEY.
import { createClient } from "npm:@supabase/supabase-js@2";
import { signer } from "../_partage/jeton-proprietaire.ts";

const ORIGINES = new Set(["https://www.terangaresto.com", "https://terangaresto.com"]);
const cors = (o: string) => ({ "Access-Control-Allow-Origin": ORIGINES.has(o) ? o : "https://www.terangaresto.com", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" });
const json = (o: string, b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(o), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(origin) });
  if (req.method !== "POST") return json(origin, { ok: false }, 405);
  const proprio = (Deno.env.get("TR_PROPRIETAIRE_EMAIL") ?? "").trim().toLowerCase();
  const cle = Deno.env.get("TR_OWNER_SSO_PRIVATE_KEY") ?? "", cible = Deno.env.get("ACCES_221_URL") ?? "";
  const client = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: req.headers.get("authorization") ?? "" } } });
  const { data: { user } } = await client.auth.getUser();
  if (!user || !user.email) return json(origin, { ok: false, autorise: false }, 401);
  // contrôle serveur existant : administrateur plateforme avec adresse confirmée
  const { data: estAdmin } = await client.rpc("tr_est_admin_plateforme");
  const autorise = !!proprio && estAdmin === true && user.email.toLowerCase() === proprio && !!cle && !!cible;
  const body = await req.json().catch(() => ({}));
  if (body?.action === "statut") return json(origin, { ok: true, autorise });
  if (!autorise) return json(origin, { ok: false, autorise: false, error: "Accès réservé au propriétaire." }, 403);
  const { jeton, charge } = await signer("terangaresto", "221-digital", user.email, cle, 60);
  console.log(JSON.stringify({ evenement: "acces_221_emis", jti: charge.jti.slice(0, 8) }));
  return json(origin, { ok: true, action: cible, token: jeton, expires_in: 60 });
});
