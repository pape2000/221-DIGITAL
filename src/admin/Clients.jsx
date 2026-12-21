import { useState, useMemo } from 'react';
import { sb, q, rpc, fmtXof, fmtDate, fmtDateTime, fmtBytes, CONFIG } from '../lib/sb';
import { go } from '../lib/router';
import { Card, Btn, Field, Input, Select, Badge, Loading, ErrorBox, Modal, useLoad, useAction, Empty } from '../ui/kit';
import { Donut, LineChart, fmtN } from '../ui/charts';
import { DataTable, exportCsv, Kpi, PeriodPicker, computePeriod, confirmTyped } from '../ui/data';
import { STATUS, SUB } from '../pages/Dashboard';

const PS = { pending: ['En attente', 'amber'], completed: ['Payé', 'green'], failed: ['Refusé', 'red'], canceled: ['Annulé', 'grey'], refunded: ['Remboursé', 'grey'] };
const usePlans = () => useLoad(() => q(sb.from('plans').select('id, name, rank').order('sort')), []);

/* ---------------- Sites et clients ---------------- */
export function SitesAdmin({ route }) {
  const qs = route.query;
  const [f, setF] = useState({ search: '', status: qs.get('status') || '', plan: qs.get('plan') || '', paid: qs.get('paid') || '', sort: 'created_desc' });
  const [page, setPage] = useState(0); const size = 25;
  const plans = usePlans();
  const d = useLoad(() => rpc('admin_sites', { p_search: f.search, p_status: f.status, p_plan: f.plan, p_paid: f.paid, p_sort: f.sort, p_limit: size, p_offset: page * size }), [f, page]);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setPage(0); };
  const k = d.data && d.data.kpi;
  const planName = (id) => ((plans.data || []).find((p) => p.id === id) || {}).name || id || '—';
  const cols = [
    { key: 'name', label: 'Site', render: (r) => <><strong>{r.name}</strong><br /><small className="muted">{r.client}</small></>, text: (r) => r.name, sortable: false },
    { key: 'ref', label: 'Référence', render: (r) => <code>{r.ref}</code>, sortable: false },
    { key: 'owner_name', label: 'Propriétaire', render: (r) => <>{r.owner_name || '—'}<br /><small className="muted">{r.owner_email}</small></>, csv: (r) => r.owner_name, sortable: false },
    { key: 'owner_email', label: 'E-mail', render: (r) => r.owner_email, sortable: false },
    { key: 'plan', label: 'Formule', render: (r) => <>{planName(r.plan)}{r.sub_status && <><br /><Badge tone={SUB[r.sub_status][1]}>{SUB[r.sub_status][0]}</Badge></>}</>, csv: (r) => r.plan, sortable: false },
    { key: 'status', label: 'Statut', render: (r) => <>{<Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>}{r.expired && <> <Badge tone="red">expiré</Badge></>}</>, csv: (r) => r.status + (r.expired ? ' (expiré)' : ''), sortable: false },
    { key: 'signup_at', label: 'Inscription', render: (r) => fmtDate(r.signup_at), sortable: false },
    { key: 'created_at', label: 'Création', render: (r) => fmtDate(r.created_at), sortable: false },
    { key: 'last_renewal', label: 'Dernier renouvellement', render: (r) => fmtDate(r.last_renewal), sortable: false },
    { key: 'next_due', label: 'Prochaine échéance', render: (r) => fmtDate(r.next_due), sortable: false },
    { key: 'last_activity', label: 'Dernière activité', render: (r) => fmtDateTime(r.last_activity), sortable: false },
    { key: 'custom_domain', label: 'Domaine', render: (r) => r.custom_domain || <small className="muted">{r.ref}.{CONFIG.rootDomain}</small>, sortable: false },
    { key: 'published_at', label: 'Dernière publication', render: (r) => fmtDate(r.published_at), sortable: false },
  ];
  return <>
    <div className="page-head"><h1>Sites et clients</h1>{d.data && <Btn kind="ghost" className="btn btn-ghost sm" onClick={() => exportCsv('sites-221digital', cols, d.data.rows)}>Exporter la page (CSV)</Btn>}</div>
    {k && <div className="stats-row compact">
      <Kpi label="Total" value={fmtN(k.total)} /><Kpi label="Actifs" value={fmtN(k.active)} /><Kpi label="Gratuits" value={fmtN(k.free)} /><Kpi label="Payants" value={fmtN(k.paid)} />
      {(plans.data || []).map((p) => <Kpi key={p.id} label={'Formule ' + p.name} value={fmtN((k.by_plan || {})[p.id] || 0)} />)}
      <Kpi label="Expirés" value={fmtN(k.expired)} tone={k.expired ? 'amber' : ''} /><Kpi label="Suspendus" value={fmtN(k.suspended)} tone={k.suspended ? 'red' : ''} /><Kpi label="Publiés" value={fmtN(k.published)} />
    </div>}
    <div className="filters">
      <Input placeholder="Nom, référence, e-mail, domaine…" value={f.search} onChange={set('search')} />
      <Select value={f.status} onChange={set('status')} options={[{ value: '', label: 'Tous les statuts' }, { value: 'active', label: 'Actifs' }, { value: 'published', label: 'Publiés' }, { value: 'draft', label: 'Brouillons' }, { value: 'unpublished', label: 'Hors ligne' }, { value: 'suspended', label: 'Suspendus' }, { value: 'expired', label: 'Abonnement expiré' }]} />
      <Select value={f.plan} onChange={set('plan')} options={[{ value: '', label: 'Toutes les formules' }, ...(plans.data || []).map((p) => ({ value: p.id, label: p.name }))]} />
      <Select value={f.paid} onChange={set('paid')} options={[{ value: '', label: 'Gratuits et payants' }, { value: 'paid', label: 'Payants' }, { value: 'free', label: 'Gratuits' }]} />
      <Select value={f.sort} onChange={set('sort')} options={[{ value: 'created_desc', label: 'Plus récents' }, { value: 'name', label: 'Nom' }, { value: 'due', label: 'Échéance la plus proche' }, { value: 'activity', label: 'Activité récente' }, { value: 'published', label: 'Dernière publication' }]} />
    </div>
    <ErrorBox error={d.error} retry={d.reload} />
    <Card>{d.loading && !d.data ? <Loading /> : d.data && <DataTable columns={cols} rows={d.data.rows} serverTotal={d.data.total} pageSize={size} page={page} onPage={setPage} onRow={(r) => go('/admin/clients/' + r.workspace_id)} empty="Aucun site ne correspond aux filtres." />}</Card>
  </>;
}

/* ---------------- Fiche client ---------------- */
export function ClientDetail({ id }) {
  const d = useLoad(() => rpc('admin_client_detail', { p_workspace: id }), [id]);
  const [tab, setTab] = useState('sites'); const [busy, run] = useAction(); const [edit, setEdit] = useState(null); const [grant, setGrant] = useState(null);
  const plans = usePlans();
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  if (!d.data) return <Empty title="Client introuvable" />;
  const x = d.data; const w = x.workspace; const o = x.owner;
  const tabs = [['sites', 'Sites (' + x.sites.length + ')'], ['abonnements', 'Abonnements'], ['paiements', 'Paiements'], ['domaines', 'Domaines'], ['activite', 'Activité'], ['equipe', 'Équipe']];
  return <>
    <div className="page-head"><div><a href="#/admin/sites" className="muted">← Sites et clients</a><h1>{w.name} {w.status === 'suspended' && <Badge tone="red">suspendu</Badge>}</h1></div>
      <div className="row"><Btn kind="ghost" className="btn btn-ghost sm" onClick={() => setEdit({ name: w.name, full_name: o.full_name || '', phone: o.phone || '' })}>Modifier</Btn><Btn kind="ghost" className="btn btn-ghost sm" onClick={() => setGrant({ plan: 'pro', days: 30, reason: '' })}>Offrir un abonnement</Btn>
        {w.status === 'active' ? <Btn kind="danger" className="btn btn-danger sm" busy={busy} onClick={() => { const r = prompt('Motif de la suspension (visible par le client) :'); if (r) run(async () => { await rpc('admin_set_workspace_status', { p_workspace: id, p_status: 'suspended', p_reason: r }); d.reload(); }, 'Client suspendu.'); }}>Suspendre</Btn>
          : <Btn className="btn btn-primary sm" busy={busy} onClick={() => confirm('Réactiver ce client ?') && run(async () => { await rpc('admin_set_workspace_status', { p_workspace: id, p_status: 'active', p_reason: null }); d.reload(); }, 'Client réactivé.')}>Réactiver</Btn>}</div></div>
    {x.problems.length > 0 && <div className="alert alert-warn"><strong>À surveiller :</strong> {x.problems.join(' · ')}</div>}
    <div className="grid-2">
      <Card title="Client"><dl className="dl"><dt>Propriétaire</dt><dd>{o.full_name || '—'}</dd><dt>E-mail</dt><dd>{o.email} {o.confirmed ? <Badge tone="green">confirmé</Badge> : <Badge tone="amber">non confirmé</Badge>}</dd><dt>Téléphone</dt><dd>{o.phone || '—'}</dd><dt>Inscription</dt><dd>{fmtDateTime(o.created_at)}</dd><dt>Dernière connexion</dt><dd>{fmtDateTime(o.last_sign_in_at)}</dd><dt>Référence</dt><dd><code>{w.id}</code></dd></dl></Card>
      <Card title="Indicateurs"><dl className="dl"><dt>Pages vues (30 j)</dt><dd>{fmtN(x.views_30d)}</dd><dt>Stockage</dt><dd>{fmtBytes(x.storage_bytes)}</dd><dt>Total payé</dt><dd>{fmtXof(x.payments.filter((p) => p.status === 'completed').reduce((a, p) => a + p.amount_xof, 0))}</dd><dt>Factures</dt><dd>{x.invoices.length}</dd><dt>Commandes</dt><dd className="muted">non applicable (pas de vente en ligne)</dd></dl></Card>
    </div>
    <nav className="tabs inline">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
    <Card>
      {tab === 'sites' && <DataTable search={false} rows={x.sites} columns={[{ key: 'name', label: 'Site' }, { key: 'subdomain', label: 'Adresse', render: (s) => <a href={'/s/' + s.subdomain + '/'} target="_blank" rel="noopener">{s.subdomain}</a> }, { key: 'status', label: 'Statut', render: (s) => <><Badge tone={STATUS[s.status][1]}>{STATUS[s.status][0]}</Badge>{s.unpublished_changes && <Badge tone="amber">modifs non publiées</Badge>}</> }, { key: 'theme', label: 'Thème', render: (s) => (s.theme || '—') + (s.theme_version ? ' ' + s.theme_version : '') }, { key: 'published_at', label: 'Publication', render: (s) => fmtDate(s.published_at) },
        { key: 'act', label: '', sortable: false, render: (s) => s.status === 'suspended' ? <button className="link" onClick={() => run(async () => { await rpc('admin_set_site_suspended', { p_site: s.id, p_suspended: false, p_reason: 'rétabli' }); d.reload(); }, 'Site rétabli.')}>Rétablir</button> : <button className="link danger" onClick={() => { const r = prompt('Motif de la suspension :'); if (r) run(async () => { await rpc('admin_set_site_suspended', { p_site: s.id, p_suspended: true, p_reason: r }); d.reload(); }, 'Site suspendu.'); }}>Suspendre</button> }]} />}
      {tab === 'abonnements' && <DataTable search={false} rows={x.subscriptions} columns={[{ key: 'plan_id', label: 'Formule' }, { key: 'period', label: 'Période', render: (s) => (s.period === 'year' ? 'Annuelle' : 'Mensuelle') }, { key: 'status', label: 'Statut', render: (s) => <Badge tone={SUB[s.status][1]}>{SUB[s.status][0]}</Badge> }, { key: 'current_period_start', label: 'Début', render: (s) => fmtDate(s.current_period_start) }, { key: 'current_period_end', label: 'Échéance', render: (s) => fmtDate(s.current_period_end) }]} />}
      {tab === 'paiements' && <DataTable search={false} rows={x.payments} columns={[{ key: 'created_at', label: 'Date', render: (p) => fmtDateTime(p.created_at) }, { key: 'purpose', label: 'Objet', render: (p) => (p.purpose === 'subscription' ? 'Abonnement ' + p.plan_id : 'Thème') }, { key: 'amount_xof', label: 'Montant', render: (p) => fmtXof(p.amount_xof) }, { key: 'status', label: 'Statut', render: (p) => <Badge tone={PS[p.status][1]}>{PS[p.status][0]}</Badge> }, { key: 'provider_method', label: 'Moyen' }, { key: 'ref_command', label: 'Référence', render: (p) => <code>{p.ref_command}</code> }]} />}
      {tab === 'domaines' && <DataTable search={false} rows={x.domains} columns={[{ key: 'hostname', label: 'Domaine' }, { key: 'kind', label: 'Type', render: (r) => (r.kind === 'custom' ? 'Personnalisé' : 'Gratuit') }, { key: 'status', label: 'Statut' }, { key: 'registrar', label: 'Registraire' }, { key: 'expires_at', label: 'Expiration', render: (r) => fmtDate(r.expires_at) }, { key: 'last_checked_at', label: 'Vérifié', render: (r) => fmtDateTime(r.last_checked_at) }]} />}
      {tab === 'activite' && <DataTable search={false} rows={x.activity} columns={[{ key: 'at', label: 'Date', render: (a) => fmtDateTime(a.at) }, { key: 'action', label: 'Action', render: (a) => <code>{a.action}</code> }, { key: 'target_type', label: 'Cible' }, { key: 'detail', label: 'Détail', render: (a) => <small>{JSON.stringify(a.detail)}</small>, sortable: false }]} />}
      {tab === 'equipe' && <DataTable search={false} rows={x.members} columns={[{ key: 'email', label: 'E-mail' }, { key: 'role', label: 'Rôle' }]} />}
    </Card>
    {edit && <Modal title="Modifier les informations du client" onClose={() => setEdit(null)}><Field label="Nom de l’espace"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field><Field label="Nom du propriétaire"><Input value={edit.full_name} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></Field><Field label="Téléphone"><Input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field><p className="muted">L’adresse e-mail et le mot de passe ne sont modifiables que par le client.</p><div className="row end"><Btn busy={busy} onClick={() => run(async () => { await rpc('admin_update_client', { p_workspace: id, p_name: edit.name, p_full_name: edit.full_name, p_phone: edit.phone }); setEdit(null); d.reload(); }, 'Informations enregistrées.')}>Enregistrer</Btn></div></Modal>}
    {grant && <Modal title="Offrir un abonnement" onClose={() => setGrant(null)}><Field label="Formule"><Select value={grant.plan} onChange={(e) => setGrant({ ...grant, plan: e.target.value })} options={(plans.data || []).map((p) => ({ value: p.id, label: p.name }))} /></Field><Field label="Durée (jours)"><Input type="number" min="1" max="730" value={grant.days} onChange={(e) => setGrant({ ...grant, days: +e.target.value })} /></Field><Field label="Motif (journalisé)"><Input value={grant.reason} onChange={(e) => setGrant({ ...grant, reason: e.target.value })} /></Field><p className="muted">L’abonnement en cours est remplacé. Aucun paiement n’est créé : ce n’est pas un revenu.</p><div className="row end"><Btn busy={busy} disabled={!grant.reason} onClick={() => run(async () => { await rpc('admin_grant_subscription', { p_workspace: id, p_plan: grant.plan, p_days: grant.days, p_reason: grant.reason }); setGrant(null); d.reload(); }, 'Abonnement attribué.')}>Attribuer</Btn></div></Modal>}
  </>;
}

/* ---------------- Abonnements ---------------- */
export function SubscriptionsAdmin({ route }) {
  const plans = usePlans();
  const [f, setF] = useState({ plan: route.query.get('plan') || '', status: route.query.get('status') === 'active' ? '' : route.query.get('status') || '', paid: '', period: false });
  const [p, setP] = useState({ mode: 'month', compare: 'previous' });
  const per = useMemo(() => computePeriod(p), [p]);
  const activeOnly = route.query.get('status') === 'active';
  const d = useLoad(() => rpc('admin_subscriptions', { p_plan: f.plan, p_status: f.status, p_from: f.period ? per.from : null, p_to: f.period ? per.to : null, p_paid: f.paid, p_limit: 200, p_offset: 0 }), [f, per]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const k = d.data && d.data.kpi; const rows = d.data ? d.data.rows.filter((r) => !activeOnly || ['active', 'trialing'].includes(r.status)) : [];
  const cols = [{ key: 'client', label: 'Client' }, { key: 'sites', label: 'Site(s)' }, { key: 'plan_id', label: 'Formule' }, { key: 'amount_xof', label: 'Montant', render: (r) => fmtXof(r.amount_xof), csv: (r) => r.amount_xof },
    { key: 'current_period_start', label: 'Début', render: (r) => fmtDate(r.current_period_start) }, { key: 'current_period_end', label: 'Expiration', render: (r) => fmtDate(r.current_period_end) },
    { key: 'next', label: 'Prochaine échéance', render: (r) => (['active', 'trialing', 'past_due'].includes(r.status) ? fmtDate(r.current_period_end) : '—'), sortValue: (r) => r.current_period_end },
    { key: 'status', label: 'Statut', render: (r) => <Badge tone={SUB[r.status][1]}>{SUB[r.status][0]}</Badge> }, { key: 'paid', label: 'Paiement', render: (r) => (r.paid ? <Badge tone="green">payé</Badge> : r.status === 'trialing' ? <Badge>essai gratuit</Badge> : <Badge tone="amber">{r.last_payment_status ? PS[r.last_payment_status][0] : 'aucun'}</Badge>), csv: (r) => (r.paid ? 'payé' : 'non payé') },
    { key: 'auto', label: 'Renouvellement auto.', render: () => <span className="muted">non (paiement manuel)</span>, sortable: false }];
  return <>
    <div className="page-head"><h1>Abonnements</h1>{d.data && <Btn kind="ghost" className="btn btn-ghost sm" onClick={() => exportCsv('abonnements-221digital', cols, rows)}>Exporter (CSV)</Btn>}</div>
    {k && <div className="stats-row compact"><Kpi label="Total" value={fmtN(k.total)} /><Kpi label="Gratuits (essai / offerts)" value={fmtN(k.free)} /><Kpi label="Payants" value={fmtN(k.paid)} />{(plans.data || []).map((pl) => <Kpi key={pl.id} label={pl.name} value={fmtN((k.by_plan || {})[pl.id] || 0)} />)}<Kpi label="Actifs" value={fmtN(k.active)} /><Kpi label="Expirés" value={fmtN(k.expired)} /><Kpi label="En attente de paiement" value={fmtN(k.pending)} /><Kpi label="Suspendus" value={fmtN(k.suspended)} /></div>}
    <div className="filters"><Select value={f.plan} onChange={set('plan')} options={[{ value: '', label: 'Toutes les formules' }, ...(plans.data || []).map((x) => ({ value: x.id, label: x.name }))]} />
      <Select value={f.status} onChange={set('status')} options={[{ value: '', label: 'Tous les statuts' }, { value: 'trialing', label: 'Essai' }, { value: 'active', label: 'Actif' }, { value: 'past_due', label: 'Paiement en retard' }, { value: 'expired', label: 'Expiré' }, { value: 'canceled', label: 'Résilié' }, { value: 'suspended', label: 'Client suspendu' }]} />
      <Select value={f.paid} onChange={set('paid')} options={[{ value: '', label: 'Payés ou non' }, { value: 'paid', label: 'Paiement effectué' }, { value: 'unpaid', label: 'Sans paiement' }]} />
      <label className="check"><input type="checkbox" checked={f.period} onChange={(e) => setF({ ...f, period: e.target.checked })} /> Limiter à une période</label>{f.period && <PeriodPicker value={p} onChange={setP} />}</div>
    {activeOnly && <div className="alert alert-info">Filtre : abonnements actifs et en essai. <a href="#/admin/abonnements">Tout afficher</a></div>}
    <ErrorBox error={d.error} retry={d.reload} />
    <Card>{d.loading ? <Loading /> : <DataTable rows={rows} columns={cols} onRow={(r) => go('/admin/clients/' + r.workspace_id)} />}</Card>
  </>;
}

/* ---------------- Paiements et revenus ---------------- */
export function PaymentsAdmin({ route }) {
  const plans = usePlans();
  const [p, setP] = useState({ mode: route.query.get('periode') || 'year', compare: 'previous' }); const per = useMemo(() => computePeriod(p), [p]);
  const [f, setF] = useState({ status: route.query.get('status') || '', plan: '', client: '' });
  const clients = useLoad(() => q(sb.from('workspaces').select('id, name').order('name')), []);
  const d = useLoad(() => rpc('admin_payments', { p_from: per.from, p_to: per.to, p_status: f.status, p_plan: f.plan, p_workspace: f.client || null, p_limit: 200, p_offset: 0 }), [per, f]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const k = d.data && d.data.kpi;
  const cols = [{ key: 'created_at', label: 'Date', render: (r) => fmtDateTime(r.created_at) }, { key: 'client', label: 'Client' }, { key: 'purpose', label: 'Objet', render: (r) => (r.purpose === 'subscription' ? `Abonnement ${r.plan_id} (${r.period === 'year' ? 'an' : 'mois'})` : 'Thème') },
    { key: 'amount_xof', label: 'Montant', render: (r) => fmtXof(r.amount_xof), csv: (r) => r.amount_xof }, { key: 'status', label: 'Statut', render: (r) => <Badge tone={PS[r.status][1]}>{PS[r.status][0]}</Badge> },
    { key: 'provider_method', label: 'Moyen' }, { key: 'ref_command', label: 'Référence', render: (r) => <code>{r.ref_command}</code> }, { key: 'invoice', label: 'Facture' }, { key: 'confirmed_at', label: 'Confirmé', render: (r) => fmtDateTime(r.confirmed_at) }];
  return <>
    <div className="page-head"><h1>Paiements et revenus</h1><PeriodPicker value={p} onChange={setP} /></div>
    <div className="alert alert-info">Revenus de 221 Digital uniquement (abonnements et thèmes payés à la plateforme, confirmés par PayTech). Les ventes des sites clients ne sont jamais comptées ici ; les sites 221 Digital ne proposent d’ailleurs pas de vente en ligne pour l’instant.</div>
    {k && <div className="stats-row compact"><Kpi label="Total reçu par 221 Digital" value={fmtXof(k.total_received)} /><Kpi label="Encaissé ce mois" value={fmtXof(k.month_received)} /><Kpi label="Encaissé cette année" value={fmtXof(k.year_received)} /><Kpi label="Attendu ce mois" value={fmtXof(k.month_expected)} /><Kpi label="En attente" value={fmtN(k.pending)} /><Kpi label="Échoués" value={fmtN(k.failed)} tone={k.failed ? 'red' : ''} /><Kpi label="Remboursés" value={fmtN(k.refunded)} /><Kpi label="Transactions" value={fmtN(k.transactions)} /><Kpi label={'Encaissé — ' + per.label} value={fmtXof(k.period_received)} sub={k.period_count + ' transaction(s)'} /></div>}
    <div className="filters"><Select value={f.status} onChange={set('status')} options={[{ value: '', label: 'Tous les statuts' }, ...Object.entries(PS).map(([v, [l]]) => ({ value: v, label: l }))]} /><Select value={f.plan} onChange={set('plan')} options={[{ value: '', label: 'Toutes les formules' }, ...(plans.data || []).map((x) => ({ value: x.id, label: x.name }))]} /><Select value={f.client} onChange={set('client')} options={[{ value: '', label: 'Tous les clients' }, ...(clients.data || []).map((c) => ({ value: c.id, label: c.name }))]} /></div>
    <ErrorBox error={d.error} retry={d.reload} />
    {d.data && <Card title="Encaissements sur la période"><LineChart bars data={d.data.series} series={[{ key: 'xof', label: 'FCFA encaissés' }, { key: 'n', label: 'Transactions' }]} /></Card>}
    <Card title="Historique" actions={d.data && <Btn kind="ghost" className="btn btn-ghost sm" onClick={() => exportCsv('paiements-221digital', cols, d.data.rows)}>Exporter (CSV)</Btn>}>{d.loading ? <Loading /> : <DataTable rows={d.data ? d.data.rows : []} columns={cols} onRow={(r) => go('/admin/clients/' + r.workspace_id)} />}</Card>
  </>;
}

/* ---------------- Domaines ---------------- */
export function DomainsAdmin() {
  const d = useLoad(() => rpc('admin_domains'), []); const [f, setF] = useState('');
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const k = d.data.kpi; const now = Date.now();
  const rows = d.data.rows.filter((r) => !f || (f === 'custom' ? r.kind === 'custom' : f === 'expiring' ? r.expires_at && new Date(r.expires_at) - now < 30 * 86400000 : f === 'unknown' ? r.kind === 'custom' && !r.expires_at : r.status === f));
  return <>
    <div className="page-head"><h1>Domaines</h1></div>
    <div className="stats-row compact"><Kpi label="Domaines connectés" value={fmtN(k.connected)} /><Kpi label="Personnalisés" value={fmtN(k.custom)} /><Kpi label="Clients avec domaine" value={fmtN(k.clients_with)} /><Kpi label="Clients sans domaine perso." value={fmtN(k.clients_without)} /><Kpi label="En attente de configuration" value={fmtN(k.pending)} tone={k.pending ? 'amber' : ''} /><Kpi label="Actifs" value={fmtN(k.active)} /><Kpi label="En erreur" value={fmtN(k.error)} tone={k.error ? 'red' : ''} /><Kpi label="Expirés" value={fmtN(k.expired)} tone={k.expired ? 'red' : ''} /><Kpi label="Expirent sous 30 j" value={fmtN(k.expiring)} tone={k.expiring ? 'amber' : ''} /><Kpi label="Expiration inconnue" value={fmtN(k.unknown_expiry)} sub="registre non consulté" /></div>
    {(k.expiring > 0 || k.error > 0) && <div className="alert alert-warn">{k.expiring > 0 && `${k.expiring} domaine(s) expirent dans moins de 30 jours. `}{k.error > 0 && `${k.error} domaine(s) en erreur.`}</div>}
    <p className="muted">Les domaines personnalisés appartiennent aux clients (achetés chez leur registraire) : registraire et dates proviennent du registre public RDAP, jamais de la saisie du client.</p>
    <div className="filters"><Select value={f} onChange={(e) => setF(e.target.value)} options={[{ value: '', label: 'Tous' }, { value: 'custom', label: 'Personnalisés' }, { value: 'pending', label: 'En attente' }, { value: 'verifying', label: 'Vérification' }, { value: 'active', label: 'Actifs' }, { value: 'error', label: 'En erreur' }, { value: 'expiring', label: 'Expirent sous 30 j' }, { value: 'unknown', label: 'Expiration inconnue' }]} /></div>
    <Card><DataTable rows={rows} columns={[{ key: 'client', label: 'Client' }, { key: 'site', label: 'Site' }, { key: 'hostname', label: 'Domaine' }, { key: 'kind', label: 'Type', render: (r) => (r.kind === 'custom' ? 'Personnalisé' : 'Gratuit') }, { key: 'status', label: 'Statut DNS', render: (r) => <Badge tone={{ active: 'green', error: 'red', pending: 'amber', verifying: 'blue' }[r.status]}>{r.status}</Badge> }, { key: 'registered_at', label: 'Enregistré le', render: (r) => fmtDate(r.registered_at) }, { key: 'expires_at', label: 'Expiration', render: (r) => fmtDate(r.expires_at) }, { key: 'registrar', label: 'Fournisseur', render: (r) => r.registrar || (r.kind === 'subdomain' ? '221 Digital' : '—') }, { key: 'last_checked_at', label: 'Dernière vérification', render: (r) => fmtDateTime(r.last_checked_at) }, { key: 'last_error', label: 'Erreur', render: (r) => <small className="muted">{r.last_error}</small> }]} /></Card>
  </>;
}

/* ---------------- Canaux de contact ---------------- */
export function ChannelsAdmin() {
  const [ch, setCh] = useState(''); const d = useLoad(() => rpc('admin_channels', { p_channel: ch }), [ch]);
  if (d.loading && !d.data) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const c = d.data.counts; const L = { whatsapp: 'WhatsApp', email: 'E-mail', instagram: 'Instagram', phone: 'Téléphone', facebook: 'Facebook', none: 'Aucun canal' };
  return <>
    <div className="page-head"><h1>Canaux de contact des sites</h1></div>
    <p className="muted">Canaux configurés par les clients dans les paramètres de leur site (boutons et liens affichés aux visiteurs). Les sites ne prennent pas de commandes en ligne : il n’y a pas d’activité de réception à mesurer.</p>
    <div className="grid-2"><Card title="Répartition (un site peut avoir plusieurs canaux)"><Donut parts={Object.keys(L).map((k) => ({ label: L[k], value: c[k] || 0 }))} /></Card>
      <Card title="Taux d’équipement">{Object.keys(L).map((k) => <div key={k} className="eq-row"><span>{L[k]}</span><div className="bar-mini"><i style={{ width: (d.data.total ? (c[k] / d.data.total) * 100 : 0) + '%' }} /></div><strong>{c[k]} / {d.data.total}</strong></div>)}</Card></div>
    <div className="filters"><Select value={ch} onChange={(e) => setCh(e.target.value)} options={[{ value: '', label: 'Tous les sites' }, ...Object.entries(L).map(([v, l]) => ({ value: v, label: v === 'none' ? 'Sans canal configuré' : 'Avec ' + l }))]} /></div>
    <Card><DataTable rows={d.data.rows} columns={[{ key: 'name', label: 'Site' }, { key: 'client', label: 'Client' }, { key: 'status', label: 'Statut', render: (r) => <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge> }, ...['whatsapp', 'email', 'instagram', 'phone', 'facebook'].map((k) => ({ key: k, label: L[k], render: (r) => (r[k] ? '✓' : '—') }))]} /></Card>
  </>;
}
