import { useApp } from '../lib/app';
import { sb, rpc, q, fmtDate, fmtBytes, CONFIG } from '../lib/sb';
import { Card, Empty, Badge, Loading, ErrorBox, useLoad, Btn } from '../ui/kit';

export const STATUS = { draft: ['Brouillon', 'grey'], published: ['En ligne', 'green'], unpublished: ['Hors ligne', 'amber'], suspended: ['Suspendu', 'red'] };
export const SUB = { trialing: ['Essai', 'blue'], active: ['Actif', 'green'], past_due: ['Paiement en retard', 'amber'], canceled: ['Résilié', 'grey'], expired: ['Expiré', 'red'] };

export function Dashboard() {
  const app = useApp(); const ws = app.workspace.id;
  const ov = useLoad(() => rpc('workspace_overview', { p_workspace: ws }), [ws]);
  const sites = useLoad(() => q(sb.from('sites').select('id, name, subdomain, status, published_at, updated_at, draft_rev, published_rev, theme:themes(name)').eq('workspace_id', ws).order('created_at')), [ws]);
  const notifs = useLoad(() => q(sb.from('notifications').select('*').eq('workspace_id', ws).is('read_at', null).order('created_at', { ascending: false }).limit(5)), [ws]);
  const o = ov.data; const plan = o && o.plan && o.plan.id ? o.plan : null; const sub = o && o.subscription;
  return (
    <>
      <div className="page-head"><h1>Bonjour{app.user.user_metadata && app.user.user_metadata.full_name ? ', ' + app.user.user_metadata.full_name.split(' ')[0] : ''}</h1><a className="btn btn-primary" href="#/sites/nouveau">Créer un site</a></div>
      <ErrorBox error={ov.error || sites.error} retry={() => { ov.reload(); sites.reload(); }} />
      {notifs.data && notifs.data.length > 0 && <div className="notifs">{notifs.data.map((n) => <div key={n.id} className="alert alert-info"><strong>{n.title}</strong> {n.body}<button className="link" onClick={async () => { await sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id); notifs.reload(); }}>Masquer</button></div>)}</div>}
      {o && <div className="stats-row">
        <div className="stat-card"><span>Formule</span><strong>{plan ? plan.name : 'Aucune'}</strong>{sub && <Badge tone={SUB[sub.status][1]}>{SUB[sub.status][0]}</Badge>}{sub && <small>jusqu’au {fmtDate(sub.current_period_end)}</small>}</div>
        <div className="stat-card"><span>Sites</span><strong>{o.sites}{plan ? ' / ' + plan.max_sites : ''}</strong><small>{o.published} en ligne</small></div>
        <div className="stat-card"><span>Stockage</span><strong>{fmtBytes(o.storage_bytes)}</strong><small>{plan ? 'sur ' + plan.storage_mb + ' Mo' : ''}</small></div>
      </div>}
      {o && !plan && <div className="alert alert-warn">Aucun abonnement actif : vos sites ne sont pas visibles en ligne. <a href="#/facturation">Choisir une formule</a></div>}
      <Card title="Mes sites">
        {sites.loading ? <Loading /> : sites.data && sites.data.length ? (
          <div className="site-list">{sites.data.map((s) => (
            <article key={s.id} className="site-item">
              <div><h3>{s.name}</h3><a className="muted" href={'https://' + s.subdomain + '.' + CONFIG.rootDomain} target="_blank" rel="noopener">{s.subdomain}.{CONFIG.rootDomain}</a><div className="row sm"><Badge tone={STATUS[s.status][1]}>{STATUS[s.status][0]}</Badge>{s.status === 'published' && s.draft_rev !== s.published_rev && <Badge tone="amber">Modifications non publiées</Badge>}<span className="muted">Thème {s.theme ? s.theme.name : '—'}</span></div></div>
              <div className="row"><a className="btn btn-primary sm" href={'#/sites/' + s.id}>Modifier</a></div>
            </article>))}</div>
        ) : <Empty title="Aucun site pour l’instant" text="Choisissez un thème et créez votre premier site en quelques minutes." action={<a className="btn btn-primary" href="#/sites/nouveau">Créer mon premier site</a>} />}
      </Card>
    </>
  );
}
