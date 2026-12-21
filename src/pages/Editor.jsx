import { X, ArrowUp, ArrowDown, Settings2, ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useApp } from '../lib/app';
import { sb, q, rpc, errText, fmtDateTime, CONFIG } from '../lib/sb';
import { go } from '../lib/router';
import { mediaUrl } from '../lib/media';
import { Btn, Field, Input, Area, Select, Badge, Loading, ErrorBox, Modal, useAction, useToast } from '../ui/kit';
import { MediaPicker } from './Media';
import { slug } from './NewSite';
import { STATUS } from './Dashboard';
import Render from '../../lib/render/index.js';

const T = Render.SECTION_TYPES, FL = Render.FIELD_LABELS;
const DEVICES = { desktop: ['Ordinateur', '100%'], tablet: ['Tablette', '820px'], mobile: ['Mobile', '390px'] };
const ICON_OPTS = Object.keys(Render.ICONS).map((k) => ({ value: k, label: Render.ICONS[k] + '  ' + k }));
const clone = (o) => JSON.parse(JSON.stringify(o));
const setIn = (obj, path, val) => { const o = clone(obj || {}); const ks = path.split('.'); let c = o; ks.slice(0, -1).forEach((k) => { c[k] = c[k] && typeof c[k] === 'object' ? c[k] : {}; c = c[k]; }); c[ks[ks.length - 1]] = val; return o; };
const getIn = (obj, path) => path.split('.').reduce((c, k) => (c == null ? undefined : c[k]), obj);

/* ---------- Image ---------- */
function ImageField({ label, value, onChange, ws }) {
  const [pick, setPick] = useState(false);
  if (!ws) return <Field label={label} hint="Adresse https d’une image"><Input value={value || ''} placeholder="https://…" onChange={(e) => onChange(e.target.value)} /></Field>;
  return <Field label={label}><div className="img-field">{value ? <img src={mediaUrl(value)} alt="" /> : <span className="muted">Aucune image</span>}<div className="row sm"><button className="link" onClick={() => setPick(true)}>{value ? 'Changer' : 'Choisir'}</button>{value && <button className="link danger" onClick={() => onChange('')}>Retirer</button>}</div></div>
    {pick && <MediaPicker ws={ws} onClose={() => setPick(false)} onPick={(r) => { onChange(r); setPick(false); }} />}</Field>;
}

/* ---------- Formulaire d'une section (aucun code à écrire) ---------- */
export function SectionForm({ sec, onChange, ws, pages }) {
  const def = T[sec.type] || T.text; const c = sec.content || {}; const st = sec.style || {};
  const setC = (k, v) => onChange({ ...sec, content: { ...c, [k]: v } });
  const setS = (k, v) => onChange({ ...sec, style: { ...st, [k]: v } });
  const linkOpts = [{ value: '', label: 'Lien personnalisé…' }, ...pages.map((p) => ({ value: p.path, label: 'Page : ' + (p.title || p.path) }))];
  const field = (k, val, set, multi) => {
    if (k === 'image') return <ImageField key={k} label={FL.image} value={val} onChange={set} ws={ws} />;
    if (k === 'columns') return <Field key={k} label={FL.columns}><Select value={val || 3} onChange={(e) => set(+e.target.value)} options={[1, 2, 3, 4].map((n) => ({ value: n, label: n + ' colonne' + (n > 1 ? 's' : '') }))} /></Field>;
    if (k === 'icon') return <Field key={k} label={FL.icon}><Select value={val || 'spark'} onChange={(e) => set(e.target.value)} options={ICON_OPTS} /></Field>;
    if (k === 'rating') return <Field key={k} label={FL.rating}><Select value={val || 0} onChange={(e) => set(+e.target.value)} options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: n ? '★'.repeat(n) : 'Aucune' }))} /></Field>;
    if (k === 'url') return <Field key={k} label={FL.url}><div className="row sm"><Select value={pages.some((p) => p.path === val) ? val : ''} onChange={(e) => e.target.value && set(e.target.value)} options={linkOpts} /><Input value={val || ''} placeholder="https://… ou /page" onChange={(e) => set(e.target.value)} /></div></Field>;
    if (k === 'text' || (multi && k === 'subtitle')) return <Field key={k} label={FL[k]} hint={k === 'text' ? 'Laissez une ligne vide pour créer un nouveau paragraphe.' : null}><Area value={val || ''} rows={k === 'text' ? 5 : 3} onChange={(e) => set(e.target.value)} /></Field>;
    return <Field key={k} label={FL[k]}><Input value={val || ''} onChange={(e) => set(e.target.value)} /></Field>;
  };
  const items = Array.isArray(c.items) ? c.items : [];
  const setItem = (i, k, v) => setC('items', items.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const moveItem = (i, d) => { const l = [...items]; const [x] = l.splice(i, 1); l.splice(i + d, 0, x); setC('items', l); };
  const buttons = Array.isArray(c.buttons) ? c.buttons : [];
  return <div className="sec-form">
    {def.fields.filter((k) => k !== 'buttons').map((k) => field(k, c[k], (v) => setC(k, v), true))}
    {def.fields.includes('image') && c.image && <Field label="Description de l’image"><Input value={c.imageAlt || ''} onChange={(e) => setC('imageAlt', e.target.value)} /></Field>}
    {def.fields.includes('buttons') && <fieldset className="group"><legend>Boutons</legend>{buttons.map((b, i) => <div key={i} className="item-box"><div className="row sm"><Input value={b.label || ''} placeholder="Texte du bouton" onChange={(e) => setC('buttons', buttons.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /><Select value={b.style || 'primary'} onChange={(e) => setC('buttons', buttons.map((x, j) => (j === i ? { ...x, style: e.target.value } : x)))} options={[{ value: 'primary', label: 'Plein' }, { value: 'ghost', label: 'Contour' }]} /><button className="icon-btn" onClick={() => setC('buttons', buttons.filter((_, j) => j !== i))} aria-label="Supprimer"><X size={15} /></button></div>{field('url', b.url, (v) => setC('buttons', buttons.map((x, j) => (j === i ? { ...x, url: v } : x))))}</div>)}
      {buttons.length < 3 && <button className="link" onClick={() => setC('buttons', [...buttons, { label: 'En savoir plus', url: '/contact', style: buttons.length ? 'ghost' : 'primary' }])}>+ Ajouter un bouton</button>}</fieldset>}
    {def.items && <fieldset className="group"><legend>{def.items.label} ({items.length}/{def.items.max})</legend>{items.map((it, i) => <details key={i} className="item-box" open={items.length <= 2}><summary>{it.title || it.value || 'Élément ' + (i + 1)}<span className="row sm" onClick={(e) => e.preventDefault()}>{i > 0 && <button className="icon-btn" onClick={() => moveItem(i, -1)} aria-label="Monter"><ArrowUp size={15} /></button>}{i < items.length - 1 && <button className="icon-btn" onClick={() => moveItem(i, 1)} aria-label="Descendre"><ArrowDown size={15} /></button>}<button className="icon-btn" onClick={() => setC('items', items.filter((_, j) => j !== i))} aria-label="Supprimer"><X size={15} /></button></span></summary>{def.items.fields.map((k) => field(k, it[k], (v) => setItem(i, k, v)))}</details>)}
      {items.length < def.items.max && <button className="link" onClick={() => setC('items', [...items, { title: 'Nouvel élément' }])}>+ Ajouter</button>}</fieldset>}
    <fieldset className="group"><legend>Apparence de la section</legend>
      <Field label="Fond"><Select value={st.tone || ''} onChange={(e) => setS('tone', e.target.value)} options={[{ value: '', label: 'Automatique' }, { value: 'light', label: 'Clair' }, { value: 'surface', label: 'Teinté' }, { value: 'dark', label: 'Sombre' }, { value: 'accent', label: 'Couleur principale' }]} /></Field>
      <ImageField label="Image de fond" value={st.bgImage} onChange={(v) => setS('bgImage', v)} ws={ws} />
      {st.bgImage && <Field label={'Voile sombre : ' + (st.overlay ?? 40) + ' %'}><input type="range" min="0" max="90" value={st.overlay ?? 40} onChange={(e) => setS('overlay', +e.target.value)} /></Field>}
      <Field label="Alignement"><Select value={st.align || ''} onChange={(e) => setS('align', e.target.value)} options={[{ value: '', label: 'Selon le thème' }, { value: 'left', label: 'À gauche' }, { value: 'center', label: 'Centré' }]} /></Field>
      <Field label={'Espacement vertical : ' + (st.padY ?? 88) + ' px'}><input type="range" min="0" max="200" step="4" value={st.padY ?? 88} onChange={(e) => setS('padY', +e.target.value)} /></Field>
      <Field label="Ancre (lien #…)" hint="Facultatif : permet un lien direct vers cette section."><Input value={c.anchor || ''} onChange={(e) => setC('anchor', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} /></Field>
    </fieldset>
  </div>;
}

/* ---------- Section de bibliothèque ---------- */
function LibraryForm({ sec, tpl, onChange, ws, pages }) {
  if (!tpl) return <div className="alert alert-warn">Cette section de bibliothèque n’est plus disponible ; elle reste affichée telle qu’elle a été publiée.</div>;
  const c = sec.content || {};
  if (tpl.kind === 'code') return <div className="sec-form"><p className="muted">Section « {tpl.name} » (version {tpl.version}) : seuls ses textes sont modifiables.</p>
    {(tpl.definition.fields || []).map((f) => <Field key={f.key} label={f.label}><Input value={(c.values || {})[f.key] || ''} onChange={(e) => onChange({ ...sec, content: { ...c, values: { ...(c.values || {}), [f.key]: e.target.value } } })} /></Field>)}
    {!(tpl.definition.fields || []).length && <p className="muted">Aucun texte modifiable.</p>}</div>;
  const d = tpl.definition; const merged = { id: sec.id, type: d.base, content: { ...(d.content || {}), ...(c.overrides || {}) }, style: { ...(d.style || {}), ...(sec.style || {}) } };
  return <><p className="muted">Section « {tpl.name} » (version {tpl.version}).</p><SectionForm sec={merged} ws={ws} pages={pages} onChange={(m) => onChange({ ...sec, content: { ...c, overrides: m.content }, style: m.style })} /></>;
}

/* ---------- Éditeur ---------- */
export function Editor({ siteId, tab, route }) {
  const app = useApp(); const ws = app.workspace.id; const toast = useToast(); const [busy, run] = useAction();
  const [st, setSt] = useState({ loading: true });
  const [pageId, setPageId] = useState(null); const [secId, setSecId] = useState(null);
  const [device, setDevice] = useState('desktop'); const [addOpen, setAddOpen] = useState(false); const [pageModal, setPageModal] = useState(null);
  const [saveState, setSaveState] = useState('saved'); const dirty = useRef({ sections: new Set(), pages: new Set(), site: false }); const timer = useRef();

  const load = useCallback(async () => {
    try {
      const site = await q(sb.from('sites').select('*').eq('id', siteId).single());
      const [pages, sections, tv, pubs, ov] = await Promise.all([
        q(sb.from('pages').select('*').eq('site_id', siteId).order('position')),
        q(sb.from('sections').select('*').eq('site_id', siteId).order('position')),
        site.theme_version_id ? q(sb.from('theme_versions').select('id, version, definition, theme:themes(id, name)').eq('id', site.theme_version_id).single()) : null,
        q(sb.from('site_publications').select('rev, created_at, published_by').eq('site_id', siteId).order('rev', { ascending: false }).limit(20)),
        rpc('workspace_overview', { p_workspace: ws }),
      ]);
      const lib = await q(sb.from('section_templates').select('id, key, name, description, kind, min_plan_rank, versions:section_template_versions(id, version, status, definition)').eq('status', 'published'));
      const used = sections.filter((x) => x.type === 'library').map((x) => x.content && x.content.template_version).filter(Boolean);
      const usedVers = used.length ? await q(sb.from('section_template_versions').select('id, version, definition, template:section_templates(name, kind)').in('id', used)) : [];
      const tplOf = {}; for (const v of usedVers) tplOf[v.id] = { kind: v.template.kind, name: v.template.name, version: v.version, definition: v.definition };
      const latest = site.theme_id ? await q(sb.from('theme_versions').select('id, version').eq('theme_id', site.theme_id).eq('status', 'published').order('published_at', { ascending: false }).limit(1)) : [];
      setSt({ loading: false, site, pages, sections, tv, pubs, ov, lib, tplOf, latestTheme: latest[0] || null });
      setPageId((p) => p || (pages[0] && pages[0].id));
    } catch (e) { setSt({ loading: false, error: errText(e) }); }
  }, [siteId, ws]);
  useEffect(() => { load(); }, [load]);

  /* ---- enregistrement automatique (les modifications ne sont visibles en ligne qu'après publication) ---- */
  const flush = useCallback(async () => {
    const d = dirty.current; if (!d.site && !d.sections.size && !d.pages.size) return;
    setSaveState('saving');
    const s = stRef.current; const secs = [...d.sections], pgs = [...d.pages], site = d.site;
    dirty.current = { sections: new Set(), pages: new Set(), site: false };
    try {
      for (const id of secs) { const x = s.sections.find((y) => y.id === id); if (x) await q(sb.from('sections').update({ content: x.content, style: x.style, visible: x.visible, type: x.type }).eq('id', id)); }
      for (const id of pgs) { const x = s.pages.find((y) => y.id === id); if (x) await q(sb.from('pages').update({ title: x.title, path: x.path, seo: x.seo, visible: x.visible }).eq('id', id)); }
      if (site) await q(sb.from('sites').update({ name: s.site.name, settings: s.site.settings, navigation: s.site.navigation }).eq('id', siteId));
      const fresh = await q(sb.from('sites').select('draft_rev, published_rev, status').eq('id', siteId).single());
      setSt((o) => ({ ...o, site: { ...o.site, ...fresh } })); setSaveState('saved');
    } catch (e) {
      secs.forEach((x) => dirty.current.sections.add(x)); pgs.forEach((x) => dirty.current.pages.add(x)); if (site) dirty.current.site = true;
      setSaveState('error'); toast('Enregistrement impossible : ' + errText(e), 'error');
    }
  }, [siteId, toast]);
  const stRef = useRef(st); stRef.current = st;
  const schedule = () => { setSaveState('pending'); clearTimeout(timer.current); timer.current = setTimeout(flush, 1000); };
  useEffect(() => { const b = (e) => { if (saveState !== 'saved') { e.preventDefault(); e.returnValue = ''; } }; addEventListener('beforeunload', b); return () => removeEventListener('beforeunload', b); }, [saveState]);
  const updSection = (x) => { setSt((o) => ({ ...o, sections: o.sections.map((y) => (y.id === x.id ? x : y)) })); dirty.current.sections.add(x.id); schedule(); };
  const updPage = (x) => { setSt((o) => ({ ...o, pages: o.pages.map((y) => (y.id === x.id ? x : y)) })); dirty.current.pages.add(x.id); schedule(); };
  const updSite = (patch) => { setSt((o) => ({ ...o, site: { ...o.site, ...patch } })); dirty.current.site = true; schedule(); };

  /* ---- aperçu en direct : même moteur que le site en ligne ---- */
  const snap = useMemo(() => {
    if (st.loading || st.error) return null;
    const def = st.tv ? st.tv.definition : { tokens: {} };
    return { site: { name: st.site.name, settings: st.site.settings, navigation: st.site.navigation, branding: !(st.ov.plan && st.ov.plan.remove_branding) }, theme: { tokens: def.tokens },
      pages: st.pages.map((p) => ({ path: p.path, title: p.title, seo: p.seo, sections: st.sections.filter((s) => s.page_id === p.id && s.visible).sort((a, b) => a.position - b.position).map((s) => (s.type === 'library' ? { ...s, template: st.tplOf[s.content && s.content.template_version] } : s)) })) };
  }, [st]);
  const page = st.pages && st.pages.find((p) => p.id === pageId);
  const html = useMemo(() => (snap && page ? Render.renderPage(snap, page.path, { mediaBase: CONFIG.mediaBase, preview: true, link: () => '#' }) : ''), [snap, page]);
  const frame = useRef();
  useEffect(() => { // surligne la section sélectionnée dans l'aperçu
    const f = frame.current; if (!f) return; const hl = () => { try { const doc = f.contentDocument; doc.querySelectorAll('[data-section]').forEach((n) => { n.style.outline = n.getAttribute('data-section') === secId ? '3px solid #2F6BFF' : ''; n.style.outlineOffset = '-3px'; n.onclick = () => setSecId(n.getAttribute('data-section')); n.style.cursor = 'pointer'; }); const t = doc.querySelector(`[data-section="${secId}"]`); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* */ } };
    f.addEventListener('load', hl); hl(); return () => f.removeEventListener('load', hl);
  }, [html, secId]);

  if (st.loading) return <Loading label="Ouverture de l’éditeur…" />;
  if (st.error) return <div className="content"><ErrorBox error={st.error} retry={load} /><a href="#/">← Retour</a></div>;
  const def = st.tv ? st.tv.definition : { sections: Object.keys(T), options: [] };
  const allowed = (def.sections || Object.keys(T)).filter((k) => T[k]);
  const secs = st.sections.filter((s) => s.page_id === pageId).sort((a, b) => a.position - b.position);
  const sec = st.sections.find((s) => s.id === secId);
  const site = st.site; const plan = st.ov.plan && st.ov.plan.id ? st.ov.plan : null;
  const unpublished = site.status === 'published' && site.draft_rev !== site.published_rev;

  const addLibrary = (t) => run(async () => {
    await flush(); const v = t.versions.filter((x) => x.status === 'published')[0]; if (!v) throw new Error('Section indisponible.');
    const row = await q(sb.from('sections').insert({ page_id: pageId, type: 'library', position: secs.length, content: { template_version: v.id, values: Object.fromEntries((v.definition.fields || []).map((f) => [f.key, f.label])) } }).select().single());
    setSt((o) => ({ ...o, sections: [...o.sections, row], tplOf: { ...o.tplOf, [v.id]: { kind: t.kind, name: t.name, version: v.version, definition: v.definition } } })); setSecId(row.id); setAddOpen(false);
  }, 'Section ajoutée.');
  const addSection = (type) => run(async () => {
    await flush();
    const row = await q(sb.from('sections').insert({ page_id: pageId, type, position: secs.length, content: { title: T[type].label, items: T[type].items ? [{ title: 'Élément 1' }, { title: 'Élément 2' }] : undefined } }).select().single());
    setSt((o) => ({ ...o, sections: [...o.sections, row] })); setSecId(row.id); setAddOpen(false);
  }, 'Section ajoutée.');
  const move = (s, d) => run(async () => { await flush(); const ids = secs.map((x) => x.id); const i = ids.indexOf(s.id); ids.splice(i, 1); ids.splice(i + d, 0, s.id); await rpc('reorder_sections', { p_page: pageId, p_ids: ids }); setSt((o) => ({ ...o, sections: o.sections.map((x) => (ids.includes(x.id) ? { ...x, position: ids.indexOf(x.id) } : x)) })); });
  const dup = (s) => run(async () => { await flush(); const row = await q(sb.from('sections').insert({ page_id: pageId, type: s.type, position: secs.length, content: s.content, style: s.style, visible: s.visible }).select().single()); const ids = secs.map((x) => x.id); ids.splice(ids.indexOf(s.id) + 1, 0, row.id); await rpc('reorder_sections', { p_page: pageId, p_ids: ids }); await load(); setSecId(row.id); }, 'Section dupliquée.');
  const del = (s) => confirm('Supprimer cette section ?') && run(async () => { await q(sb.from('sections').delete().eq('id', s.id)); setSt((o) => ({ ...o, sections: o.sections.filter((x) => x.id !== s.id) })); setSecId(null); }, 'Section supprimée.');
  const publish = () => run(async () => { await flush(); await rpc('publish_site', { p_site: siteId }); await load(); }, 'Site publié : les modifications sont en ligne.');

  const tabs = [['contenu', 'Contenu'], ['design', 'Design'], ['parametres', 'Paramètres'], ['publication', 'Publication']];
  return (
    <div className="editor">
      <header className="ed-top">
        <a className="icon-btn" href="#/sites" aria-label="Retour à mes sites"><ArrowLeft size={18} /></a>
        <div className="ed-title"><strong>{site.name}</strong><span className="muted">{site.subdomain}.{CONFIG.rootDomain}</span></div>
        <Badge tone={STATUS[site.status][1]}>{STATUS[site.status][0]}</Badge>
        <span className={'save-state ' + saveState}>{{ saved: 'Enregistré', pending: 'Modifications…', saving: 'Enregistrement…', error: 'Non enregistré' }[saveState]}</span>
        <div className="grow" />
        <div className="seg">{Object.entries(DEVICES).map(([k, [l]]) => <button key={k} className={device === k ? 'on' : ''} onClick={() => setDevice(k)}>{l}</button>)}</div>
        {site.status === 'published' && <a className="btn btn-ghost sm" href={'https://' + site.subdomain + '.' + CONFIG.rootDomain + (page ? page.path : '')} target="_blank" rel="noopener">Voir en ligne</a>}
        <Btn busy={busy} disabled={site.status === 'suspended' || !plan} onClick={publish}>{site.status === 'published' ? (unpublished ? 'Publier les modifications' : 'Republier') : 'Publier'}</Btn>
      </header>
      <div className="ed-body">
        <aside className="ed-panel">
          <nav className="tabs">{tabs.map(([k, l]) => <a key={k} className={tab === k ? 'on' : ''} href={`#/sites/${siteId}/${k}`}>{l}</a>)}</nav>
          {tab === 'contenu' && <>
            <div className="panel-sec"><div className="row between"><h3>Pages</h3>{plan && <button className="link" onClick={() => setPageModal({ title: '', path: '' })}>+ Page</button>}</div>
              <ul className="list">{st.pages.map((p) => <li key={p.id} className={p.id === pageId ? 'on' : ''}><button onClick={() => { setPageId(p.id); setSecId(null); }}>{p.title || p.path}<small>{p.path}</small>{!p.visible && <Badge>masquée</Badge>}</button><button className="icon-btn" onClick={() => setPageModal(p)} aria-label="Réglages de la page"><Settings2 size={15} /></button></li>)}</ul></div>
            {!sec ? <div className="panel-sec"><div className="row between"><h3>Sections</h3><button className="link" onClick={() => setAddOpen(true)}>+ Section</button></div>
              <ul className="list">{secs.map((s, i) => <li key={s.id}><button onClick={() => setSecId(s.id)}>{s.type === 'library' ? ((st.tplOf[s.content && s.content.template_version] || {}).name || 'Section de bibliothèque') : (s.content && s.content.title) || (T[s.type] || {}).label}<small>{s.type === 'library' ? 'bibliothèque' : (T[s.type] || {}).label}</small>{!s.visible && <Badge>masquée</Badge>}</button><span className="row xs">{i > 0 && <button className="icon-btn" onClick={() => move(s, -1)} aria-label="Monter"><ArrowUp size={15} /></button>}{i < secs.length - 1 && <button className="icon-btn" onClick={() => move(s, 1)} aria-label="Descendre"><ArrowDown size={15} /></button>}</span></li>)}</ul>
              {!secs.length && <p className="muted">Cette page est vide. Ajoutez une première section.</p>}</div>
              : <div className="panel-sec"><div className="row between"><button className="link" onClick={() => setSecId(null)}><ArrowLeft size={14} /> Sections</button><span className="row xs"><button className="icon-btn" title={sec.visible ? 'Masquer' : 'Afficher'} onClick={() => updSection({ ...sec, visible: !sec.visible })}>{sec.visible ? '◉' : '○'}</button><button className="icon-btn" title="Dupliquer" onClick={() => dup(sec)}>⧉</button><button className="icon-btn danger" title="Supprimer" onClick={() => del(sec)}>🗑</button></span></div>
                <h3>{sec.type === 'library' ? 'Section de la bibliothèque' : (T[sec.type] || {}).label}</h3>{sec.type === 'library' ? <LibraryForm sec={sec} tpl={st.tplOf[sec.content && sec.content.template_version]} onChange={updSection} ws={ws} pages={st.pages} /> : <SectionForm sec={sec} onChange={updSection} ws={ws} pages={st.pages} />}</div>}
          </>}
          {tab === 'design' && <DesignPanel site={site} def={def} tv={st.tv} plan={plan} ws={ws} updSite={updSite} reload={load} siteId={siteId} latest={st.latestTheme} />}
          {tab === 'parametres' && <SettingsPanel site={site} pages={st.pages} ws={ws} updSite={updSite} />}
          {tab === 'publication' && <PublishPanel site={site} pubs={st.pubs} plan={plan} reload={load} siteId={siteId} unpublished={unpublished} flush={flush} />}
        </aside>
        <div className="ed-preview"><div className="frame-wrap" style={{ width: DEVICES[device][1] }}><iframe ref={frame} title="Aperçu" sandbox="allow-same-origin" srcDoc={html} /></div></div>
      </div>
      {addOpen && <Modal title="Ajouter une section" onClose={() => setAddOpen(false)} wide><h3 className="h3">Sections du thème</h3><div className="type-grid">{allowed.map((k) => <button key={k} className="type-card" onClick={() => addSection(k)}><strong>{T[k].label}</strong><small>{T[k].fields.map((f) => FL[f]).join(', ')}{T[k].items ? ', ' + T[k].items.label.toLowerCase() : ''}</small></button>)}</div>
        {st.lib.length > 0 && <><h3 className="h3">Bibliothèque 221 Digital</h3><div className="type-grid">{st.lib.map((t) => { const ok = plan && plan.rank >= t.min_plan_rank; return <button key={t.id} className="type-card" disabled={!ok} onClick={() => addLibrary(t)}><strong>{t.name}</strong><small>{t.description || (t.kind === 'code' ? 'Section prête à l’emploi' : 'Préréglage modifiable')}{!ok ? ' — formule supérieure requise' : ''}</small></button>; })}</div></>}</Modal>}
      {pageModal && <PageModal page={pageModal} pages={st.pages} siteId={siteId} onClose={() => setPageModal(null)} onSaved={async (id) => { setPageModal(null); await load(); if (id) setPageId(id); }} updPage={updPage} />}
    </div>
  );
}

function PageModal({ page, pages, siteId, onClose, onSaved, updPage }) {
  const isNew = !page.id; const [p, setP] = useState({ seo: {}, visible: true, ...page }); const [busy, run] = useAction();
  const save = () => run(async () => {
    const path = p.path === '/' ? '/' : '/' + (p.path || slug(p.title)).replace(/^\/+/, '').toLowerCase();
    if (isNew) { const r = await q(sb.from('pages').insert({ site_id: siteId, title: p.title, path, position: pages.length, seo: p.seo }).select().single()); onSaved(r.id); }
    else { updPage({ ...p, path }); onSaved(); }
  }, isNew ? 'Page créée.' : 'Page modifiée.');
  const remove = () => confirm('Supprimer cette page et toutes ses sections ?') && run(async () => { await q(sb.from('pages').delete().eq('id', page.id)); onSaved(); }, 'Page supprimée.');
  return <Modal title={isNew ? 'Nouvelle page' : 'Réglages de la page'} onClose={onClose}>
    <Field label="Titre"><Input value={p.title} onChange={(e) => setP({ ...p, title: e.target.value, path: isNew ? '/' + slug(e.target.value) : p.path })} /></Field>
    <Field label="Adresse" hint="Lettres minuscules, chiffres et tirets."><Input value={p.path} disabled={page.path === '/'} onChange={(e) => setP({ ...p, path: '/' + e.target.value.replace(/^\/+/, '').toLowerCase().replace(/[^a-z0-9/-]/g, '') })} /></Field>
    <Field label="Titre pour Google (SEO)"><Input value={p.seo.title || ''} maxLength={70} onChange={(e) => setP({ ...p, seo: { ...p.seo, title: e.target.value } })} /></Field>
    <Field label="Description pour Google" hint="150 caractères environ."><Area rows={3} maxLength={300} value={p.seo.description || ''} onChange={(e) => setP({ ...p, seo: { ...p.seo, description: e.target.value } })} /></Field>
    {!isNew && page.path !== '/' && <label className="check"><input type="checkbox" checked={p.visible} onChange={(e) => setP({ ...p, visible: e.target.checked })} /> Page visible sur le site</label>}
    <div className="row end">{!isNew && page.path !== '/' && <Btn kind="danger" onClick={remove}>Supprimer</Btn>}<div className="grow" /><Btn kind="ghost" onClick={onClose}>Annuler</Btn><Btn busy={busy} disabled={!p.title} onClick={save}>{isNew ? 'Créer' : 'Appliquer'}</Btn></div>
  </Modal>;
}

function DesignPanel({ site, def, tv, plan, ws, updSite, reload, siteId, latest }) {
  const s = site.settings || {}; const [busy, run] = useAction(); const [themes, setThemes] = useState(null);
  const opts = def.options && def.options.length ? def.options : ['colors.primary', 'colors.secondary', 'colors.background', 'colors.text', 'fonts.heading', 'fonts.body', 'radius'];
  const val = (k) => { const v = getIn(s, 'design.' + k); return v != null && v !== '' ? v : getIn(def.tokens || {}, k); };
  const set = (k, v) => updSite({ settings: setIn(s, 'design.' + k, v) });
  const LABELS = { 'colors.primary': 'Couleur principale', 'colors.secondary': 'Couleur secondaire', 'colors.background': 'Fond', 'colors.surface': 'Fond des blocs', 'colors.text': 'Texte', 'colors.muted': 'Texte secondaire', 'fonts.heading': 'Police des titres', 'fonts.body': 'Police du texte', radius: 'Arrondi des angles' };
  return <div className="panel-sec">
    <h3>Thème : {tv ? tv.theme.name + ' ' + tv.version : '—'}</h3>
    <p className="muted">Vos réglages s’appliquent à votre site uniquement : le thème d’origine n’est jamais modifié.</p>
    {latest && tv && latest.id !== tv.id && <div className="alert alert-info">Nouvelle version {latest.version} du thème disponible. <button className="link" disabled={busy} onClick={() => confirm('Passer à la version ' + latest.version + ' ? Vos textes, images et réglages sont conservés ; vérifiez l’aperçu avant de republier.') && run(async () => { await rpc('update_site_theme_version', { p_site: siteId }); await reload(); }, 'Thème mis à jour (brouillon).')}>Mettre à jour le thème</button></div>}
    {opts.map((k) => k.startsWith('colors.') ? <Field key={k} label={LABELS[k] || k}><div className="row sm"><input type="color" value={val(k) || '#000000'} onChange={(e) => set(k, e.target.value)} /><Input value={val(k) || ''} maxLength={7} onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && set(k, e.target.value)} /></div></Field>
      : k.startsWith('fonts.') ? <Field key={k} label={LABELS[k]}><Select value={val(k) || 'Inter'} onChange={(e) => set(k, e.target.value)} options={Object.keys(Render.FONTS).map((f) => ({ value: f, label: f }))} /></Field>
      : k === 'radius' ? <Field key={k} label={LABELS.radius + ' : ' + (val('radius') ?? 14) + ' px'}><input type="range" min="0" max="32" value={val('radius') ?? 14} onChange={(e) => set('radius', +e.target.value)} /></Field> : null)}
    <div className="row"><button className="link" onClick={() => updSite({ settings: { ...s, design: {} } })}>Revenir aux réglages du thème</button></div>
    <hr /><h3>Changer de thème</h3><p className="muted">Vos pages et vos textes sont conservés ; seule la présentation change.</p>
    {!themes ? <Btn kind="ghost" onClick={() => run(async () => setThemes(await q(sb.from('themes').select('id, name, price_xof, min_plan_rank').eq('status', 'published').order('sort'))))}>Voir les thèmes disponibles</Btn>
      : <ul className="list">{themes.map((t) => { const ok = plan && plan.rank >= t.min_plan_rank; return <li key={t.id}><button disabled={!ok || (tv && tv.theme.id === t.id)} onClick={() => confirm('Appliquer le thème ' + t.name + ' ?') && run(async () => { await q(sb.from('sites').update({ theme_id: t.id, theme_version_id: null }).eq('id', siteId)); await reload(); }, 'Thème appliqué.')}>{t.name}<small>{!ok ? 'formule supérieure requise' : t.price_xof ? 'thème payant' : 'inclus'}</small></button></li>; })}</ul>}
  </div>;
}

function SettingsPanel({ site, pages, ws, updSite }) {
  const s = site.settings || {}; const idn = s.identity || {}; const seo = s.seo || {}; const soc = s.social || {}; const nav = Array.isArray(site.navigation) ? site.navigation : [];
  const setS = (path, v) => updSite({ settings: setIn(s, path, v) });
  const setNav = (l) => updSite({ navigation: l });
  return <div className="panel-sec">
    <Field label="Nom du site (interne)"><Input value={site.name} maxLength={120} onChange={(e) => updSite({ name: e.target.value })} /></Field>
    <h3>Identité</h3>
    <Field label="Nom affiché"><Input value={idn.name || ''} onChange={(e) => setS('identity.name', e.target.value)} /></Field>
    <Field label="Slogan"><Input value={idn.tagline || ''} onChange={(e) => setS('identity.tagline', e.target.value)} /></Field>
    <ImageField label="Logo" value={idn.logo} onChange={(v) => setS('identity.logo', v)} ws={ws} />
    <ImageField label="Icône d’onglet (favicon)" value={idn.favicon} onChange={(v) => setS('identity.favicon', v)} ws={ws} />
    <Field label="E-mail"><Input type="email" value={idn.email || ''} onChange={(e) => setS('identity.email', e.target.value)} /></Field>
    <Field label="Téléphone"><Input value={idn.phone || ''} onChange={(e) => setS('identity.phone', e.target.value)} /></Field>
    <Field label="WhatsApp" hint="Avec l’indicatif, ex. 221771234567 — affiche un bouton WhatsApp."><Input value={idn.whatsapp || ''} onChange={(e) => setS('identity.whatsapp', e.target.value)} /></Field>
    <Field label="Adresse"><Input value={idn.address || ''} onChange={(e) => setS('identity.address', e.target.value)} /></Field>
    <h3>Menu de navigation</h3>
    {nav.map((n, i) => <div key={i} className="row sm"><Input value={n.label} onChange={(e) => setNav(nav.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /><Select value={pages.some((p) => p.path === n.url) ? n.url : ''} onChange={(e) => setNav(nav.map((x, j) => (j === i ? { ...x, url: e.target.value || x.url } : x)))} options={[{ value: '', label: n.url }, ...pages.map((p) => ({ value: p.path, label: p.title || p.path }))]} />{i > 0 && <button className="icon-btn" onClick={() => { const l = [...nav]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; setNav(l); }}><ArrowUp size={15} /></button>}<button className="icon-btn" onClick={() => setNav(nav.filter((_, j) => j !== i))}><X size={15} /></button></div>)}
    {nav.length < 8 && <button className="link" onClick={() => setNav([...nav, { label: 'Nouveau lien', url: '/' }])}>+ Ajouter un lien</button>}
    <h3>Référencement (Google)</h3>
    <Field label="Titre du site"><Input value={seo.title || ''} maxLength={70} onChange={(e) => setS('seo.title', e.target.value)} /></Field>
    <Field label="Description"><Area rows={3} maxLength={300} value={seo.description || ''} onChange={(e) => setS('seo.description', e.target.value)} /></Field>
    <ImageField label="Image de partage (réseaux sociaux)" value={seo.image} onChange={(v) => setS('seo.image', v)} ws={ws} />
    <label className="check"><input type="checkbox" checked={!!seo.noindex} onChange={(e) => setS('seo.noindex', e.target.checked)} /> Masquer le site des moteurs de recherche</label>
    <h3>Réseaux sociaux</h3>
    {['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube', 'x'].map((k) => <Field key={k} label={k[0].toUpperCase() + k.slice(1)}><Input value={soc[k] || ''} placeholder="https://…" onChange={(e) => setS('social.' + k, e.target.value)} /></Field>)}
  </div>;
}

function PublishPanel({ site, pubs, plan, reload, siteId, unpublished, flush }) {
  const [busy, run] = useAction();
  return <div className="panel-sec">
    <h3>État</h3>
    <p><Badge tone={STATUS[site.status][1]}>{STATUS[site.status][0]}</Badge> {site.published_at && <span className="muted">dernière publication {fmtDateTime(site.published_at)}</span>}</p>
    {!plan && <div className="alert alert-warn">Abonnement inactif : publication impossible. <a href="#/facturation">Renouveler</a></div>}
    {unpublished && <div className="alert alert-info">Vous avez des modifications non publiées. Elles sont visibles dans l’aperçu uniquement.</div>}
    {site.status === 'published' && <Btn kind="ghost" busy={busy} onClick={() => confirm('Mettre le site hors ligne ? Les visiteurs verront une page introuvable.') && run(async () => { await flush(); await rpc('unpublish_site', { p_site: siteId }); await reload(); }, 'Site hors ligne.')}>Mettre hors ligne</Btn>}
    <h3>Versions publiées</h3>
    {pubs.length ? <ul className="list">{pubs.map((p) => <li key={p.rev}><span>Version {p.rev}<small>{fmtDateTime(p.created_at)}</small></span>{site.published_rev === p.rev && site.status === 'published' ? <Badge tone="green">en ligne</Badge> : <button className="link" disabled={!plan} onClick={() => confirm('Remettre en ligne la version ' + p.rev + ' ? Votre brouillon actuel n’est pas modifié.') && run(async () => { await rpc('restore_publication', { p_site: siteId, p_rev: p.rev }); await reload(); }, 'Version remise en ligne.')}>Remettre en ligne</button>}</li>)}</ul> : <p className="muted">Aucune publication pour l’instant.</p>}
  </div>;
}
