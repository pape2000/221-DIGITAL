'use strict';
/* Génère supabase/seed_themes.sql à partir des définitions themes/*.json (catalogue initial).
   Les thèmes sont ensuite gérés depuis le laboratoire de l'administration. */
const fs = require('fs'), path = require('path');
const R = require('../lib/render');
const lit = (v) => "'" + String(v).replace(/'/g, "''") + "'";
const out = ['-- Généré par themes/build-seed.js — ne pas modifier à la main', 'begin;'];
for (const f of fs.readdirSync(__dirname).filter((x) => x.endsWith('.json')).sort()) {
  const t = JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8'));
  const d = t.definition;
  for (const p of d.defaults.pages) for (const s of p.sections) if (!R.SECTION_TYPES[s.type] || !d.sections.includes(s.type)) throw new Error(`${f} : section « ${s.type} » non autorisée`);
  out.push(`insert into public.themes (slug, name, description, category_id, status, price_xof, min_plan_rank, tags)
  values (${lit(t.slug)}, ${lit(t.name)}, ${lit(t.description)}, (select id from public.theme_categories where slug = ${lit(t.category)}), 'published', ${+t.price_xof}, ${+t.min_plan_rank}, ${lit('{' + t.tags.map((x) => '"' + x + '"').join(',') + '}')})
  on conflict (slug) do nothing;`);
  out.push(`insert into public.theme_versions (theme_id, version, status, definition, changelog, published_at)
  select id, ${lit(t.version)}, 'published', ${lit(JSON.stringify(d))}::jsonb, 'Version initiale', now() from public.themes where slug = ${lit(t.slug)}
  on conflict (theme_id, version) do nothing;`);
}
out.push('commit;');
fs.writeFileSync(path.join(__dirname, '..', 'supabase', 'seed_themes.sql'), out.join('\n') + '\n');
console.log('seed_themes.sql généré');
