import { useState, useMemo } from 'react';
import { useApp } from '../lib/app';
import { sb, rpc, q, api, fmtXof, CONFIG } from '../lib/sb';
import { go } from '../lib/router';
import { Card, Btn, Field, Input, Badge, Loading, ErrorBox, useLoad, useAction, Modal } from '../ui/kit';
import Render from '../../lib/render/index.js';

/* Aperçu d'un thème : rendu réel de sa page d'accueil par défaut (même moteur que les sites en ligne) */
export function themePreviewHtml(def, name) {
  const d = def.definition || def;
  const snap = { site: { name, settings: d.defaults.settings, navigation: d.defaults.navigation, branding: false }, theme: { tokens: d.tokens }, pages: d.defaults.pages.map((p) => ({ ...p, sections: p.sections.map((s, i) => ({ id: 'p' + i, ...s })) })) };
  return Render.renderPage(snap, '/', { mediaBase: CONFIG.mediaBase, preview: true });
}

export function NewSite() {
  const app = useApp(); const ws = app.workspace.id;
  const data = useLoad(async () => {
    const [themes, cats, ov, bought] = await Promise.all([
      q(sb.from('themes').select('id, slug, name, description, price_xof, min_plan_rank, tags, preview_images, category:theme_categories(slug, name), versions:theme_versions(id, version, status, definition)').eq('status', 'published').order('sort')),
      q(sb.from('theme_categories').select('*').order('sort')),
      rpc('workspace_overview', { p_workspace: ws }),
      q(sb.from('theme_purchases').select('theme_id').eq('workspace_id', ws)),
    ]);
    return { themes, cats, ov, bought: new Set(bought.map((b) => b.theme_id)) };
  }, [ws]);
  const [cat, setCat] = useState(''); const [pick, setPick] = useState(null); const [preview, setPreview] = useState(null);
  const [name, setName] = useState(''); const [sub, setSub] = useState('');
  const [busy, run] = useAction();
  const d = data.data; const rank = d && d.ov.plan && d.ov.plan.id ? d.ov.plan.rank : -1;
  const list = useMemo(() => (d ? d.themes.filter((t) => !cat || (t.category && t.category.slug === cat)) : []), [d, cat]);
  const access = (t) => (rank < t.min_plan_rank ? 'plan' : t.price_xof > 0 && !d.bought.has(t.id) ? 'buy' : 'ok');
  const create = () => run(async () => {
    const id = await rpc('create_site', { p_workspace: ws, p_name: name.trim(), p_subdomain: sub.trim().toLowerCase(), p_theme: pick.id });
    go('/sites/' + id);
  }, 'Site créé.');
  const buy = (t) => run(async () => { const r = await api('payments/checkout', { workspace_id: ws, purpose: 'theme', theme_id: t.id }); location.href = r.redirect_url; });
  if (data.loading) return <Loading />;
  if (data.error) return <ErrorBox error={data.error} retry={data.reload} />;
  const pv = (t) => t.versions.find((v) => v.status === 'published');
  return (
    <>
      <div className="page-head"><h1>Créer un site</h1></div>
      {rank < 0 && <div className="alert alert-warn">Un abonnement actif est nécessaire pour créer un site. <a href="#/facturation">Choisir une formule</a></div>}
      <div className="chips"><button className={!cat ? 'chip on' : 'chip'} onClick={() => setCat('')}>Tous</button>{d.cats.map((c) => <button key={c.slug} className={cat === c.slug ? 'chip on' : 'chip'} onClick={() => setCat(c.slug)}>{c.name}</button>)}</div>
      <div className="theme-grid">{list.map((t) => { const v = pv(t); const a = access(t); return (
        <article key={t.id} className={'theme-card' + (pick && pick.id === t.id ? ' picked' : '')}>
          <div className="theme-thumb">{v ? <iframe title={t.name} sandbox="" srcDoc={themePreviewHtml(v, t.name)} loading="lazy" tabIndex={-1} /> : null}</div>
          <div className="theme-meta"><h3>{t.name}</h3><p>{t.description}</p>
            <div className="row sm">{t.category && <Badge>{t.category.name}</Badge>}{t.price_xof > 0 ? <Badge tone="amber">{d.bought.has(t.id) ? 'Acheté' : fmtXof(t.price_xof)}</Badge> : <Badge tone="green">Inclus</Badge>}{t.min_plan_rank > 1 && <Badge tone="blue">Formule {t.min_plan_rank >= 3 ? 'Business' : 'Pro'}</Badge>}</div>
            <div className="row">{v && <Btn kind="ghost" className="btn btn-ghost sm" onClick={() => setPreview(t)}>Aperçu</Btn>}
              {a === 'ok' && <Btn className="btn btn-primary sm" onClick={() => setPick(t)}>Choisir</Btn>}
              {a === 'buy' && <Btn className="btn btn-primary sm" busy={busy} onClick={() => buy(t)}>Acheter</Btn>}
              {a === 'plan' && <a className="btn btn-ghost sm" href="#/facturation">Changer de formule</a>}</div></div>
        </article>); })}</div>
      {preview && <Modal title={'Aperçu — ' + preview.name} onClose={() => setPreview(null)} wide><iframe className="preview-frame" title="Aperçu" sandbox="" srcDoc={themePreviewHtml(pv(preview), preview.name)} /></Modal>}
      {pick && <Modal title={'Nouveau site — thème ' + pick.name} onClose={() => setPick(null)}>
        <Field label="Nom du site"><Input value={name} onChange={(e) => { setName(e.target.value); if (!sub || sub === slug(name)) setSub(slug(e.target.value)); }} maxLength={120} autoFocus /></Field>
        <Field label="Adresse gratuite" hint="Lettres minuscules, chiffres et tirets. Vous pourrez relier votre propre domaine ensuite (formule Pro)."><div className="addon"><Input value={sub} onChange={(e) => setSub(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} maxLength={42} /><span>.{CONFIG.rootDomain}</span></div></Field>
        <div className="row end"><Btn kind="ghost" onClick={() => setPick(null)}>Annuler</Btn><Btn busy={busy} disabled={!name.trim() || sub.length < 3} onClick={create}>Créer le site</Btn></div>
      </Modal>}
    </>
  );
}
export const slug = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
