import { useState } from 'react';
import { useApp } from '../lib/app';
import { sb, q, api, fmtDateTime, CONFIG, rpc } from '../lib/sb';
import { Card, Btn, Field, Input, Select, Badge, Empty, Loading, ErrorBox, useLoad, useAction } from '../ui/kit';

const DS = { pending: ['En attente du DNS', 'amber'], verifying: ['Vérification', 'blue'], active: ['Connecté', 'green'], error: ['Erreur', 'red'], removed: ['Retiré', 'grey'] };

export function DomainsPage() {
  const app = useApp(); const ws = app.workspace.id;
  const data = useLoad(async () => ({
    sites: await q(sb.from('sites').select('id, name, subdomain').eq('workspace_id', ws).order('created_at')),
    domains: await q(sb.from('domains').select('*, events:domain_events(event, detail, created_at)').eq('workspace_id', ws).neq('status', 'removed').order('created_at')),
    ov: await rpc('workspace_overview', { p_workspace: ws }),
  }), [ws]);
  const [site, setSite] = useState(''); const [host, setHost] = useState(''); const [busy, run] = useAction();
  if (data.loading) return <Loading />;
  if (data.error) return <ErrorBox error={data.error} retry={data.reload} />;
  const d = data.data; const allowed = d.ov.plan && d.ov.plan.custom_domain;
  const add = () => run(async () => { await q(sb.from('domains').insert({ site_id: site || d.sites[0].id, hostname: host.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''), kind: 'custom' })); setHost(''); data.reload(); }, 'Domaine ajouté : créez maintenant les enregistrements DNS indiqués.');
  return <>
    <div className="page-head"><h1>Domaines</h1></div>
    <Card title="Relier un domaine personnalisé">
      {!allowed ? <div className="alert alert-warn">Les domaines personnalisés sont disponibles à partir de la formule Pro. <a href="#/facturation">Changer de formule</a></div>
        : !d.sites.length ? <p className="muted">Créez d’abord un site.</p>
        : <div className="form-row"><Field label="Site"><Select value={site} onChange={(e) => setSite(e.target.value)} options={d.sites.map((s) => ({ value: s.id, label: s.name }))} /></Field><Field label="Nom de domaine" hint="Exemple : www.monentreprise.sn"><Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="www.exemple.sn" /></Field><Btn busy={busy} disabled={host.length < 4} onClick={add}>Ajouter</Btn></div>}
    </Card>
    {d.domains.length ? d.domains.map((x) => { const s = d.sites.find((y) => y.id === x.site_id); return (
      <Card key={x.id} title={x.hostname} actions={<><Badge tone={DS[x.status][1]}>{DS[x.status][0]}</Badge>{x.kind === 'custom' && <Btn kind="ghost" className="btn btn-ghost sm" busy={busy} onClick={() => run(async () => { const r = await api('domains/check', { domain_id: x.id }); data.reload(); return r; }, 'Vérification effectuée.')}>Vérifier maintenant</Btn>}</>}>
        <p className="muted">Site : {s ? s.name : '—'} · {x.kind === 'subdomain' ? 'adresse gratuite de la plateforme' : 'domaine personnalisé'}{x.last_checked_at ? ' · dernière vérification ' + fmtDateTime(x.last_checked_at) : ''}</p>
        {x.last_error && x.status !== 'active' && <div className="alert alert-warn">{x.last_error}</div>}
        {x.kind === 'custom' && x.status !== 'active' && <><h3 className="h3">Enregistrements à créer chez votre registraire</h3><table className="table"><thead><tr><th>Type</th><th>Nom</th><th>Valeur</th></tr></thead><tbody>{x.dns_records.map((r, i) => <tr key={i}><td>{r.type}</td><td><code>{r.name}</code></td><td><code>{r.value}</code></td></tr>)}</tbody></table><p className="muted">La propagation peut prendre de quelques minutes à 48 heures. Le certificat HTTPS est créé automatiquement une fois le domaine connecté.</p></>}
        {x.status === 'active' && <p>Votre site est accessible sur <a href={'https://' + x.hostname} target="_blank" rel="noopener">https://{x.hostname}</a> (HTTPS {x.ssl_status === 'active' ? 'actif' : 'en cours'}).</p>}
        {x.kind === 'custom' && <><details><summary>Historique</summary><ul className="log">{(x.events || []).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((e, i) => <li key={i}>{fmtDateTime(e.created_at)} — {DS[e.event] ? DS[e.event][0] : e.event}</li>)}</ul></details>
          <button className="link danger" onClick={() => confirm('Retirer ce domaine ? Le site restera accessible sur son adresse ' + CONFIG.rootDomain + '.') && run(async () => { await q(sb.from('domains').update({ status: 'removed' }).eq('id', x.id)); data.reload(); }, 'Domaine retiré.')}>Retirer ce domaine</button></>}
      </Card>); }) : <Empty title="Aucun domaine" text="Chaque site reçoit automatiquement une adresse gratuite à sa création." />}
  </>;
}
