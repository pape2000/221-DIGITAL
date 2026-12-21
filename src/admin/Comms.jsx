import { useState, useMemo, useEffect } from 'react';
import { useApp } from '../lib/app';
import { sb, q, rpc, api, apiGet, fmtDateTime, fmtDate } from '../lib/sb';
import { Card, Btn, Field, Input, Area, Select, Badge, Loading, ErrorBox, Modal, useLoad, useAction, Empty } from '../ui/kit';
import { fmtN } from '../ui/charts';
import { DataTable, Kpi, PeriodPicker, computePeriod } from '../ui/data';

const KIND = { system: 'Système', payment: 'Paiement', subscription: 'Abonnement', domain: 'Domaine', security: 'Sécurité', publication: 'Publication', error: 'Erreur' };
const SEV = { info: ['Info', 'blue'], warning: ['Avertissement', 'amber'], critical: ['Critique', 'red'] };

/* ---------------- Notifications administratives ---------------- */
export function NotificationsAdmin() {
  const app = useApp(); const [f, setF] = useState({ status: 'new', kind: '' }); const [busy, run] = useAction(); const [open, setOpen] = useState(null);
  const d = useLoad(() => { let r = sb.from('admin_notifications').select('*').order('created_at', { ascending: false }).limit(500); if (f.status) r = r.eq('status', f.status); if (f.kind) r = r.eq('kind', f.kind); return q(r); }, [f]);
  const counts = useLoad(() => q(sb.from('admin_notifications').select('kind, status')), [d.data]);
  const upd = (n, status, note) => run(async () => { await q(sb.from('admin_notifications').update({ status, note: note || n.note, resolved_by: status === 'resolved' ? app.user.id : null, resolved_at: status === 'resolved' ? new Date().toISOString() : null }).eq('id', n.id)); setOpen(null); d.reload(); }, status === 'resolved' ? 'Alerte traitée.' : 'Mise à jour.');
  const c = counts.data || [];
  return <>
    <div className="page-head"><h1>Notifications</h1>{c.some((x) => x.status === 'new') && <Btn kind="ghost" className="btn btn-ghost sm" busy={busy} onClick={() => run(async () => { await q(sb.from('admin_notifications').update({ status: 'read' }).eq('status', 'new')); d.reload(); }, 'Tout est marqué comme lu.')}>Tout marquer comme lu</Btn>}</div>
    <div className="stats-row compact"><Kpi label="Non lues" value={fmtN(c.filter((x) => x.status === 'new').length)} tone="amber" /><Kpi label="Lues" value={fmtN(c.filter((x) => x.status === 'read').length)} /><Kpi label="Traitées" value={fmtN(c.filter((x) => x.status === 'resolved').length)} />{Object.keys(KIND).map((k) => <Kpi key={k} label={KIND[k]} value={fmtN(c.filter((x) => x.kind === k).length)} />)}</div>
    <div className="filters"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={[{ value: '', label: 'Tous les statuts' }, { value: 'new', label: 'Non lues' }, { value: 'read', label: 'Lues' }, { value: 'resolved', label: 'Traitées' }]} /><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={[{ value: '', label: 'Tous les types' }, ...Object.entries(KIND).map(([v, l]) => ({ value: v, label: l }))]} /></div>
    <ErrorBox error={d.error} retry={d.reload} />
    <Card>{d.loading ? <Loading /> : <DataTable rows={d.data} onRow={(n) => { setOpen(n); if (n.status === 'new') q(sb.from('admin_notifications').update({ status: 'read' }).eq('id', n.id)).then(() => d.reload()); }} columns={[{ key: 'created_at', label: 'Date', render: (n) => fmtDateTime(n.created_at) }, { key: 'severity', label: 'Niveau', render: (n) => <Badge tone={SEV[n.severity][1]}>{SEV[n.severity][0]}</Badge> }, { key: 'kind', label: 'Type', render: (n) => KIND[n.kind] }, { key: 'title', label: 'Titre', render: (n) => <strong>{n.title}</strong> }, { key: 'status', label: 'Statut', render: (n) => ({ new: 'Non lue', read: 'Lue', resolved: 'Traitée' }[n.status]) }]} empty="Aucune notification." />}</Card>
    {open && <Modal title={open.title} onClose={() => setOpen(null)}><p><Badge tone={SEV[open.severity][1]}>{SEV[open.severity][0]}</Badge> {KIND[open.kind]} · {fmtDateTime(open.created_at)}</p><p>{open.body || <span className="muted">Pas de détail.</span>}</p>{open.entity_type && <p className="muted">Élément : {open.entity_type} {open.entity_id}</p>}{open.workspace_id && <p><a href={'#/admin/clients/' + open.workspace_id} onClick={() => setOpen(null)}>Ouvrir la fiche client →</a></p>}
      {open.status !== 'resolved' ? <><Field label="Note de traitement (facultatif)"><Area rows={2} id="note" defaultValue={open.note || ''} /></Field><div className="row end"><Btn busy={busy} onClick={() => upd(open, 'resolved', document.getElementById('note').value)}>Marquer comme traitée</Btn></div></> : <p className="muted">Traitée le {fmtDateTime(open.resolved_at)}{open.note ? ' — ' + open.note : ''}</p>}</Modal>}
  </>;
}

/* ---------------- Rappels d'abonnement ---------------- */
export function RemindersAdmin() {
  const [p, setP] = useState({ mode: 'month', compare: 'previous' }); const per = useMemo(() => computePeriod(p), [p]);
  const [f, setF] = useState({ plan: '', status: '' });
  const plans = useLoad(() => q(sb.from('plans').select('id, name')), []);
  const d = useLoad(() => rpc('admin_reminders', { p_from: per.from, p_to: per.to, p_plan: f.plan, p_status: f.status }), [per, f]);
  const k = d.data && d.data.kpi;
  return <>
    <div className="page-head"><h1>Rappels d’abonnement</h1><PeriodPicker value={p} onChange={setP} /></div>
    <p className="muted">Rappels à J-7, J-3, J-1 et J+1 de l’échéance, planifiés chaque jour. Canal « espace client » : remis dans l’espace du client, « ouvert » quand il l’affiche. Canal e-mail : « distribué » uniquement sur confirmation du fournisseur ; l’ouverture d’un e-mail n’est pas mesurée.</p>
    {k && <div className="stats-row compact"><Kpi label="À envoyer" value={fmtN(k.to_send)} /><Kpi label="Envoyés" value={fmtN(k.sent)} /><Kpi label="Reçus (preuve)" value={fmtN(k.delivered)} /><Kpi label="Ouverts / acceptés" value={fmtN(k.opened)} /><Kpi label="Échecs" value={fmtN(k.failed)} tone={k.failed ? 'red' : ''} /><Kpi label="Clients ayant consulté" value={fmtN(k.clients_responded)} /><Kpi label="Renouvelés après rappel" value={fmtN(k.renewed_after)} tone="green" /></div>}
    <div className="filters"><Select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })} options={[{ value: '', label: 'Toutes les formules' }, ...(plans.data || []).map((x) => ({ value: x.id, label: x.name }))]} /><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={[{ value: '', label: 'Tous les statuts' }, { value: 'queued', label: 'À envoyer' }, { value: 'sent', label: 'Envoyé' }, { value: 'failed', label: 'Échec' }, { value: 'skipped', label: 'Ignoré' }]} /></div>
    <ErrorBox error={d.error} retry={d.reload} />
    <Card>{d.loading ? <Loading /> : <DataTable rows={d.data.rows} columns={[{ key: 'client', label: 'Client' }, { key: 'sites', label: 'Site(s)' }, { key: 'plan_id', label: 'Formule' }, { key: 'period_end', label: 'Expiration', render: (r) => fmtDate(r.period_end) }, { key: 'created_at', label: 'Date du rappel', render: (r) => fmtDateTime(r.sent_at || r.created_at) }, { key: 'stage', label: 'Étape', render: (r) => r.stage.toUpperCase() }, { key: 'channel', label: 'Canal', render: (r) => (r.channel === 'email' ? 'E-mail' : 'Espace client') }, { key: 'status', label: 'Envoi', render: (r) => <Badge tone={{ sent: 'green', failed: 'red', queued: 'amber', skipped: 'grey' }[r.status]}>{{ sent: 'envoyé', failed: 'échec', queued: 'à envoyer', skipped: 'ignoré' }[r.status]}</Badge> }, { key: 'delivered_at', label: 'Réception', render: (r) => (r.delivered_at ? fmtDateTime(r.delivered_at) : <span className="muted">non confirmée</span>) }, { key: 'opened_at', label: 'Réponse du client', render: (r) => (r.opened_at ? 'consulté le ' + fmtDate(r.opened_at) : r.channel === 'email' ? <span className="muted">non mesurable</span> : '—') }, { key: 'renewed', label: 'Renouvelé', render: (r) => (r.renewed ? <Badge tone="green">oui</Badge> : 'non') }]} empty="Aucun rappel sur la période." />}</Card>
  </>;
}

/* ---------------- Mail collectif ---------------- */
export function MailAdmin() {
  const [busy, run] = useAction(); const [mode, setMode] = useState('list');
  const camps = useLoad(() => rpc('admin_campaign_stats'), []);
  const [cfg, setCfg] = useState(null);
  useEffect(() => { apiGet('admin/config-status').then((j) => setCfg(j.status)).catch(() => setCfg(null)); }, []);
  const pending = (camps.data || []).some((c) => c.queued > 0);
  useEffect(() => { // file traitée tant que la page est ouverte (et chaque jour par la tâche planifiée)
    if (!pending || !cfg || !cfg.emails) return; const t = setInterval(async () => { try { await api('admin/mail/process'); camps.reload(); } catch (e) { /* */ } }, 8000); return () => clearInterval(t);
  }, [pending, cfg]); // eslint-disable-line
  return <>
    <div className="page-head"><h1>Mail collectif</h1>{mode === 'list' ? <Btn onClick={() => setMode('new')}>Nouveau message</Btn> : <Btn kind="ghost" onClick={() => { setMode('list'); camps.reload(); }}>← Retour aux envois</Btn>}</div>
    {cfg && !cfg.emails && <div className="alert alert-warn">Fournisseur d’e-mails non configuré (RESEND_API_KEY, EMAIL_FROM) : les messages peuvent être préparés et mis en file, mais aucun envoi n’aura lieu tant que la configuration n’est pas faite.</div>}
    {mode === 'new' ? <Compose onDone={() => { setMode('list'); camps.reload(); }} /> : <>
      <ErrorBox error={camps.error} retry={camps.reload} />
      <Card>{camps.loading ? <Loading /> : <DataTable rows={camps.data} columns={[{ key: 'created_at', label: 'Créé', render: (c) => fmtDateTime(c.created_at) }, { key: 'subject', label: 'Objet', render: (c) => <strong>{c.subject}</strong> }, { key: 'status', label: 'Statut', render: (c) => <Badge tone={{ draft: 'grey', queued: 'amber', sending: 'blue', done: 'green', canceled: 'grey' }[c.status]}>{{ draft: 'brouillon', queued: 'en file', sending: 'envoi en cours', done: 'terminé', canceled: 'annulé' }[c.status]}</Badge> }, { key: 'total', label: 'Destinataires' }, { key: 'sent', label: 'Envoyés' }, { key: 'delivered', label: 'Distribués (preuve)' }, { key: 'failed', label: 'Échecs' }, { key: 'queued', label: 'En file' },
        { key: 'act', label: '', sortable: false, render: (c) => <span className="row sm">{c.failed > 0 && <button className="link" onClick={(e) => { e.stopPropagation(); run(async () => { await rpc('admin_retry_campaign_failures', { p_campaign: c.id }); camps.reload(); }, 'Échecs remis en file.'); }}>Reprendre les échecs</button>}{['draft', 'queued', 'sending'].includes(c.status) && <button className="link danger" onClick={(e) => { e.stopPropagation(); confirm('Annuler les envois restants de cette campagne ?') && run(async () => { await rpc('admin_cancel_campaign', { p_campaign: c.id }); camps.reload(); }, 'Campagne annulée.'); }}>Annuler</button>}</span> }]} empty="Aucune campagne." />}</Card>
      {pending && cfg && cfg.emails && <p className="muted">Envoi en cours par lots (débit limité). Vous pouvez quitter la page : la tâche planifiée reprendra la file.</p>}
    </>}
  </>;
}

function Compose({ onDone }) {
  const [m, setM] = useState({ subject: '', body: '', audience: 'all', plan: '', include: [], exclude: [] });
  const [busy, run] = useAction(); const [confirmOpen, setConfirmOpen] = useState(false);
  const plans = useLoad(() => q(sb.from('plans').select('id, name')), []);
  const all = useLoad(() => rpc('admin_segment_preview', { p_segment: { audience: 'all' } }), []);
  const segment = { audience: m.audience, plan: m.plan || undefined, include: m.audience === 'manual' ? m.include : undefined, exclude: m.exclude };
  const pv = useLoad(() => rpc('admin_segment_preview', { p_segment: segment }), [JSON.stringify(segment)]);
  const toggle = (k, id) => setM({ ...m, [k]: m[k].includes(id) ? m[k].filter((x) => x !== id) : [...m[k], id] });
  const html = `<div style="font-family:Arial;padding:20px;background:#F5F7FB"><div style="max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:24px"><h2 style="margin-top:0">${m.subject.replace(/</g, '&lt;')}</h2>${m.body.split(/\n{2,}/).map((p) => '<p>' + p.replace(/</g, '&lt;').replace(/\n/g, '<br>') + '</p>').join('')}</div></div>`;
  const count = pv.data ? pv.data.count : 0;
  const queue = () => run(async () => {
    const c = await q(sb.from('campaigns').insert({ subject: m.subject.trim(), body: m.body.trim(), segment }).select().single());
    await rpc('admin_queue_campaign', { p_campaign: c.id, p_expected_count: count });
    setConfirmOpen(false); onDone();
  }, 'Message mis en file d’envoi.');
  return <div className="grid-2">
    <Card title="Message">
      <Field label="Objet"><Input value={m.subject} maxLength={200} onChange={(e) => setM({ ...m, subject: e.target.value })} /></Field>
      <Field label="Texte" hint="Texte simple ; une ligne vide = nouveau paragraphe ; les liens https:// deviennent cliquables."><Area rows={10} value={m.body} onChange={(e) => setM({ ...m, body: e.target.value })} /></Field>
      <h3 className="h3">Destinataires</h3>
      <Field label="Sélection"><Select value={m.audience} onChange={(e) => setM({ ...m, audience: e.target.value })} options={[{ value: 'all', label: 'Tous les clients' }, { value: 'paying', label: 'Clients payants' }, { value: 'free', label: 'Clients gratuits' }, { value: 'plan', label: 'Clients d’une formule' }, { value: 'expired', label: 'Clients expirés' }, { value: 'manual', label: 'Choix individuel' }]} /></Field>
      {m.audience === 'plan' && <Field label="Formule"><Select value={m.plan} onChange={(e) => setM({ ...m, plan: e.target.value })} options={[{ value: '', label: '—' }, ...(plans.data || []).map((p) => ({ value: p.id, label: p.name }))]} /></Field>}
      <details open={m.audience === 'manual'}><summary>{m.audience === 'manual' ? 'Choisir les clients' : 'Exclure des clients'} ({m.audience === 'manual' ? m.include.length : m.exclude.length})</summary>
        <div className="pick-list">{((all.data && all.data.members) || []).map((x) => { const k = m.audience === 'manual' ? 'include' : 'exclude'; return <label key={x.workspace_id} className="check"><input type="checkbox" checked={m[k].includes(x.workspace_id)} onChange={() => toggle(k, x.workspace_id)} /> {x.name} <small className="muted">{x.email} · {x.plan || 'sans formule'}{x.paid ? ' · payant' : ''}</small></label>; })}</div></details>
      <p><strong>{pv.loading ? '…' : fmtN(count)}</strong> destinataire(s) — <button className="link" onClick={pv.reload}>actualiser</button></p>
      <div className="row end"><Btn kind="ghost" busy={busy} disabled={!m.subject || !m.body} onClick={() => run(() => api('admin/mail/test', { subject: m.subject, body: m.body }), 'Message de test envoyé à votre adresse.')}>Envoyer un test à moi-même</Btn><Btn disabled={!m.subject.trim() || !m.body.trim() || !count} onClick={() => setConfirmOpen(true)}>Envoyer à {fmtN(count)} client(s)…</Btn></div>
    </Card>
    <Card title="Aperçu"><iframe className="preview-frame short" title="Aperçu du message" sandbox="" srcDoc={html} /><p className="muted">Destinataires : {(pv.data && pv.data.members || []).slice(0, 8).map((x) => x.email).join(', ')}{count > 8 ? '…' : ''}</p></Card>
    {confirmOpen && <Modal title="Confirmer l’envoi" onClose={() => setConfirmOpen(false)}><p>Le message « <strong>{m.subject}</strong> » sera envoyé à <strong>{fmtN(count)} client(s)</strong>. Les envois partent par lots ; chaque adresse ne reçoit le message qu’une fois.</p><div className="row end"><Btn kind="ghost" onClick={() => setConfirmOpen(false)}>Annuler</Btn><Btn busy={busy} onClick={queue}>Confirmer l’envoi</Btn></div></Modal>}
  </div>;
}
