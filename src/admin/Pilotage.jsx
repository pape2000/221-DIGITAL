import { useState, useMemo } from 'react';
import { rpc, fmtXof, fmtDateTime, fmtBytes } from '../lib/sb';
import { Card, Btn, Loading, ErrorBox, useLoad, Select, Badge } from '../ui/kit';
import { LineChart, Donut, Gauge, Delta, ratio, fmtN } from '../ui/charts';
import { PeriodPicker, computePeriod, DataTable, exportCsv, Kpi } from '../ui/data';

const METRICS = [
  ['signups', 'Inscriptions'], ['sites', 'Sites créés'], ['subscriptions', 'Abonnements payés'], ['revenue_xof', 'Revenus (FCFA)'],
  ['payments', 'Paiements initiés'], ['pageviews', 'Pages vues'], ['visitors', 'Visiteurs uniques'], ['activity', 'Activité (actions journalisées)'],
];

/* ---------------- Vue d'ensemble ---------------- */
export function Overview() {
  const d = useLoad(() => rpc('admin_overview'), []);
  const [range, setRange] = useState('12m');
  const per = useMemo(() => (range === '12m' ? computePeriod({ mode: 'custom', from: new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) }) : computePeriod({ mode: '30d' })), [range]);
  const s = useLoad(() => rpc('admin_stats', { p_from: per.from, p_to: per.to, p_prev_from: per.prevFrom, p_prev_to: per.prevTo, p_grain: range === '12m' ? 'month' : 'day' }), [per]);
  const wk = useLoad(() => { const p = computePeriod({ mode: 'week' }); return rpc('admin_stats', { p_from: p.from, p_to: p.to, p_prev_from: p.prevFrom, p_prev_to: p.prevTo, p_grain: 'day' }); }, []);
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const o = d.data; const subs = o.subscriptions || {};
  return <>
    <div className="page-head"><h1>Vue d’ensemble</h1><span className="muted">Données réelles au {fmtDateTime(o.generated_at)} · <button className="link" onClick={() => { d.reload(); s.reload(); wk.reload(); }}>Actualiser</button></span></div>
    <h2 className="section-title">Clients et sites</h2>
    <div className="stats-row">
      <Kpi label="Clients inscrits" value={fmtN(o.workspaces)} sub={`${fmtN(o.users_month)} nouveau(x) ce mois`} href="#/admin/sites" />
      <Kpi label="Nouveaux inscrits (30 j)" value={fmtN(o.users_30d)} href="#/admin/statistiques" />
      <Kpi label="Clients payants" value={fmtN(o.clients_paying)} href="#/admin/sites?paid=paid" />
      <Kpi label="Clients gratuits" value={fmtN(o.clients_free)} sub="jamais payé (essai)" href="#/admin/sites?paid=free" />
      <Kpi label="Sites créés" value={fmtN(o.sites)} href="#/admin/sites" />
      <Kpi label="Sites actifs" value={fmtN(o.sites_active)} sub="abonnement valide" href="#/admin/sites?status=active" />
      <Kpi label="Sites publiés" value={fmtN(o.sites_published)} href="#/admin/sites?status=published" />
      <Kpi label="Sites suspendus" value={fmtN(o.sites_suspended)} tone={o.sites_suspended ? 'red' : ''} href="#/admin/sites?status=suspended" />
      <Kpi label="Sites en abonnement expiré" value={fmtN(o.sites_expired)} tone={o.sites_expired ? 'amber' : ''} href="#/admin/sites?status=expired" />
    </div>
    <h2 className="section-title">Abonnements et revenus de 221 Digital</h2>
    <div className="stats-row">
      <Kpi label="Abonnements actifs" value={fmtN(o.subs_active)} sub={`${fmtN(subs.trialing || 0)} en essai`} href="#/admin/abonnements?status=active" />
      <Kpi label="Abonnements expirés" value={fmtN(o.subs_expired)} href="#/admin/abonnements?status=expired" />
      <Kpi label="Total encaissé" value={fmtXof(o.revenue_xof_total)} href="#/admin/paiements" />
      <Kpi label="Encaissé ce mois" value={fmtXof(o.revenue_xof_month)} href="#/admin/paiements?periode=month" />
      <Kpi label="Attendu ce mois" value={fmtXof(o.expected_xof_month)} sub="échéances du mois × prix de la formule" href="#/admin/abonnements" />
      <Kpi label="Paiements en attente" value={fmtN(o.payments_pending)} href="#/admin/paiements?status=pending" />
    </div>
    <h2 className="section-title">Fréquentation des sites</h2>
    <div className="stats-row">
      <Kpi label="Pages vues cette semaine" value={fmtN(o.views_week)} href="#/admin/statistiques">{wk.data && <Delta pct={wk.data.change.pageviews} cur={wk.data.current.pageviews} />}</Kpi>
      <Kpi label="Pages vues ce mois" value={fmtN(o.views_month)} href="#/admin/statistiques" />
      <Kpi label="Pages vues cette année" value={fmtN(o.views_year)} href="#/admin/statistiques" />
      <Kpi label="Alertes non lues" value={fmtN(o.notifications_new)} tone={o.notifications_new ? 'amber' : ''} href="#/admin/notifications" />
    </div>
    <div className="row"><div className="seg"><button className={range === '12m' ? 'on' : ''} onClick={() => setRange('12m')}>12 mois</button><button className={range === '30d' ? 'on' : ''} onClick={() => setRange('30d')}>30 jours</button></div></div>
    <ErrorBox error={s.error} retry={s.reload} />
    {s.loading ? <Loading /> : s.data && <div className="grid-2">
      <Card title="Inscriptions et sites créés"><LineChart data={s.data.series} series={[{ key: 'signups', label: 'Inscriptions' }, { key: 'sites', label: 'Sites' }]} /></Card>
      <Card title="Revenus encaissés (FCFA)"><LineChart bars data={s.data.series} series={[{ key: 'revenue_xof', label: 'Revenus' }]} format={fmtN} /></Card>
      <Card title="Abonnements payés et paiements initiés"><LineChart data={s.data.series} series={[{ key: 'subscriptions', label: 'Abonnements payés' }, { key: 'payments', label: 'Paiements initiés' }]} /></Card>
      <Card title="Fréquentation et activité"><LineChart data={s.data.series} series={[{ key: 'pageviews', label: 'Pages vues' }, { key: 'visitors', label: 'Visiteurs' }, { key: 'activity', label: 'Actions' }]} /></Card>
    </div>}
  </>;
}

/* ---------------- Statistiques et fréquentation ---------------- */
export function Stats({ route }) {
  const [p, setP] = useState({ mode: route.query.get('mode') || 'month', compare: 'previous' });
  const [metric, setMetric] = useState('pageviews');
  const per = useMemo(() => computePeriod(p), [p]);
  const d = useLoad(() => rpc('admin_stats', { p_from: per.from, p_to: per.to, p_prev_from: per.prevFrom, p_prev_to: per.prevTo, p_grain: per.grain }), [per]);
  const prevSeries = useLoad(() => rpc('admin_stats', { p_from: per.prevFrom, p_to: per.prevTo, p_prev_from: per.prevFrom, p_prev_to: per.prevTo, p_grain: per.grain }), [per]);
  const x = d.data;
  const merged = useMemo(() => (x ? x.series.map((r, i) => ({ ...r, prev: prevSeries.data && prevSeries.data.series[i] ? prevSeries.data.series[i][metric] : 0 })) : []), [x, prevSeries.data, metric]);
  return <>
    <div className="page-head"><h1>Statistiques et fréquentation</h1><PeriodPicker value={p} onChange={setP} /></div>
    <p className="muted">{per.label} · comparé à {per.prevLabel}. Pages vues = pages réellement chargées ; visites = visiteur × site × jour ; visiteurs uniques = empreintes distinctes (sans cookie, renouvelées chaque mois{x && !x.visitors_unique_reliable ? ' : sur plusieurs mois, un même visiteur peut être compté une fois par mois' : ''}).</p>
    <ErrorBox error={d.error} retry={d.reload} />
    {d.loading ? <Loading /> : x && <>
      <div className="stats-row">{[['pageviews', 'Pages vues'], ['visits', 'Visites'], ['visitors', 'Visiteurs uniques'], ['sites_viewed', 'Sites consultés'], ['signups', 'Inscriptions'], ['sites', 'Sites créés'], ['revenue_xof', 'Revenus (FCFA)'], ['publications', 'Publications']].map(([k, l]) =>
        <button key={k} className={'stat-card as-btn' + (metric === k ? ' on' : '')} onClick={() => METRICS.some((m) => m[0] === k) && setMetric(k)}><span>{l}</span><strong>{k === 'revenue_xof' ? fmtXof(x.current[k]) : fmtN(x.current[k])}</strong><small>avant : {k === 'revenue_xof' ? fmtXof(x.previous[k]) : fmtN(x.previous[k])} <Delta pct={x.change[k]} cur={x.current[k]} /></small></button>)}</div>
      <Card title={'Évolution — ' + (METRICS.find((m) => m[0] === metric) || [, ''])[1]} actions={<Select value={metric} onChange={(e) => setMetric(e.target.value)} options={METRICS.map(([v, l]) => ({ value: v, label: l }))} />}>
        <LineChart data={merged} series={[{ key: metric, label: 'Période' }, { key: 'prev', label: 'Période de comparaison', color: '#9AA6BD' }]} />
      </Card>
      <div className="grid-2">
        <Card title="Sites les plus visités"><DataTable search={false} pageSize={10} rows={x.top_sites} columns={[{ key: 'name', label: 'Site' }, { key: 'subdomain', label: 'Adresse' }, { key: 'views', label: 'Pages vues', render: (r) => fmtN(r.views) }, { key: 'visitors', label: 'Visiteurs', render: (r) => fmtN(r.visitors) }]} empty="Aucune visite sur la période." /></Card>
        <Card title="Pages les plus visitées"><DataTable search={false} pageSize={10} rows={x.top_pages} columns={[{ key: 'site', label: 'Site' }, { key: 'path', label: 'Page' }, { key: 'views', label: 'Vues', render: (r) => fmtN(r.views) }]} empty="Aucune visite sur la période." /></Card>
        <Card title="Appareils"><Donut parts={Object.entries(x.devices || {}).map(([k, v]) => ({ label: { desktop: 'Ordinateur', mobile: 'Mobile', tablet: 'Tablette' }[k] || k, value: v }))} /></Card>
      </div>
    </>}
  </>;
}

/* ---------------- Rapports (par jour, semaine, mois, année) avec export ---------------- */
export function Reports() {
  const [p, setP] = useState({ mode: 'year', compare: 'previous' }); const [grain, setGrain] = useState('month');
  const per = useMemo(() => computePeriod(p), [p]);
  const d = useLoad(() => rpc('admin_stats', { p_from: per.from, p_to: per.to, p_prev_from: per.prevFrom, p_prev_to: per.prevTo, p_grain: grain }), [per, grain]);
  const ov = useLoad(() => rpc('admin_overview'), []);
  const cols = [{ key: 't', label: 'Période' }, ...METRICS.map(([k, l]) => ({ key: k, label: l, render: (r) => (k === 'revenue_xof' ? fmtXof(r[k]) : fmtN(r[k])), csv: (r) => r[k] }))];
  return <>
    <div className="page-head"><h1>Rapports</h1><div className="row"><PeriodPicker value={p} onChange={setP} allowToday={false} /><Select value={grain} onChange={(e) => setGrain(e.target.value)} options={[{ value: 'day', label: 'Par jour' }, { value: 'week', label: 'Par semaine' }, { value: 'month', label: 'Par mois' }, { value: 'year', label: 'Par année' }]} /></div></div>
    <ErrorBox error={d.error} retry={d.reload} />
    {ov.data && <Card title="Situation actuelle de la plateforme"><div className="mini-kpis">{[['Clients', ov.data.workspaces], ['Sites', ov.data.sites], ['Sites actifs', ov.data.sites_active], ['Sites publiés', ov.data.sites_published], ['Abonnements actifs', ov.data.subs_active], ['Clients payants', ov.data.clients_paying], ['Clients gratuits', ov.data.clients_free], ['Domaines', Object.values(ov.data.domains || {}).reduce((a, b) => a + b, 0)], ['Stockage', fmtBytes(ov.data.storage_bytes)]].map(([l, v]) => <div key={l}><span>{l}</span><strong>{typeof v === 'number' ? fmtN(v) : v}</strong></div>)}</div><p className="muted">Commandes et ventes des clients : les sites 221 Digital ne proposent pas de vente en ligne pour l’instant, aucune donnée n’existe.</p></Card>}
    {d.loading ? <Loading /> : d.data && <>
      <Card title={'Totaux — ' + per.label} actions={<Btn kind="ghost" className="btn btn-ghost sm" onClick={() => exportCsv('rapport-221digital-' + per.from.slice(0, 10), cols, d.data.series)}>Exporter (CSV)</Btn>}>
        <div className="dt-wrap"><table className="table"><thead><tr><th>Indicateur</th><th>Période</th><th>Comparaison</th><th>Variation</th></tr></thead><tbody>
          {[...METRICS, ['visits', 'Visites'], ['publications', 'Publications'], ['sites_viewed', 'Sites consultés']].map(([k, l]) => <tr key={k}><td>{l}</td><td>{k === 'revenue_xof' ? fmtXof(d.data.current[k]) : fmtN(d.data.current[k])}</td><td>{k === 'revenue_xof' ? fmtXof(d.data.previous[k]) : fmtN(d.data.previous[k])}</td><td><Delta pct={d.data.change[k]} cur={d.data.current[k]} /></td></tr>)}
        </tbody></table></div></Card>
      <Card title="Détail par période"><DataTable search={false} pageSize={31} rows={d.data.series} columns={cols} /></Card>
    </>}
  </>;
}

/* ---------------- Centre de contrôle ---------------- */
export function ControlCenter() {
  const d = useLoad(() => rpc('admin_control_center'), []);
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const c = d.data;
  const rate = (o) => ratio(o.num, o.den);
  const tile = (label, value, extra, source) => <div className="cc-tile"><span>{label}</span><strong>{value}</strong><div>{extra}</div><small className="muted">Source : {source}</small></div>;
  const pctTxt = (v) => (v == null ? '—' : String(v).replace('.', ',') + ' %');
  const st = { ok: ['Normal', 'green'], warning: ['Avertissement', 'amber'], problem: ['Problème', 'red'], down: ['Indisponible', 'red'], skipped: ['Non effectué', 'grey'] };
  return <>
    <div className="page-head"><h1>Centre de contrôle</h1><button className="link" onClick={d.reload}>Actualiser</button></div>
    <h2 className="section-title">Croissance (mois en cours vs mois précédent)</h2>
    <div className="cc-grid">
      {tile('Inscriptions', fmtN(c.signups.cur), <Delta cur={c.signups.cur} prev={c.signups.prev} />, c.signups.source)}
      {tile('Sites créés', fmtN(c.sites.cur), <Delta cur={c.sites.cur} prev={c.sites.prev} />, c.sites.source)}
      {tile('Revenus', fmtXof(c.revenue.cur), <Delta cur={c.revenue.cur} prev={c.revenue.prev} />, c.revenue.source)}
      {tile('Fréquentation (pages vues)', fmtN(c.traffic.cur), <Delta cur={c.traffic.cur} prev={c.traffic.prev} />, c.traffic.source)}
    </div>
    <h2 className="section-title">Taux clés</h2>
    <div className="cc-grid">
      {tile('Taux de publication', pctTxt(rate(c.publish_rate)), <div className="bar-mini"><i style={{ width: (rate(c.publish_rate) || 0) + '%' }} /></div>, `${c.publish_rate.num} / ${c.publish_rate.den} sites`)}
      {tile('Taux de renouvellement (90 j)', pctTxt(rate(c.renewal_rate)), <div className="bar-mini"><i style={{ width: (rate(c.renewal_rate) || 0) + '%' }} /></div>, `${c.renewal_rate.num} / ${c.renewal_rate.den} échéances · ${c.renewal_rate.source}`)}
      {tile('Taux d’expiration', pctTxt(rate(c.expiration_rate)), <div className="bar-mini red"><i style={{ width: (rate(c.expiration_rate) || 0) + '%' }} /></div>, `${c.expiration_rate.num} / ${c.expiration_rate.den} abonnements`)}
      {tile('Clients devenus payants', pctTxt(rate(c.trial_conversion)), <div className="bar-mini"><i style={{ width: (rate(c.trial_conversion) || 0) + '%' }} /></div>, c.trial_conversion.source)}
      {tile('Clients actifs (30 j)', pctTxt(rate(c.active_clients)), <div className="bar-mini"><i style={{ width: (rate(c.active_clients) || 0) + '%' }} /></div>, `${c.active_clients.num} / ${c.active_clients.den} · ${c.active_clients.source}`)}
    </div>
    <h2 className="section-title">Technique</h2>
    <div className="cc-grid">
      {tile('Disponibilité (7 j)', pctTxt(ratio(c.availability_7d.ok, c.availability_7d.total)), <small>{c.availability_7d.total ? `${c.availability_7d.ok} contrôles réussis sur ${c.availability_7d.total}` : 'Aucun contrôle exécuté'}</small>, c.availability_7d.source)}
      {tile('Temps de réponse base (moy. 7 j)', c.latency_db.avg != null ? c.latency_db.avg + ' ms' : '—', null, c.latency_db.source)}
      {tile('Erreurs (7 j)', fmtN(c.errors_7d.n), null, c.errors_7d.source)}
      <div className="cc-tile"><span>Dernier contrôle des services</span>{c.health_last.length ? <ul className="health-mini">{c.health_last.map((h) => <li key={h.component}><Badge tone={st[h.status][1]}>{st[h.status][0]}</Badge> {h.component}{h.latency_ms != null ? ' · ' + h.latency_ms + ' ms' : ''}</li>)}</ul> : <p className="muted">Aucun contrôle exécuté. <a href="#/admin/sante">Lancer un contrôle</a></p>}</div>
    </div>
    <Card title="Alertes en cours">{c.alerts.length ? <ul className="alerts-list">{c.alerts.map((a, i) => <li key={i}><Badge tone={a.severity === 'critical' ? 'red' : 'amber'}>{a.severity === 'critical' ? 'Critique' : 'Avertissement'}</Badge> {a.title} <span className="muted">{fmtDateTime(a.at)}</span></li>)}</ul> : <p className="muted">Aucune alerte non lue.</p>}<a href="#/admin/notifications">Centre de notifications →</a></Card>
  </>;
}
