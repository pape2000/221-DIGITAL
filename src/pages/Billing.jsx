import { useState } from 'react';
import { useApp } from '../lib/app';
import { sb, q, rpc, api, fmtXof, fmtDate, fmtDateTime } from '../lib/sb';
import { Card, Btn, Badge, Loading, ErrorBox, useLoad, useAction, Modal } from '../ui/kit';
import { SUB } from './Dashboard';

const PS = { pending: ['En attente', 'amber'], completed: ['Payé', 'green'], failed: ['Refusé', 'red'], canceled: ['Annulé', 'grey'], refunded: ['Remboursé', 'grey'] };

export function BillingPage({ route }) {
  const app = useApp(); const ws = app.workspace.id; const canPay = app.role === 'owner' || app.role === 'admin';
  const data = useLoad(async () => ({
    plans: await q(sb.from('plans').select('*').order('sort')),
    ov: await rpc('workspace_overview', { p_workspace: ws }),
    payments: await q(sb.from('payments').select('*').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(50)),
    invoices: await q(sb.from('invoices').select('*').eq('workspace_id', ws).order('issued_at', { ascending: false })),
  }), [ws]);
  const [period, setPeriod] = useState('month'); const [busy, run] = useAction(); const [inv, setInv] = useState(null);
  const ret = route.query.get('paiement');
  if (data.loading) return <Loading />;
  if (data.error) return <ErrorBox error={data.error} retry={data.reload} />;
  const d = data.data; const cur = d.ov.subscription; const plan = d.ov.plan && d.ov.plan.id ? d.ov.plan : null;
  const pay = (p) => run(async () => { const r = await api('payments/checkout', { workspace_id: ws, purpose: 'subscription', plan: p.id, period }); location.href = r.redirect_url; });
  return <>
    <div className="page-head"><h1>Abonnement et paiements</h1></div>
    {ret === 'retour' && <div className="alert alert-info">Retour du paiement : la confirmation est faite par PayTech directement auprès de nos serveurs. Votre abonnement sera mis à jour dès réception (actualisez dans quelques instants). <button className="link" onClick={data.reload}>Actualiser</button></div>}
    {ret === 'annule' && <div className="alert alert-warn">Paiement annulé : aucun montant n’a été débité.</div>}
    <Card title="Abonnement actuel">
      {cur ? <div className="row"><strong>{plan ? plan.name : cur.plan_id}</strong><Badge tone={SUB[cur.status][1]}>{SUB[cur.status][0]}</Badge><span className="muted">{cur.status === 'trialing' ? 'Essai gratuit jusqu’au ' : 'Période en cours jusqu’au '}{fmtDate(cur.current_period_end)}</span></div> : <p>Aucun abonnement.</p>}
    </Card>
    <div className="period-toggle"><button className={period === 'month' ? 'on' : ''} onClick={() => setPeriod('month')}>Mensuel</button><button className={period === 'year' ? 'on' : ''} onClick={() => setPeriod('year')}>Annuel <small>2 mois offerts</small></button></div>
    <div className="plans">{d.plans.map((p) => { const isCur = plan && plan.id === p.id; return (
      <article key={p.id} className={'plan' + (isCur ? ' current' : '')}><h3>{p.name}</h3><p className="muted">{p.description}</p><p className="price">{fmtXof(period === 'year' ? p.price_year_xof : p.price_month_xof)}<small>/{period === 'year' ? 'an' : 'mois'}</small></p>
        <ul className="checks">{(p.features || []).map((f) => <li key={f}>{f}</li>)}</ul>
        {canPay ? <Btn busy={busy} kind={isCur ? 'ghost' : 'primary'} onClick={() => pay(p)}>{isCur ? (cur && cur.status === 'trialing' ? 'Activer' : 'Renouveler') : 'Choisir ' + p.name}</Btn> : <p className="muted">Seuls les responsables de l’espace peuvent payer.</p>}</article>); })}</div>
    <p className="muted">Paiement sécurisé par PayTech (Wave, Orange Money, Free Money, carte bancaire). Un renouvellement prolonge votre période en cours ; un changement de formule prend effet à la confirmation du paiement.</p>
    <Card title="Historique des paiements">{d.payments.length ? <table className="table"><thead><tr><th>Date</th><th>Objet</th><th>Montant</th><th>Statut</th><th>Moyen</th></tr></thead><tbody>{d.payments.map((p) => <tr key={p.id}><td>{fmtDateTime(p.created_at)}</td><td>{p.purpose === 'subscription' ? `Abonnement ${p.plan_id} (${p.period === 'year' ? 'annuel' : 'mensuel'})` : 'Thème'}</td><td>{fmtXof(p.amount_xof)}</td><td><Badge tone={PS[p.status][1]}>{PS[p.status][0]}</Badge></td><td>{p.provider_method || '—'}</td></tr>)}</tbody></table> : <p className="muted">Aucun paiement.</p>}</Card>
    <Card title="Factures">{d.invoices.length ? <table className="table"><thead><tr><th>Numéro</th><th>Date</th><th>Montant</th><th /></tr></thead><tbody>{d.invoices.map((i) => <tr key={i.id}><td>{i.number}</td><td>{fmtDate(i.issued_at)}</td><td>{fmtXof(i.amount_xof)}</td><td><button className="link" onClick={() => setInv(i)}>Voir / imprimer</button></td></tr>)}</tbody></table> : <p className="muted">Aucune facture.</p>}</Card>
    {inv && <Modal title={'Facture ' + inv.number} onClose={() => setInv(null)}><div className="invoice" id="invoice"><h2>221 Digital</h2><p>Facture <strong>{inv.number}</strong> — {fmtDate(inv.issued_at)}</p><p>Client : {app.workspace.name} ({app.user.email})</p><table className="table"><tbody>{inv.lines.map((l, k) => <tr key={k}><td>{l.label}</td><td>{fmtXof(l.amount_xof)}</td></tr>)}<tr><th>Total payé</th><th>{fmtXof(inv.amount_xof)}</th></tr></tbody></table></div><div className="row end"><Btn onClick={() => print()}>Imprimer</Btn></div></Modal>}
  </>;
}
