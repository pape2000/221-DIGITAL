import { useState, useMemo, useRef } from 'react';
import { sb, q, rpc, fmtXof, fmtDate, fmtDateTime, CONFIG } from '../lib/sb';
import { Card, Btn, Field, Input, Area, Select, Badge, Empty, Loading, ErrorBox, Modal, useLoad, useAction } from '../ui/kit';
import { DataTable, confirmTyped } from '../ui/data';
import { themePreviewHtml } from '../pages/NewSite';
import { SectionForm } from '../pages/Editor';
import Render from '../../lib/render/index.js';

const TS = { published: ['Publié', 'green'], draft: ['Brouillon', 'grey'], testing: ['En test', 'blue'], retired: ['Archivé', 'red'] };

/* ---------------- Laboratoire de thèmes ---------------- */
export function ThemesLab() {
  const d = useLoad(async () => ({ themes: await q(sb.from('themes').select('*, category:theme_categories(id, name), versions:theme_versions(id, version, status, created_at, published_at, changelog, definition)').order('sort')), cats: await q(sb.from('theme_categories').select('*').order('sort')), plans: await q(sb.from('plans').select('id, name, rank').order('rank')), sites: await q(sb.from('sites').select('id, name, subdomain, status, theme_id, theme_version_id, workspace:workspaces(name)')) }), []);
  const [edit, setEdit] = useState(null); const [ver, setVer] = useState(null); const [usage, setUsage] = useState(null); const [busy, run] = useAction(); const file = useRef(); const img = useRef(); const [imgFor, setImgFor] = useState(null);
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const { themes, cats, plans, sites } = d.data;
  const planLabel = (rank) => { const ok = plans.filter((p) => p.rank >= rank).map((p) => p.name); return ok.length === plans.length ? 'toutes les formules' : ok.join(', ') || 'aucune formule'; };
  const setStatus = (t, status, msg) => run(async () => { if (status === 'published' && !t.versions.some((v) => v.status === 'published')) throw new Error('Publiez d’abord une version du thème.'); await q(sb.from('themes').update({ status }).eq('id', t.id)); d.reload(); }, msg);
  const saveTheme = () => run(async () => { const row = { slug: edit.slug, name: edit.name, description: edit.description, category_id: edit.category_id || null, price_xof: +edit.price_xof || 0, min_plan_rank: +edit.min_plan_rank || 0, sort: +edit.sort || 0, tags: String(edit.tags || '').split(',').map((x) => x.trim()).filter(Boolean) }; if (edit.id) await q(sb.from('themes').update(row).eq('id', edit.id)); else await q(sb.from('themes').insert({ ...row, status: 'draft' })); setEdit(null); d.reload(); }, 'Thème enregistré.');
  const importJson = (f) => run(async () => {
    const j = JSON.parse(await f.text()); const def = j.definition || j; const errs = validateDef(def); if (errs.length) throw new Error(errs[0]);
    const slug = String(j.slug || f.name.replace(/\.json$/, '')).toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 60);
    const t = await q(sb.from('themes').insert({ slug, name: j.name || slug, description: j.description || '', status: 'draft', price_xof: +j.price_xof || 0, min_plan_rank: +j.min_plan_rank || 1, tags: j.tags || [] }).select().single());
    await q(sb.from('theme_versions').insert({ theme_id: t.id, version: /^\d+\.\d+\.\d+$/.test(j.version || '') ? j.version : '1.0.0', status: 'draft', definition: def, changelog: 'Import' }));
    d.reload();
  }, 'Thème importé en brouillon : testez-le puis publiez une version.');
  const uploadPreview = (t, files) => run(async () => {
    const urls = [];
    for (const f of files) { const path = `platform/themes/${t.slug}/${Date.now()}-${f.name.toLowerCase().replace(/[^a-z0-9.]/g, '-')}`; const up = await sb.storage.from('site-media').upload(path, f, { contentType: f.type }); if (up.error) throw up.error; urls.push(CONFIG.mediaBase + path); }
    await q(sb.from('themes').update({ preview_images: [...(t.preview_images || []), ...urls] }).eq('id', t.id)); d.reload();
  }, 'Images ajoutées.');
  return <>
    <div className="page-head"><h1>Laboratoire de thèmes</h1><div className="row"><input ref={file} type="file" accept="application/json" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importJson(f); }} /><Btn kind="ghost" onClick={() => file.current.click()}>Importer (JSON)</Btn><Btn onClick={() => setEdit({ slug: '', name: '', description: '', price_xof: 0, min_plan_rank: 1, sort: 0, tags: '' })}>Nouveau thème</Btn></div></div>
    <p className="muted">Cycle : brouillon → en test (visible par l’administration) → publié (catalogue client) → archivé. Une version publiée est figée : les sites restent sur leur version jusqu’à ce que le client clique « Mettre à jour le thème ».</p>
    <input ref={img} type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length && imgFor) uploadPreview(imgFor, fs); }} />
    {themes.map((t) => { const used = sites.filter((s) => s.theme_id === t.id); const live = t.versions.find((v) => v.status === 'published'); return <Card key={t.id} title={<>{t.name} <Badge tone={TS[t.status][1]}>{TS[t.status][0]}</Badge> {t.price_xof ? <Badge tone="amber">{fmtXof(t.price_xof)}</Badge> : <Badge tone="green">Gratuit</Badge>}</>}
      actions={<><button className="link" onClick={() => setUsage(t)}>{used.length} site(s)</button><Btn kind="ghost" className="btn btn-ghost sm" onClick={() => setEdit({ ...t, category_id: t.category && t.category.id, tags: (t.tags || []).join(', ') })}>Modifier</Btn>
        {t.status !== 'published' && <Btn className="btn btn-primary sm" busy={busy} onClick={() => setStatus(t, 'published', 'Thème publié dans le catalogue.')}>Publier</Btn>}
        {t.status === 'published' && <Btn kind="ghost" className="btn btn-ghost sm" busy={busy} onClick={() => confirm('Dépublier ce thème ? Il ne sera plus proposé ; les sites qui l’utilisent continuent de fonctionner.') && setStatus(t, 'testing', 'Thème retiré du catalogue (en test).')}>Dépublier</Btn>}
        {t.status !== 'retired' && <Btn kind="ghost" className="btn btn-ghost sm" busy={busy} onClick={() => confirm('Archiver ce thème ?') && setStatus(t, 'retired', 'Thème archivé.')}>Archiver</Btn>}
        <Btn className="btn btn-primary sm" onClick={() => { const last = [...t.versions].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]; setVer({ theme: t, version: nextVersion(t.versions), json: JSON.stringify(last ? last.definition : STARTER, null, 2), changelog: '' }); }}>Nouvelle version</Btn></>}>
      <div className="theme-admin"><div className="theme-thumb small">{live && <iframe title={t.name} sandbox="" srcDoc={themePreviewHtml(live, t.name)} tabIndex={-1} />}</div>
        <div><p className="muted">{t.description}</p><p>Catégorie : {t.category ? t.category.name : '—'} · Disponible pour : <strong>{planLabel(t.min_plan_rank)}</strong> · Version en ligne : {live ? live.version : 'aucune'}</p>
          <div className="row sm">{(t.preview_images || []).map((u) => <img key={u} className="thumb-img" src={u} alt="" />)}<button className="link" onClick={() => { setImgFor(t); img.current.click(); }}>+ Images de présentation</button></div></div></div>
      <DataTable search={false} pageSize={5} rows={[...t.versions].sort((a, b) => b.created_at.localeCompare(a.created_at))} columns={[{ key: 'version', label: 'Version' }, { key: 'status', label: 'Statut', render: (v) => ({ draft: 'brouillon', published: 'publiée', deprecated: 'remplacée' }[v.status]) }, { key: 'created_at', label: 'Créée', render: (v) => fmtDate(v.created_at) }, { key: 'published_at', label: 'Publiée', render: (v) => fmtDate(v.published_at) }, { key: 'n', label: 'Sites', render: (v) => sites.filter((s) => s.theme_version_id === v.id).length }, { key: 'changelog', label: 'Notes' },
        { key: 'a', label: '', sortable: false, render: (v) => <span className="row sm"><button className="link" onClick={() => setVer({ theme: t, preview: v })}>Tester</button>{v.status === 'draft' && <><button className="link" onClick={() => setVer({ theme: t, id: v.id, version: v.version, json: JSON.stringify(v.definition, null, 2), changelog: v.changelog })}>Modifier</button><button className="link" onClick={() => confirm('Publier la version ' + v.version + ' ? Elle sera figée et proposée aux nouveaux sites ; les sites existants pourront s’y mettre à jour.') && run(async () => { await rpc('admin_publish_theme_version', { p_version: v.id }); d.reload(); }, 'Version publiée.')}>Publier</button><button className="link danger" onClick={() => run(async () => { await q(sb.from('theme_versions').delete().eq('id', v.id)); d.reload(); }, 'Brouillon supprimé.')}>Supprimer</button></>}</span> }]} />
    </Card>; })}
    {edit && <Modal title={edit.id ? 'Modifier le thème' : 'Nouveau thème'} onClose={() => setEdit(null)}>
      <div className="form-grid"><Field label="Nom"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field><Field label="Identifiant"><Input value={edit.slug} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} /></Field>
        <Field label="Catégorie"><Select value={edit.category_id || ''} onChange={(e) => setEdit({ ...edit, category_id: e.target.value })} options={[{ value: '', label: '—' }, ...cats.map((c) => ({ value: c.id, label: c.name }))]} /></Field>
        <Field label="Prix (FCFA)" hint="0 = thème gratuit, inclus dans les formules compatibles"><Input type="number" min="0" value={edit.price_xof} onChange={(e) => setEdit({ ...edit, price_xof: e.target.value })} /></Field>
        <Field label="Formules compatibles"><Select value={edit.min_plan_rank} onChange={(e) => setEdit({ ...edit, min_plan_rank: +e.target.value })} options={[{ value: 0, label: 'Toutes' }, ...plans.map((p) => ({ value: p.rank, label: p.name + ' et supérieures' }))]} /></Field>
        <Field label="Ordre d’affichage"><Input type="number" value={edit.sort} onChange={(e) => setEdit({ ...edit, sort: e.target.value })} /></Field></div>
      <Field label="Étiquettes (virgules)"><Input value={edit.tags} onChange={(e) => setEdit({ ...edit, tags: e.target.value })} /></Field>
      <Field label="Description"><Area rows={3} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
      <div className="row end"><Btn busy={busy} disabled={!edit.name || edit.slug.length < 2} onClick={saveTheme}>Enregistrer</Btn></div></Modal>}
    {usage && <Modal title={'Sites utilisant ' + usage.name} onClose={() => setUsage(null)}><DataTable search={false} rows={sites.filter((s) => s.theme_id === usage.id)} columns={[{ key: 'name', label: 'Site' }, { key: 'w', label: 'Client', render: (s) => s.workspace && s.workspace.name }, { key: 'v', label: 'Version', render: (s) => (usage.versions.find((v) => v.id === s.theme_version_id) || {}).version || '—' }, { key: 'status', label: 'Statut' }, { key: 'subdomain', label: 'Voir', render: (s) => (s.status === 'published' ? <a href={'/s/' + s.subdomain + '/'} target="_blank" rel="noopener">ouvrir</a> : '—') }]} empty="Aucun site n’utilise ce thème." /></Modal>}
    {ver && <VersionModal ver={ver} onClose={() => setVer(null)} onSaved={() => { setVer(null); d.reload(); }} />}
  </>;
}

/* ---------------- Laboratoire de sections ---------------- */
const SS = { draft: ['Brouillon', 'grey'], testing: ['En test', 'blue'], published: ['Publiée', 'green'], retired: ['Retirée', 'red'] };
const CODE_STARTER = { html: '<div class="bandeau"><strong>{{titre}}</strong><span>{{texte}}</span></div>', css: '.bandeau{display:flex;gap:12px;justify-content:center;align-items:center;padding:22px;background:var(--c-primary);color:var(--c-on-primary);font-size:18px}', height: 90, fields: [{ key: 'titre', label: 'Titre' }, { key: 'texte', label: 'Texte' }] };
export function demoSnapshot(sectionPayload) {
  const atlas = { tokens: { colors: { primary: '#2F6BFF', secondary: '#142C6E', background: '#FFFFFF', surface: '#F3F6FC', text: '#0E1628', muted: '#5B6780', onPrimary: '#FFFFFF' }, fonts: { heading: 'Poppins', body: 'Inter' }, radius: 14 } };
  return { site: { name: 'Site de démonstration', settings: { identity: { name: 'Site de démonstration' } }, navigation: [{ label: 'Accueil', url: '/' }], branding: false }, theme: atlas,
    pages: [{ path: '/', title: 'Accueil', sections: [{ id: 'd1', type: 'hero', content: { eyebrow: 'Démonstration', title: 'Votre section dans un vrai site', subtitle: 'La section testée apparaît ci-dessous, entre deux sections standard.' } }, { ...sectionPayload, id: 'test' }, { id: 'd2', type: 'cta', content: { title: 'Fin de la page de démonstration' } }] }] };
}
export function SectionsLab() {
  const d = useLoad(async () => ({ tpls: await q(sb.from('section_templates').select('*, versions:section_template_versions(id, version, status, definition, created_at, published_at, changelog)').order('created_at', { ascending: false })), plans: await q(sb.from('plans').select('id, name, rank').order('rank')), used: await q(sb.from('sections').select('content').eq('type', 'library')) }), []);
  const [edit, setEdit] = useState(null); const [ver, setVer] = useState(null); const [busy, run] = useAction();
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const usedBy = (vid) => d.data.used.filter((s) => s.content && s.content.template_version === vid).length;
  const setStatus = (t, status, msg) => run(async () => { if (status === 'published' && !t.versions.some((v) => v.status === 'published')) throw new Error('Publiez d’abord une version de la section.'); await q(sb.from('section_templates').update({ status }).eq('id', t.id)); d.reload(); }, msg);
  return <>
    <div className="page-head"><h1>Laboratoire de sections</h1><Btn onClick={() => setEdit({ key: '', name: '', description: '', kind: 'visual', min_plan_rank: 0 })}>Nouvelle section</Btn></div>
    <p className="muted">Deux modes : <strong>visuel</strong> (préréglage d’un type de section, modifiable sans code) ou <strong>code contrôlé</strong> (HTML et CSS assainis, affichés dans un cadre isolé sans aucun script). Chaque site publié embarque la version utilisée : publier une nouvelle version ne modifie pas les sites existants.</p>
    {d.data.tpls.length ? d.data.tpls.map((t) => <Card key={t.id} title={<>{t.name} <Badge tone={SS[t.status][1]}>{SS[t.status][0]}</Badge> <Badge>{t.kind === 'code' ? 'Code contrôlé' : 'Visuelle'}</Badge></>} actions={<>
        {t.status !== 'published' ? <Btn className="btn btn-primary sm" busy={busy} onClick={() => setStatus(t, 'published', 'Section disponible pour les clients.')}>Publier</Btn> : <Btn kind="ghost" className="btn btn-ghost sm" busy={busy} onClick={() => setStatus(t, 'testing', 'Section dépubliée (les sites qui l’utilisent la gardent).')}>Dépublier</Btn>}
        {t.status !== 'retired' && <Btn kind="ghost" className="btn btn-ghost sm" busy={busy} onClick={() => confirm('Retirer cette section ?') && setStatus(t, 'retired', 'Section retirée.')}>Retirer</Btn>}
        <Btn kind="ghost" className="btn btn-ghost sm" onClick={() => setEdit({ ...t })}>Modifier</Btn>
        <Btn className="btn btn-primary sm" onClick={() => { const last = [...t.versions].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]; setVer({ tpl: t, version: nextVersion(t.versions), def: last ? last.definition : (t.kind === 'code' ? CODE_STARTER : { base: 'cta', content: { title: 'Titre', subtitle: 'Sous-titre' }, style: {} }), changelog: '' }); }}>Nouvelle version</Btn></>}>
      <p className="muted">{t.description} · clé <code>{t.key}</code> · disponible pour {t.min_plan_rank ? (d.data.plans.filter((p) => p.rank >= t.min_plan_rank).map((p) => p.name).join(', ')) : 'toutes les formules'}</p>
      <DataTable search={false} pageSize={5} rows={[...t.versions].sort((a, b) => b.created_at.localeCompare(a.created_at))} columns={[{ key: 'version', label: 'Version' }, { key: 'status', label: 'Statut', render: (v) => ({ draft: 'brouillon', published: 'publiée', deprecated: 'remplacée' }[v.status]) }, { key: 'u', label: 'Utilisations', render: (v) => usedBy(v.id) }, { key: 'published_at', label: 'Publiée', render: (v) => fmtDate(v.published_at) }, { key: 'changelog', label: 'Notes' },
        { key: 'a', label: '', sortable: false, render: (v) => <span className="row sm"><button className="link" onClick={() => setVer({ tpl: t, preview: v })}>Tester</button>{v.status === 'draft' && <><button className="link" onClick={() => setVer({ tpl: t, id: v.id, version: v.version, def: v.definition, changelog: v.changelog })}>Modifier</button><button className="link" onClick={() => confirm('Publier la version ' + v.version + ' ?') && run(async () => { await rpc('admin_publish_section_version', { p_version: v.id }); d.reload(); }, 'Version publiée.')}>Publier</button></>}</span> }]} empty="Aucune version." />
    </Card>) : <Empty title="Aucune section" text="Créez une section visuelle ou en code contrôlé, testez-la sur le site de démonstration, puis publiez-la." />}
    {edit && <Modal title={edit.id ? 'Modifier la section' : 'Nouvelle section'} onClose={() => setEdit(null)}>
      <div className="form-grid"><Field label="Nom"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field><Field label="Clé"><Input value={edit.key} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, key: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} /></Field>
        <Field label="Mode"><Select value={edit.kind} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, kind: e.target.value })} options={[{ value: 'visual', label: 'Visuelle (sans code)' }, { value: 'code', label: 'Code contrôlé' }]} /></Field>
        <Field label="Disponibilité"><Select value={edit.min_plan_rank} onChange={(e) => setEdit({ ...edit, min_plan_rank: +e.target.value })} options={[{ value: 0, label: 'Toutes les formules' }, ...d.data.plans.map((p) => ({ value: p.rank, label: p.name + ' et supérieures' }))]} /></Field></div>
      <Field label="Description"><Area rows={2} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
      <div className="row end"><Btn busy={busy} disabled={!edit.name || edit.key.length < 2} onClick={() => run(async () => { const row = { key: edit.key, name: edit.name, description: edit.description, kind: edit.kind, min_plan_rank: edit.min_plan_rank }; if (edit.id) await q(sb.from('section_templates').update(row).eq('id', edit.id)); else await q(sb.from('section_templates').insert({ ...row, status: 'draft' })); setEdit(null); d.reload(); }, 'Section enregistrée.')}>Enregistrer</Btn></div></Modal>}
    {ver && <SectionVersionModal ver={ver} onClose={() => setVer(null)} onSaved={() => { setVer(null); d.reload(); }} />}
  </>;
}
function SectionVersionModal({ ver, onClose, onSaved }) {
  const isCode = ver.tpl.kind === 'code'; const [v, setV] = useState(ver); const [busy, run] = useAction();
  const def = ver.preview ? ver.preview.definition : v.def;
  const fields = isCode ? (def.fields || []) : [];
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.label])));
  const payload = isCode ? { type: 'library', content: { values }, template: { kind: 'code', definition: def } } : { type: 'library', content: {}, template: { kind: 'visual', definition: def } };
  const html = Render.renderPage(demoSnapshot(payload), '/', { preview: true, link: () => '#' });
  const setDef = (patch) => setV({ ...v, def: { ...v.def, ...patch } });
  const editor = ver.preview ? null : isCode ? <>
    <Field label="HTML" hint="Balises de texte, images https et liens uniquement. Scripts, formulaires, cadres et attributs on… sont supprimés. Variables : {{cle}}."><Area className="input code" rows={8} value={def.html} onChange={(e) => setDef({ html: e.target.value })} spellCheck={false} /></Field>
    <Field label="CSS" hint="@import et url() non https supprimés. Variables du thème disponibles : var(--c-primary), var(--f-heading)…"><Area className="input code" rows={6} value={def.css} onChange={(e) => setDef({ css: e.target.value })} spellCheck={false} /></Field>
    <div className="form-grid"><Field label="Hauteur (px)"><Input type="number" min="40" max="2000" value={def.height} onChange={(e) => setDef({ height: +e.target.value })} /></Field><Field label="Champs modifiables (clé:Libellé, un par ligne)"><Area rows={3} value={(def.fields || []).map((f) => f.key + ':' + f.label).join('\n')} onChange={(e) => setDef({ fields: e.target.value.split('\n').map((l) => l.split(':')).filter((p) => /^[a-z0-9_]+$/.test((p[0] || '').trim())).map((p) => ({ key: p[0].trim(), label: (p[1] || p[0]).trim() })) })} /></Field></div>
  </> : <>
    <Field label="Type de base"><Select value={def.base} onChange={(e) => setDef({ base: e.target.value })} options={Object.entries(Render.SECTION_TYPES).map(([k, t]) => ({ value: k, label: t.label }))} /></Field>
    <SectionForm sec={{ id: 'lab', type: def.base, content: def.content || {}, style: def.style || {} }} onChange={(s) => setDef({ content: s.content, style: s.style })} ws={null} pages={[{ path: '/', title: 'Accueil' }]} noMedia />
  </>;
  return <Modal title={(ver.preview ? 'Test ' + ver.preview.version : (ver.id ? 'Version ' : 'Nouvelle version ') + v.version) + ' — ' + ver.tpl.name} onClose={onClose} wide>
    <div className={ver.preview ? '' : 'lab'}>
      {!ver.preview && <div>{!ver.id && <Field label="Version"><Input value={v.version} onChange={(e) => setV({ ...v, version: e.target.value })} /></Field>}{editor}<Field label="Notes de version"><Input value={v.changelog} onChange={(e) => setV({ ...v, changelog: e.target.value })} /></Field>
        <div className="row end"><Btn busy={busy} disabled={!/^\d+\.\d+\.\d+$/.test(v.version)} onClick={() => run(async () => { if (ver.id) await q(sb.from('section_template_versions').update({ definition: v.def, changelog: v.changelog }).eq('id', ver.id)); else await q(sb.from('section_template_versions').insert({ template_id: ver.tpl.id, version: v.version, definition: v.def, changelog: v.changelog })); onSaved(); }, 'Brouillon enregistré.')}>Enregistrer le brouillon</Btn></div></div>}
      <div>{isCode && fields.length > 0 && <div className="form-grid">{fields.map((f) => <Field key={f.key} label={'Essai — ' + f.label}><Input value={values[f.key] || ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} /></Field>)}</div>}
        <p className="muted">Site de démonstration (rendu identique aux sites publiés) :</p><iframe className="preview-frame" title="Démonstration" sandbox="" srcDoc={html} /></div>
    </div>
  </Modal>;
}

/* ---------- Laboratoire de thèmes ---------- */
export const nextVersion = (vs) => { const v = (vs || []).map((x) => x.version.split('.').map(Number)).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0]; return v ? `${v[0]}.${v[1] + 1}.0` : '1.0.0'; };
export const STARTER = { tokens: { colors: { primary: '#2F6BFF', secondary: '#142C6E', background: '#FFFFFF', surface: '#F3F6FC', text: '#0E1628', muted: '#5B6780', onPrimary: '#FFFFFF' }, fonts: { heading: 'Poppins', body: 'Inter' }, radius: 12, layout: 'classic' }, options: ['colors.primary', 'colors.secondary', 'fonts.heading', 'fonts.body', 'radius'], sections: Object.keys(Render.SECTION_TYPES), defaults: { settings: { identity: { name: 'Mon site' } }, navigation: [{ label: 'Accueil', url: '/' }], pages: [{ path: '/', title: 'Accueil', sections: [{ type: 'hero', content: { title: 'Titre principal', subtitle: 'Sous-titre' } }] }] } };

export function validateDef(d) {
  const errs = [];
  if (!d || typeof d !== 'object') return ['La définition doit être un objet JSON.'];
  if (!d.tokens || !d.tokens.colors) errs.push('« tokens.colors » est obligatoire.');
  if (!d.defaults || !Array.isArray(d.defaults.pages) || !d.defaults.pages.length) errs.push('« defaults.pages » doit contenir au moins une page.');
  if (d.defaults && Array.isArray(d.defaults.pages) && !d.defaults.pages.some((p) => p.path === '/')) errs.push('Une page d’accueil (path « / ») est obligatoire.');
  for (const p of (d.defaults && d.defaults.pages) || []) for (const s of p.sections || []) if (!Render.SECTION_TYPES[s.type]) errs.push(`Type de section inconnu : ${s.type}`);
  for (const c of Object.values((d.tokens && d.tokens.colors) || {})) if (!/^#[0-9a-f]{3,8}$/i.test(c)) errs.push('Couleur invalide : ' + c);
  return errs;
}
export function VersionModal({ ver, onClose, onSaved }) {
  const [v, setV] = useState(ver); const [busy, run] = useAction();
  let parsed = null, errs = []; if (!ver.preview) { try { parsed = JSON.parse(v.json); errs = validateDef(parsed); } catch (e) { errs = ['JSON invalide : ' + e.message]; } }
  const def = ver.preview ? ver.preview.definition : parsed;
  const html = def && !errs.length ? themePreviewHtml(def, ver.theme.name) : '';
  return <Modal title={(ver.preview ? 'Aperçu ' + ver.preview.version : (ver.id ? 'Version ' : 'Nouvelle version ') + v.version) + ' — ' + ver.theme.name} onClose={onClose} wide>
    {ver.preview ? <iframe className="preview-frame" title="Aperçu" sandbox="" srcDoc={html} /> : <div className="lab">
      <div><div className="form-grid"><Field label="Version"><Input value={v.version} disabled={!!ver.id} onChange={(e) => setV({ ...v, version: e.target.value })} /></Field><Field label="Notes de version"><Input value={v.changelog} onChange={(e) => setV({ ...v, changelog: e.target.value })} /></Field></div>
        <Field label="Définition (jetons, sections autorisées, pages par défaut)"><Area className="input code" rows={22} value={v.json} onChange={(e) => setV({ ...v, json: e.target.value })} spellCheck={false} /></Field>
        {errs.map((e) => <div key={e} className="alert alert-error">{e}</div>)}
        <div className="row end"><Btn busy={busy} disabled={errs.length > 0 || !/^\d+\.\d+\.\d+$/.test(v.version)} onClick={() => run(async () => { const row = { definition: parsed, changelog: v.changelog }; if (ver.id) await q(sb.from('theme_versions').update(row).eq('id', ver.id)); else await q(sb.from('theme_versions').insert({ ...row, theme_id: ver.theme.id, version: v.version, status: 'draft' })); onSaved(); }, 'Brouillon de version enregistré.')}>Enregistrer le brouillon</Btn></div></div>
      <div>{html ? <iframe className="preview-frame" title="Test" sandbox="" srcDoc={html} /> : <Empty title="Aperçu indisponible" text="Corrigez la définition pour voir le rendu." />}</div></div>}
  </Modal>;
}

export function Plans({ owner }) {
  const d = useLoad(() => q(sb.from('plans').select('*').order('sort')), []); const [e, setE] = useState(null); const [busy, run] = useAction();
  return <><div className="page-head"><h1>Formules</h1>{owner && <Btn onClick={() => setE({ id: '', name: '', description: '', rank: 1, price_month_xof: 0, price_year_xof: 0, max_sites: 1, max_pages_per_site: 5, storage_mb: 200, custom_domain: false, remove_branding: false, features: '[]', is_public: true, active: true, sort: 9, _new: true })}>Nouvelle formule</Btn>}</div><ErrorBox error={d.error} retry={d.reload} />
    <p className="muted">Les montants facturés sont toujours lus dans cette table par le serveur au moment du paiement.</p>
    <Card>{d.loading ? <Loading /> : <table className="table"><thead><tr><th>Formule</th><th>Mensuel</th><th>Annuel</th><th>Sites</th><th>Pages</th><th>Stockage</th><th>Domaine</th><th>Statut</th><th /></tr></thead><tbody>{(d.data || []).map((p) => <tr key={p.id}><td><strong>{p.name}</strong> <small className="muted">{p.id}</small></td><td>{fmtXof(p.price_month_xof)}</td><td>{fmtXof(p.price_year_xof)}</td><td>{p.max_sites}</td><td>{p.max_pages_per_site}</td><td>{p.storage_mb} Mo</td><td>{p.custom_domain ? 'oui' : 'non'}</td><td>{p.active ? (p.is_public ? 'publique' : 'cachée') : 'inactive'}</td><td>{owner && <button className="link" onClick={() => setE({ ...p, features: JSON.stringify(p.features) })}>Modifier</button>}</td></tr>)}</tbody></table>}</Card>
    {e && <Modal title={e._new ? 'Nouvelle formule' : 'Modifier ' + e.name} onClose={() => setE(null)}><div className="form-grid">
      {e._new && <Field label="Identifiant"><Input value={e.id} onChange={(x) => setE({ ...e, id: x.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} /></Field>}
      {[['name', 'Nom'], ['rank', 'Rang (accès aux thèmes)', 'number'], ['price_month_xof', 'Prix mensuel (FCFA)', 'number'], ['price_year_xof', 'Prix annuel (FCFA)', 'number'], ['max_sites', 'Sites maximum', 'number'], ['max_pages_per_site', 'Pages par site', 'number'], ['storage_mb', 'Stockage (Mo)', 'number'], ['sort', 'Ordre', 'number']].map(([k, l, t]) => <Field key={k} label={l}><Input type={t || 'text'} value={e[k]} onChange={(x) => setE({ ...e, [k]: t ? +x.target.value : x.target.value })} /></Field>)}</div>
      <Field label="Description"><Area rows={2} value={e.description} onChange={(x) => setE({ ...e, description: x.target.value })} /></Field>
      <Field label="Avantages affichés (JSON, liste de textes)"><Area rows={3} value={e.features} onChange={(x) => setE({ ...e, features: x.target.value })} /></Field>
      {[['custom_domain', 'Domaine personnalisé'], ['remove_branding', 'Sans mention 221 Digital'], ['is_public', 'Visible sur le site public'], ['active', 'Active']].map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={!!e[k]} onChange={(x) => setE({ ...e, [k]: x.target.checked })} /> {l}</label>)}
      <div className="row end"><Btn busy={busy} onClick={() => run(async () => { let features; try { features = JSON.parse(e.features); } catch (x) { throw new Error('Avantages : JSON invalide.'); } const { _new, created_at, updated_at, ...row } = { ...e, features }; if (_new) await q(sb.from('plans').insert(row)); else await q(sb.from('plans').update(row).eq('id', e.id)); setE(null); d.reload(); }, 'Formule enregistrée.')}>Enregistrer</Btn></div></Modal>}</>;
}

