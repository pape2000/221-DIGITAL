import { useState } from 'react';
import { useApp } from '../lib/app';
import { sb, rpc, q, fmtDate, fmtDateTime, fmtBytes, CONFIG } from '../lib/sb';
import { Card, Empty, Badge, Loading, ErrorBox, useLoad, Btn, useAction } from '../ui/kit';
import { LineChart, Delta, fmtN } from '../ui/charts';
import { Eye, MousePointerClick, Users, AppWindow, BadgeCheck, HardDrive, FileText, ExternalLink, PenLine, Bell } from 'lucide-react';

export const STATUS = { draft: ['Brouillon', 'grey'], published: ['En ligne', 'green'], unpublished: ['Hors ligne', 'amber'], suspended: ['Suspendu', 'red'] };
export const SUB = { trialing: ['Essai', 'blue'], active: ['Actif', 'green'], past_due: ['Paiement en retard', 'amber'], canceled: ['Résilié', 'grey'], expired: ['Expiré', 'red'] };

/* Périodes du tableau de bord (comme TerangaResto) : la comparaison se fait avec la période précédente de même durée */
const DAY = 86400000;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
function period(mode, custom) {
  const today = startOfDay(new Date()); let from, to, grain = 'day';
  if (mode === 'today') { from = today; to = new Date(+today + DAY); grain = 'hour'; }
  else if (mode === 'yesterday') { from = new Date(+today - DAY); to = today; grain = 'hour'; }
  else if (mode === '7d') { to = new Date(+today + DAY); from = new Date(+to - 7 * DAY); }
  else if (mode === '30d') { to = new Date(+today + DAY); from = new Date(+to - 30 * DAY); }
  else { from = new Date(custom.from || +today - 29 * DAY); to = new Date(+new Date(custom.to || today) + DAY); if (to - from > 62 * DAY) grain = 'month'; }
  return { from: from.toISOString(), to: to.toISOString(), prevFrom: new Date(+from - (to - from)).toISOString(), prevTo: from.toISOString(), grain };
}
const PERIODS = [['today', 'Aujourd’hui'], ['yesterday', 'Hier'], ['7d', '7 derniers jours'], ['30d', '30 derniers jours'], ['custom', 'Période personnalisée']];

/* Carte indicateur du gestionnaire : pastille d'icône colorée, valeur, libellé */
export const StatTile = ({ icon: Icon, tone = 'blue', value, label, extra, text }) => (
  <div className={'stat-tile tone-' + tone}><span className="st-ic"><Icon size={19} strokeWidth={1.8} /></span><strong className={text ? 'st-text' : ''}>{value}</strong><span className="st-label">{label}</span>{extra && <span className="st-extra">{extra}</span>}</div>
);

export function Dashboard() {
  const app = useApp(); const ws = app.workspace.id;
  const [mode, setMode] = useState('7d'); const [custom, setCustom] = useState({ from: '', to: '' });
  const p = period(mode, custom);
  const ov = useLoad(() => rpc('workspace_overview', { p_workspace: ws }), [ws]);
  const st = useLoad(() => rpc('workspace_stats', { p_workspace: ws, p_from: p.from, p_to: p.to, p_prev_from: p.prevFrom, p_prev_to: p.prevTo, p_grain: p.grain }), [ws, p.from, p.to]);
  const sites = useLoad(() => q(sb.from('sites').select('id, name, subdomain, status, published_at, updated_at, draft_rev, published_rev, theme:themes(name)').eq('workspace_id', ws).order('created_at')), [ws]);
  const o = ov.data; const plan = o && o.plan && o.plan.id ? o.plan : null; const sub = o && o.subscription;
  const s = st.data; const c = s && s.current; const pr = s && s.previous;
  return (
    <>
      <div className="chip-row" role="tablist" aria-label="Période">
        {PERIODS.map(([k, l]) => <button key={k} role="tab" aria-selected={mode === k} className={'pchip' + (mode === k ? ' on' : '')} onClick={() => setMode(k)}>{l}</button>)}
        {mode === 'custom' && <span className="row sm"><input className="input" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} aria-label="Du" /><input className="input" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} aria-label="Au" /></span>}
      </div>
      <ErrorBox error={ov.error || st.error || sites.error} retry={() => { ov.reload(); st.reload(); sites.reload(); }} />
      {st.loading && !s ? <Loading /> : c && (c.pageviews > 0
        ? <section className="card chart-card"><header className="card-head"><h2>Pages vues sur la période</h2><span className="muted sm-text">Mesure sans cookie, calculée par le serveur</span></header><LineChart data={s.series} series={[{ key: 'views', label: 'Pages vues' }]} /></section>
        : <div className="empty-dashed"><FileText size={26} strokeWidth={1.6} /><p>Aucune donnée pour cette période.</p></div>)}
      {c && <div className="tile-grid">
        <StatTile icon={Eye} tone="blue" value={fmtN(c.pageviews)} label="Pages vues" extra={pr && <Delta cur={c.pageviews} prev={pr.pageviews} />} />
        <StatTile icon={MousePointerClick} tone="teal" value={fmtN(c.visits)} label="Visites" extra={pr && <Delta cur={c.visits} prev={pr.visits} />} />
        <StatTile icon={Users} tone="violet" value={fmtN(c.visitors)} label={'Visiteurs uniques' + (s.visitors_unique_reliable ? '' : ' (estimation)')} extra={pr && <Delta cur={c.visitors} prev={pr.visitors} />} />
        <StatTile icon={AppWindow} tone="green" value={o ? fmtN(o.published) + ' / ' + fmtN(o.sites) : '—'} label="Sites en ligne" />
      </div>}
      {o && <div className="tile-grid three">
        <StatTile icon={BadgeCheck} tone="amber" value={plan ? plan.name : 'Aucune'} text label="Formule" extra={sub && <><Badge tone={SUB[sub.status][1]}>{SUB[sub.status][0]}</Badge> jusqu’au {fmtDate(sub.current_period_end)}</>} />
        <StatTile icon={AppWindow} tone="blue" value={fmtN(o.sites) + (plan ? ' / ' + plan.max_sites : '')} label="Sites créés" extra={plan ? (plan.max_sites - o.sites > 0 ? (plan.max_sites - o.sites) + ' disponible(s)' : 'Limite atteinte') : null} />
        <StatTile icon={HardDrive} tone="slate" value={fmtBytes(o.storage_bytes)} label="Stockage utilisé" extra={plan ? 'sur ' + plan.storage_mb + ' Mo' : null} />
      </div>}
      <div className="grid-2">
        <SitesCard sites={sites} />
        <Card title="Pages les plus vues">{s && s.top_pages.length ? <table className="table"><thead><tr><th>Page</th><th>Site</th><th className="num">Vues</th></tr></thead><tbody>{s.top_pages.map((x, i) => <tr key={i}><td><code>{x.path}</code></td><td>{x.site}</td><td className="num">{fmtN(x.views)}</td></tr>)}</tbody></table> : <p className="muted">Aucune page vue sur cette période.</p>}</Card>
      </div>
    </>
  );
}

const siteUrl = (s) => '/s/' + s.subdomain + '/';
function SitesCard({ sites, full }) {
  return <Card title={full ? null : 'Mes sites'} actions={full ? null : <a className="link" href="#/sites">Tout voir</a>}>
    {sites.loading ? <Loading /> : sites.data && sites.data.length ? (
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Site</th><th>Statut</th><th>Thème</th>{full && <th>Dernière publication</th>}<th className="num">Actions</th></tr></thead>
        <tbody>{sites.data.map((s) => <tr key={s.id}>
          <td><span className="t-primary">{s.name}</span><span className="t-sub">{s.subdomain}.{CONFIG.rootDomain}</span></td>
          <td><Badge tone={STATUS[s.status][1]}>{STATUS[s.status][0]}</Badge>{s.status === 'published' && s.draft_rev !== s.published_rev && <span className="t-sub warn-text">Modifications non publiées</span>}</td>
          <td>{s.theme ? s.theme.name : '—'}</td>
          {full && <td>{s.published_at ? fmtDateTime(s.published_at) : '—'}</td>}
          <td className="num"><span className="row sm end-row">{s.status === 'published' && <a className="btn btn-light sm" href={siteUrl(s)} target="_blank" rel="noopener"><ExternalLink size={14} />Voir</a>}<a className="btn btn-primary sm" href={'#/sites/' + s.id}><PenLine size={14} />Modifier</a></span></td>
        </tr>)}</tbody>
      </table></div>
    ) : <Empty title="Aucun site pour l’instant" text="Choisissez un thème et créez votre premier site en quelques minutes." action={<a className="btn btn-primary" href="#/sites/nouveau">Créer mon premier site</a>} />}
  </Card>;
}

export function SitesPage() {
  const app = useApp(); const ws = app.workspace.id;
  const sites = useLoad(() => q(sb.from('sites').select('id, name, subdomain, status, published_at, updated_at, draft_rev, published_rev, theme:themes(name)').eq('workspace_id', ws).order('created_at')), [ws]);
  return <><ErrorBox error={sites.error} retry={sites.reload} /><SitesCard sites={sites} full /></>;
}

export function NotificationsPage() {
  const app = useApp(); const ws = app.workspace.id; const [busy, run] = useAction();
  const d = useLoad(() => q(sb.from('notifications').select('*').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(100)), [ws]);
  const read = (ids) => run(async () => { await q(sb.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids)); d.reload(); });
  const unread = (d.data || []).filter((n) => !n.read_at);
  return <>
    <ErrorBox error={d.error} retry={d.reload} />
    {unread.length > 0 && <div className="page-head"><Btn kind="light" busy={busy} onClick={() => read(unread.map((n) => n.id))}>Tout marquer comme lu</Btn></div>}
    <Card>{d.loading ? <Loading /> : d.data && d.data.length ? <ul className="notif-list">{d.data.map((n) => <li key={n.id} className={n.read_at ? '' : 'unread'}>
      <span className="nl-ic"><Bell size={16} /></span>
      <div className="grow"><strong>{n.title}</strong>{n.body && <p>{n.body}</p>}<small className="muted">{fmtDateTime(n.created_at)}</small></div>
      {!n.read_at && <button className="link" disabled={busy} onClick={() => read([n.id])}>Marquer comme lu</button>}
    </li>)}</ul> : <Empty title="Aucune notification" text="Les rappels d’échéance, paiements et informations importantes apparaîtront ici." />}</Card>
  </>;
}
