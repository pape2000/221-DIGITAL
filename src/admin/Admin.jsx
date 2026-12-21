import { useState, useMemo } from 'react';
import { useApp } from '../lib/app';
import { sb, q, rpc, api, fmtXof, fmtDate, fmtDateTime, fmtBytes, errText, CONFIG } from '../lib/sb';
import { Card, Btn, Field, Input, Area, Select, Badge, Empty, Loading, ErrorBox, Modal, useLoad, useAction } from '../ui/kit';
import { STATUS, SUB } from '../pages/Dashboard';
import { themePreviewHtml } from '../pages/NewSite';
import Render from '../../lib/render/index.js';

/* Administration propriétaire de 221 Digital — séparée de l'espace client.
   Chaque écran lit des données réelles ; chaque action est revérifiée côté serveur (rôle plateforme). */
const MENU = [['', 'Vue d’ensemble'], ['clients', 'Clients'], ['sites', 'Sites'], ['abonnements', 'Abonnements'], ['paiements', 'Paiements et revenus'], ['themes', 'Thèmes'], ['formules', 'Formules'], ['domaines', 'Domaines'], ['stockage', 'Stockage'], ['journaux', 'Journaux'], ['securite', 'Sécurité et rôles'], ['parametres', 'Paramètres']];

/* Accès privé vers l'administration TerangaResto : jeton à usage unique (60 s) remis par POST */
export async function openTerangaResto() {
  const r = await api('owner-sso/issue');
  const f = document.createElement('form'); f.method = 'POST'; f.action = r.action; f.style.display = 'none';
  const i = document.createElement('input'); i.type = 'hidden'; i.name = 'token'; i.value = r.token; f.appendChild(i);
  document.body.appendChild(f); f.submit();
}

export function AdminApp({ route }) {
  const app = useApp(); const sec = route.parts[1] || ''; const [busy, run] = useAction(); const [menu, setMenu] = useState(false);
  const owner = app.platformRole === 'owner';
  return <div className={'shell admin' + (menu ? ' nav-open' : '')}>
    <aside className="side">
      <a className="logo" href="#/admin">221<span>Admin</span></a>
      <nav onClick={() => setMenu(false)}>{MENU.map(([k, l]) => <a key={k} href={'#/admin' + (k ? '/' + k : '')} className={sec === k ? 'on' : ''}>{l}</a>)}</nav>
      <div className="side-foot">
        {owner && CONFIG.terangarestoAdmin && <details className="private-access"><summary>Accès privé ▾</summary><button className="link" disabled={busy} onClick={() => run(openTerangaResto)}>Administration TerangaResto</button></details>}
        <a className="link" href="#/">← Mon espace client</a><span className="who">{app.user.email} · {app.platformRole}</span>
      </div>
    </aside>
    <div className="main"><header className="top"><button className="icon-btn burger" onClick={() => setMenu(!menu)} aria-label="Menu">☰</button><div className="grow" /><button className="btn btn-ghost sm" onClick={() => sb.auth.signOut()}>Se déconnecter</button></header>
      <main className="content">
        {sec === '' && <Overview />}{sec === 'clients' && <Clients />}{sec === 'sites' && <Sites />}{sec === 'abonnements' && <Subs />}{sec === 'paiements' && <Payments />}
        {sec === 'themes' && <Themes route={route} />}{sec === 'formules' && <Plans owner={owner} />}{sec === 'domaines' && <Domains />}{sec === 'stockage' && <Storage />}
        {sec === 'journaux' && <Logs />}{sec === 'securite' && <Security owner={owner} />}{sec === 'parametres' && <Settings owner={owner} />}
      </main></div>
  </div>;
}

function Overview() {
  const d = useLoad(() => rpc('admin_overview'), []);
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const o = d.data; const months = o.revenue_by_month || []; const max = Math.max(1, ...months.map((m) => m.xof));
  const k = (label, value, sub) => <div className="stat-card"><span>{label}</span><strong>{value}</strong>{sub && <small>{sub}</small>}</div>;
  return <>
    <div className="page-head"><h1>Vue d’ensemble</h1><span className="muted">Données réelles au {fmtDateTime(o.generated_at)}</span></div>
    <div className="stats-row">{k('Utilisateurs', o.users, `+${o.users_30d} sur 30 jours`)}{k('Clients', o.workspaces, `${o.workspaces_suspended} suspendu(s)`)}{k('Sites', o.sites, `${o.sites_published} en ligne · ${o.sites_suspended} suspendu(s)`)}{k('Revenus encaissés', fmtXof(o.revenue_xof_total), `${fmtXof(o.revenue_xof_30d)} sur 30 jours`)}</div>
    <div className="stats-row">{k('Abonnements actifs', (o.subscriptions || {}).active || 0, `${(o.subscriptions || {}).trialing || 0} en essai · ${(o.subscriptions || {}).past_due || 0} en retard`)}{k('Paiements en attente', o.payments_pending)}{k('Domaines personnalisés', Object.values(o.domains || {}).reduce((a, b) => a + b, 0), `${(o.domains || {}).active || 0} connectés`)}{k('Stockage', fmtBytes(o.storage_bytes))}</div>
    <Card title="Revenus par mois (12 derniers mois)">{months.length ? <div className="bars">{months.map((m) => <div key={m.month} className="bar"><span style={{ height: (m.xof / max) * 100 + '%' }} title={fmtXof(m.xof)} /><small>{m.month.slice(5)}/{m.month.slice(2, 4)}</small></div>)}</div> : <p className="muted">Aucun paiement encaissé pour l’instant.</p>}</Card>
  </>;
}

function Clients() {
  const [s, setS] = useState(''); const d = useLoad(() => rpc('admin_list_clients', { p_search: s, p_limit: 100 }), [s]); const [busy, run] = useAction(); const [grant, setGrant] = useState(null);
  const plans = useLoad(() => q(sb.from('plans').select('id, name')), []);
  return <>
    <div className="page-head"><h1>Clients</h1><Input placeholder="Rechercher (nom, e-mail)…" value={s} onChange={(e) => setS(e.target.value)} /></div>
    <ErrorBox error={d.error} retry={d.reload} />
    <Card>{d.loading ? <Loading /> : d.data && d.data.length ? <table className="table"><thead><tr><th>Client</th><th>Propriétaire</th><th>Sites</th><th>Abonnement</th><th>Payé</th><th>Inscrit</th><th /></tr></thead><tbody>{d.data.map((c) => <tr key={c.id}>
      <td><strong>{c.name}</strong>{c.status === 'suspended' && <Badge tone="red">suspendu</Badge>}</td><td>{c.owner_name}<br /><small className="muted">{c.owner_email}</small></td><td>{c.sites}</td>
      <td>{c.subscription ? <><Badge tone={SUB[c.subscription.status][1]}>{c.subscription.plan} · {SUB[c.subscription.status][0]}</Badge><br /><small className="muted">→ {fmtDate(c.subscription.end)}</small></> : '—'}</td><td>{fmtXof(c.paid_xof)}</td><td>{fmtDate(c.created_at)}</td>
      <td className="row sm"><button className="link" onClick={() => setGrant({ ws: c.id, name: c.name, plan: 'pro', days: 30, reason: '' })}>Offrir</button>{c.status === 'active' ? <button className="link danger" onClick={() => { const r = prompt('Motif de la suspension (visible par le client) :'); if (r) run(async () => { await rpc('admin_set_workspace_status', { p_workspace: c.id, p_status: 'suspended', p_reason: r }); d.reload(); }, 'Client suspendu.'); }}>Suspendre</button> : <button className="link" onClick={() => run(async () => { await rpc('admin_set_workspace_status', { p_workspace: c.id, p_status: 'active', p_reason: null }); d.reload(); }, 'Client réactivé.')}>Réactiver</button>}</td></tr>)}</tbody></table> : <Empty title="Aucun client" />}</Card>
    {grant && <Modal title={'Attribuer un abonnement — ' + grant.name} onClose={() => setGrant(null)}><Field label="Formule"><Select value={grant.plan} onChange={(e) => setGrant({ ...grant, plan: e.target.value })} options={(plans.data || []).map((p) => ({ value: p.id, label: p.name }))} /></Field><Field label="Durée (jours)"><Input type="number" min="1" max="730" value={grant.days} onChange={(e) => setGrant({ ...grant, days: +e.target.value })} /></Field><Field label="Motif (journalisé)"><Input value={grant.reason} onChange={(e) => setGrant({ ...grant, reason: e.target.value })} /></Field><div className="row end"><Btn busy={busy} disabled={!grant.reason} onClick={() => run(async () => { await rpc('admin_grant_subscription', { p_workspace: grant.ws, p_plan: grant.plan, p_days: grant.days, p_reason: grant.reason }); setGrant(null); d.reload(); }, 'Abonnement attribué.')}>Attribuer</Btn></div></Modal>}
  </>;
}

function Sites() {
  const [f, setF] = useState(''); const d = useLoad(() => { let r = sb.from('sites').select('id, name, subdomain, status, published_at, created_at, workspace:workspaces(name), theme:themes(name)').order('created_at', { ascending: false }).limit(200); if (f) r = r.eq('status', f); return q(r); }, [f]); const [busy, run] = useAction();
  return <>
    <div className="page-head"><h1>Sites</h1><Select value={f} onChange={(e) => setF(e.target.value)} options={[{ value: '', label: 'Tous' }, { value: 'published', label: 'En ligne' }, { value: 'draft', label: 'Brouillons' }, { value: 'unpublished', label: 'Hors ligne' }, { value: 'suspended', label: 'Suspendus' }]} /></div>
    <ErrorBox error={d.error} retry={d.reload} />
    <Card>{d.loading ? <Loading /> : d.data && d.data.length ? <table className="table"><thead><tr><th>Site</th><th>Client</th><th>Thème</th><th>Statut</th><th>Publié</th><th /></tr></thead><tbody>{d.data.map((s) => <tr key={s.id}><td><strong>{s.name}</strong><br /><a className="muted" href={'https://' + s.subdomain + '.' + CONFIG.rootDomain} target="_blank" rel="noopener">{s.subdomain}.{CONFIG.rootDomain}</a></td><td>{s.workspace && s.workspace.name}</td><td>{s.theme ? s.theme.name : '—'}</td><td><Badge tone={STATUS[s.status][1]}>{STATUS[s.status][0]}</Badge></td><td>{fmtDate(s.published_at)}</td>
      <td>{s.status === 'suspended' ? <button className="link" onClick={() => run(async () => { await rpc('admin_set_site_suspended', { p_site: s.id, p_suspended: false, p_reason: 'rétabli' }); d.reload(); }, 'Site rétabli.')}>Rétablir</button> : <button className="link danger" onClick={() => { const r = prompt('Motif de la suspension :'); if (r) run(async () => { await rpc('admin_set_site_suspended', { p_site: s.id, p_suspended: true, p_reason: r }); d.reload(); }, 'Site suspendu.'); }}>Suspendre</button>}</td></tr>)}</tbody></table> : <Empty title="Aucun site" />}</Card>
  </>;
}

function Subs() {
  const d = useLoad(() => q(sb.from('subscriptions').select('*, workspace:workspaces(name)').order('current_period_end')), []);
  return <><div className="page-head"><h1>Abonnements</h1></div><ErrorBox error={d.error} retry={d.reload} />
    <Card>{d.loading ? <Loading /> : <table className="table"><thead><tr><th>Client</th><th>Formule</th><th>Période</th><th>Statut</th><th>Échéance</th></tr></thead><tbody>{(d.data || []).map((s) => <tr key={s.id}><td>{s.workspace && s.workspace.name}</td><td>{s.plan_id}</td><td>{s.period === 'year' ? 'Annuelle' : 'Mensuelle'}</td><td><Badge tone={SUB[s.status][1]}>{SUB[s.status][0]}</Badge></td><td>{fmtDate(s.current_period_end)}</td></tr>)}</tbody></table>}</Card></>;
}

function Payments() {
  const [f, setF] = useState(''); const d = useLoad(() => { let r = sb.from('payments').select('*, workspace:workspaces(name), invoice:invoices(number)').order('created_at', { ascending: false }).limit(300); if (f) r = r.eq('status', f); return q(r); }, [f]);
  const total = useMemo(() => (d.data || []).filter((p) => p.status === 'completed').reduce((a, p) => a + p.amount_xof, 0), [d.data]);
  return <><div className="page-head"><h1>Paiements et revenus</h1><Select value={f} onChange={(e) => setF(e.target.value)} options={[{ value: '', label: 'Tous' }, { value: 'completed', label: 'Payés' }, { value: 'pending', label: 'En attente' }, { value: 'failed', label: 'Refusés' }, { value: 'canceled', label: 'Annulés' }]} /></div>
    <ErrorBox error={d.error} retry={d.reload} /><p className="muted">Total payé (liste affichée) : <strong>{fmtXof(total)}</strong>. Seules les confirmations signées par PayTech comptent comme payées.</p>
    <Card>{d.loading ? <Loading /> : <table className="table"><thead><tr><th>Date</th><th>Client</th><th>Objet</th><th>Montant</th><th>Statut</th><th>Référence</th><th>Facture</th></tr></thead><tbody>{(d.data || []).map((p) => <tr key={p.id}><td>{fmtDateTime(p.created_at)}</td><td>{p.workspace && p.workspace.name}</td><td>{p.purpose === 'subscription' ? p.plan_id + ' / ' + (p.period === 'year' ? 'an' : 'mois') : 'thème'}</td><td>{fmtXof(p.amount_xof)}</td><td>{p.status}</td><td><code>{p.ref_command}</code></td><td>{p.invoice && p.invoice[0] ? p.invoice[0].number : (p.invoice && p.invoice.number) || '—'}</td></tr>)}</tbody></table>}</Card></>;
}

/* ---------- Laboratoire de thèmes ---------- */
function Themes() {
  const d = useLoad(async () => ({ themes: await q(sb.from('themes').select('*, category:theme_categories(id, name), versions:theme_versions(id, version, status, created_at, published_at, changelog, definition)').order('sort')), cats: await q(sb.from('theme_categories').select('*').order('sort')), usage: await q(sb.from('sites').select('theme_id')) }), []);
  const [edit, setEdit] = useState(null); const [ver, setVer] = useState(null); const [busy, run] = useAction();
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const used = (id) => d.data.usage.filter((x) => x.theme_id === id).length;
  const saveTheme = () => run(async () => { const row = { slug: edit.slug, name: edit.name, description: edit.description, category_id: edit.category_id || null, status: edit.status, price_xof: +edit.price_xof || 0, min_plan_rank: +edit.min_plan_rank || 0, sort: +edit.sort || 0, tags: String(edit.tags || '').split(',').map((x) => x.trim()).filter(Boolean) }; if (edit.id) await q(sb.from('themes').update(row).eq('id', edit.id)); else await q(sb.from('themes').insert(row)); setEdit(null); d.reload(); }, 'Thème enregistré.');
  return <>
    <div className="page-head"><h1>Thèmes</h1><Btn onClick={() => setEdit({ slug: '', name: '', description: '', status: 'draft', price_xof: 0, min_plan_rank: 1, sort: 0, tags: '' })}>Nouveau thème</Btn></div>
    <p className="muted">Une version publiée est figée : les sites qui l’utilisent ne changent jamais à leur insu. Pour faire évoluer un thème, créez une nouvelle version, testez-la, puis publiez-la.</p>
    {d.data.themes.map((t) => <Card key={t.id} title={<>{t.name} <Badge tone={{ published: 'green', draft: 'grey', testing: 'blue', retired: 'red' }[t.status]}>{{ published: 'Publié', draft: 'Brouillon', testing: 'En test', retired: 'Retiré' }[t.status]}</Badge></>} actions={<><span className="muted">{used(t.id)} site(s)</span><Btn kind="ghost" className="btn btn-ghost sm" onClick={() => setEdit({ ...t, category_id: t.category && t.category.id, tags: (t.tags || []).join(', ') })}>Modifier</Btn><Btn className="btn btn-primary sm" onClick={() => { const last = [...t.versions].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]; setVer({ theme: t, version: nextVersion(t.versions), json: JSON.stringify(last ? last.definition : STARTER, null, 2), changelog: '' }); }}>Nouvelle version</Btn></>}>
      <p className="muted">{t.description} · {t.category ? t.category.name : 'sans catégorie'} · {t.price_xof ? fmtXof(t.price_xof) : 'inclus'} · formule minimale rang {t.min_plan_rank}</p>
      <table className="table"><thead><tr><th>Version</th><th>Statut</th><th>Créée</th><th>Publiée</th><th>Notes</th><th /></tr></thead><tbody>{[...t.versions].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((v) => <tr key={v.id}><td>{v.version}</td><td>{v.status}</td><td>{fmtDate(v.created_at)}</td><td>{fmtDate(v.published_at)}</td><td>{v.changelog}</td><td className="row sm"><button className="link" onClick={() => setVer({ theme: t, preview: v })}>Aperçu</button>{v.status === 'draft' && <><button className="link" onClick={() => setVer({ theme: t, id: v.id, version: v.version, json: JSON.stringify(v.definition, null, 2), changelog: v.changelog })}>Modifier</button><button className="link" onClick={() => confirm('Publier la version ' + v.version + ' ? Elle sera figée et proposée aux nouveaux sites.') && run(async () => { await rpc('admin_publish_theme_version', { p_version: v.id }); d.reload(); }, 'Version publiée.')}>Publier</button><button className="link danger" onClick={() => run(async () => { await q(sb.from('theme_versions').delete().eq('id', v.id)); d.reload(); }, 'Brouillon supprimé.')}>Supprimer</button></>}</td></tr>)}</tbody></table>
    </Card>)}
    {edit && <Modal title={edit.id ? 'Modifier le thème' : 'Nouveau thème'} onClose={() => setEdit(null)}>
      <div className="form-grid"><Field label="Nom"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field><Field label="Identifiant"><Input value={edit.slug} onChange={(e) => setEdit({ ...edit, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} /></Field>
        <Field label="Catégorie"><Select value={edit.category_id || ''} onChange={(e) => setEdit({ ...edit, category_id: e.target.value })} options={[{ value: '', label: '—' }, ...d.data.cats.map((c) => ({ value: c.id, label: c.name }))]} /></Field>
        <Field label="Statut"><Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })} options={[{ value: 'draft', label: 'Brouillon' }, { value: 'testing', label: 'En test (administration uniquement)' }, { value: 'published', label: 'Publié (catalogue)' }, { value: 'retired', label: 'Retiré (plus proposé)' }]} /></Field>
        <Field label="Prix (FCFA, 0 = inclus)"><Input type="number" min="0" value={edit.price_xof} onChange={(e) => setEdit({ ...edit, price_xof: e.target.value })} /></Field>
        <Field label="Formule minimale" hint="1 = Essentiel, 2 = Pro, 3 = Business"><Input type="number" min="0" max="9" value={edit.min_plan_rank} onChange={(e) => setEdit({ ...edit, min_plan_rank: e.target.value })} /></Field>
        <Field label="Ordre d’affichage"><Input type="number" value={edit.sort} onChange={(e) => setEdit({ ...edit, sort: e.target.value })} /></Field><Field label="Étiquettes (virgules)"><Input value={edit.tags} onChange={(e) => setEdit({ ...edit, tags: e.target.value })} /></Field></div>
      <Field label="Description"><Area rows={3} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
      {edit.status === 'published' && !(edit.versions || []).some((v) => v.status === 'published') && <div className="alert alert-warn">Publiez d’abord une version pour que le thème soit utilisable.</div>}
      <div className="row end"><Btn busy={busy} disabled={!edit.name || edit.slug.length < 2} onClick={saveTheme}>Enregistrer</Btn></div></Modal>}
    {ver && <VersionModal ver={ver} onClose={() => setVer(null)} onSaved={() => { setVer(null); d.reload(); }} />}
  </>;
}
const nextVersion = (vs) => { const v = (vs || []).map((x) => x.version.split('.').map(Number)).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0]; return v ? `${v[0]}.${v[1] + 1}.0` : '1.0.0'; };
const STARTER = { tokens: { colors: { primary: '#2F6BFF', secondary: '#142C6E', background: '#FFFFFF', surface: '#F3F6FC', text: '#0E1628', muted: '#5B6780', onPrimary: '#FFFFFF' }, fonts: { heading: 'Poppins', body: 'Inter' }, radius: 12, layout: 'classic' }, options: ['colors.primary', 'colors.secondary', 'fonts.heading', 'fonts.body', 'radius'], sections: Object.keys(Render.SECTION_TYPES), defaults: { settings: { identity: { name: 'Mon site' } }, navigation: [{ label: 'Accueil', url: '/' }], pages: [{ path: '/', title: 'Accueil', sections: [{ type: 'hero', content: { title: 'Titre principal', subtitle: 'Sous-titre' } }] }] } };

function validateDef(d) {
  const errs = [];
  if (!d || typeof d !== 'object') return ['La définition doit être un objet JSON.'];
  if (!d.tokens || !d.tokens.colors) errs.push('« tokens.colors » est obligatoire.');
  if (!d.defaults || !Array.isArray(d.defaults.pages) || !d.defaults.pages.length) errs.push('« defaults.pages » doit contenir au moins une page.');
  if (d.defaults && Array.isArray(d.defaults.pages) && !d.defaults.pages.some((p) => p.path === '/')) errs.push('Une page d’accueil (path « / ») est obligatoire.');
  for (const p of (d.defaults && d.defaults.pages) || []) for (const s of p.sections || []) if (!Render.SECTION_TYPES[s.type]) errs.push(`Type de section inconnu : ${s.type}`);
  for (const c of Object.values((d.tokens && d.tokens.colors) || {})) if (!/^#[0-9a-f]{3,8}$/i.test(c)) errs.push('Couleur invalide : ' + c);
  return errs;
}
function VersionModal({ ver, onClose, onSaved }) {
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

function Plans({ owner }) {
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

function Domains() {
  const d = useLoad(() => q(sb.from('domains').select('*, site:sites(name)').eq('kind', 'custom').order('updated_at', { ascending: false })), []);
  return <><div className="page-head"><h1>Domaines personnalisés</h1></div><ErrorBox error={d.error} retry={d.reload} />
    <Card>{d.loading ? <Loading /> : d.data && d.data.length ? <table className="table"><thead><tr><th>Domaine</th><th>Site</th><th>Statut</th><th>HTTPS</th><th>Dernière vérification</th><th>Erreur</th></tr></thead><tbody>{d.data.map((x) => <tr key={x.id}><td>{x.hostname}</td><td>{x.site && x.site.name}</td><td>{x.status}</td><td>{x.ssl_status}</td><td>{fmtDateTime(x.last_checked_at)}</td><td className="muted">{x.last_error}</td></tr>)}</tbody></table> : <Empty title="Aucun domaine personnalisé" />}</Card></>;
}

function Storage() {
  const d = useLoad(async () => { const rows = await q(sb.from('media_assets').select('workspace_id, size_bytes, workspace:workspaces(name)')); const m = {}; for (const r of rows) { const k = r.workspace_id; m[k] = m[k] || { name: r.workspace && r.workspace.name, n: 0, bytes: 0 }; m[k].n++; m[k].bytes += r.size_bytes; } return Object.values(m).sort((a, b) => b.bytes - a.bytes); }, []);
  return <><div className="page-head"><h1>Stockage</h1></div><ErrorBox error={d.error} retry={d.reload} /><Card>{d.loading ? <Loading /> : d.data && d.data.length ? <table className="table"><thead><tr><th>Client</th><th>Fichiers</th><th>Volume</th></tr></thead><tbody>{d.data.map((x, i) => <tr key={i}><td>{x.name}</td><td>{x.n}</td><td>{fmtBytes(x.bytes)}</td></tr>)}</tbody></table> : <Empty title="Aucun fichier" />}</Card></>;
}

function Logs() {
  const [f, setF] = useState(''); const d = useLoad(() => { let r = sb.from('audit_log').select('*').order('at', { ascending: false }).limit(300); if (f) r = r.ilike('action', f + '%'); return q(r); }, [f]);
  return <><div className="page-head"><h1>Journaux</h1><Select value={f} onChange={(e) => setF(e.target.value)} options={[{ value: '', label: 'Tout' }, { value: 'admin', label: 'Actions d’administration' }, { value: 'payment', label: 'Paiements' }, { value: 'site', label: 'Sites' }, { value: 'owner_sso', label: 'Accès privé' }, { value: 'account', label: 'Comptes' }]} /></div><ErrorBox error={d.error} retry={d.reload} />
    <Card>{d.loading ? <Loading /> : <table className="table"><thead><tr><th>Date</th><th>Action</th><th>Cible</th><th>Auteur</th><th>Détail</th></tr></thead><tbody>{(d.data || []).map((l) => <tr key={l.id}><td>{fmtDateTime(l.at)}</td><td><code>{l.action}</code></td><td>{l.target_type} {l.target_id ? <small className="muted">{String(l.target_id).slice(0, 8)}</small> : ''}</td><td><small className="muted">{l.actor_id ? l.actor_id.slice(0, 8) : 'système'}</small></td><td><small>{JSON.stringify(l.detail)}</small></td></tr>)}</tbody></table>}</Card></>;
}

function Security({ owner }) {
  const d = useLoad(() => q(sb.from('platform_admins').select('user_id, role, created_at')), []); const [email, setEmail] = useState(''); const [role, setRole] = useState('support'); const [busy, run] = useAction();
  return <><div className="page-head"><h1>Sécurité et rôles</h1></div><ErrorBox error={d.error} retry={d.reload} />
    <Card title="Administrateurs de la plateforme"><table className="table"><thead><tr><th>Compte</th><th>Rôle</th><th>Depuis</th></tr></thead><tbody>{(d.data || []).map((a) => <tr key={a.user_id}><td><code>{a.user_id.slice(0, 8)}…</code></td><td>{a.role}</td><td>{fmtDate(a.created_at)}</td></tr>)}</tbody></table>
      {owner ? <div className="form-row"><Field label="E-mail du compte"><Input value={email} onChange={(e) => setEmail(e.target.value)} /></Field><Field label="Rôle"><Select value={role} onChange={(e) => setRole(e.target.value)} options={[{ value: 'support', label: 'Support (lecture)' }, { value: 'admin', label: 'Administrateur' }, { value: 'owner', label: 'Propriétaire' }, { value: '', label: 'Retirer l’accès' }]} /></Field><Btn busy={busy} disabled={!email} onClick={() => run(async () => { await rpc('admin_set_platform_role', { p_email: email, p_role: role || null }); setEmail(''); d.reload(); }, 'Rôle mis à jour.')}>Appliquer</Btn></div> : <p className="muted">Seul le propriétaire gère les rôles.</p>}</Card>
    <Card title="Règles appliquées côté serveur"><ul className="checks"><li>Isolation des clients par politiques RLS sur chaque table</li><li>Paiements confirmés uniquement par notification PayTech signée, sans double effet</li><li>Montants lus dans la base, jamais envoyés par le navigateur</li><li>Accès privé TerangaResto ⇄ 221 Digital : jeton signé, 60 secondes, usage unique, propriétaire uniquement</li><li>Sites clients servis sans aucun script exécutable</li></ul></Card></>;
}

function Settings({ owner }) {
  const d = useLoad(async () => ({ s: await q(sb.from('platform_settings').select('*')), f: await q(sb.from('feature_flags').select('*').order('key')) }), []); const [busy, run] = useAction(); const [trial, setTrial] = useState(null);
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const t = trial || (d.data.s.find((x) => x.key === 'trial') || { value: { plan: 'essentiel', days: 14 } }).value;
  return <><div className="page-head"><h1>Paramètres</h1></div>
    <Card title="Essai gratuit à l’inscription"><div className="form-row"><Field label="Formule d’essai"><Input value={t.plan} onChange={(e) => setTrial({ ...t, plan: e.target.value })} disabled={!owner} /></Field><Field label="Durée (jours)"><Input type="number" min="0" max="60" value={t.days} onChange={(e) => setTrial({ ...t, days: +e.target.value })} disabled={!owner} /></Field>{owner && <Btn busy={busy} onClick={() => run(async () => { await q(sb.from('platform_settings').upsert({ key: 'trial', value: t })); d.reload(); }, 'Enregistré.')}>Enregistrer</Btn>}</div></Card>
    <Card title="Fonctionnalités">{d.data.f.map((f) => <label key={f.key} className="check"><input type="checkbox" checked={f.enabled} onChange={(e) => run(async () => { await q(sb.from('feature_flags').update({ enabled: e.target.checked }).eq('key', f.key)); d.reload(); }, 'Mis à jour.')} /> {f.description} <code>{f.key}</code></label>)}</Card></>;
}
