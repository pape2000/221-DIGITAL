'use strict';
/* Installation d'un environnement (base vide) : migrations, données de départ, thèmes et — en TEST
   uniquement — comptes et données de démonstration. Chaque étape n'est appliquée qu'une fois.
   Connexion : POSTGRES_URL_NON_POOLING (fournie par l'intégration Supabase ⇄ Vercel). */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', 'supabase');
const lit = (v) => "'" + String(v == null ? '' : v).replace(/'/g, "''") + "'";
function steps(env) {
  const list = fs.readdirSync(path.join(ROOT, 'migrations')).filter((f) => f.endsWith('.sql')).sort().map((f) => [f, fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8')]);
  list.push(['seed.sql', fs.readFileSync(path.join(ROOT, 'seed.sql'), 'utf8')]);
  list.push(['seed_themes.sql', fs.readFileSync(path.join(ROOT, 'seed_themes.sql'), 'utf8').replace(/^\s*(begin|commit);\s*$/gm, '')]);
  if (env.APP_ENV === 'test') {
    const p = { owner_email: env.TEST_OWNER_EMAIL, owner_pw: env.TEST_OWNER_PASSWORD, client_email: env.TEST_CLIENT_EMAIL, client_pw: env.TEST_CLIENT_PASSWORD,
      gateway_hash: env.SERVER_GATEWAY_KEY ? crypto.createHash('sha256').update(env.SERVER_GATEWAY_KEY).digest('hex') : '' };
    if (Object.entries(p).some(([k, v]) => k !== 'gateway_hash' && !v)) throw Object.assign(new Error('Variables TEST_* manquantes.'), { status: 503 });
    const sql = fs.readFileSync(path.join(ROOT, 'seed_test_template.sql'), 'utf8').replace(/:'([a-z_]+)'/g, (m, k) => (k in p ? lit(p[k]) : m));
    list.push(['seed_test', sql]);
  }
  return list;
}
async function run(env) {
  const url = env.POSTGRES_URL_NON_POOLING || env.SUPABASE_DB_URL;
  if (!url) throw Object.assign(new Error('Connexion à la base absente (POSTGRES_URL_NON_POOLING).'), { status: 503, code: 'config' });
  const postgres = require('postgres');
  const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {}, ssl: 'require' });
  const out = [];
  try {
    await sql.unsafe('create table if not exists public.zz_setup_221 (step text primary key, done_at timestamptz default now()); alter table public.zz_setup_221 enable row level security; revoke all on public.zz_setup_221 from anon, authenticated');
    for (const [name, body] of steps(env)) {
      if ((await sql`select 1 from public.zz_setup_221 where step = ${name}`).length) { out.push({ step: name, status: 'déjà appliqué' }); continue; }
      try { await sql.begin(async (tx) => { await tx.unsafe(body); await tx`insert into public.zz_setup_221 (step) values (${name})`; }); out.push({ step: name, status: 'appliqué' }); }
      catch (e) { out.push({ step: name, status: 'échec', error: String(e.message).slice(0, 400) }); break; }
    }
  } finally { await sql.end(); }
  return out;
}
module.exports = { run, steps };
