import { useState, useEffect } from 'react';
import { sb, q, rpc, api, apiGet, fmtDateTime, fmtDate } from '../lib/sb';
import { Card, Btn, Field, Input, Select, Badge, Loading, ErrorBox, useLoad, useAction } from '../ui/kit';
import { Gauge, LineChart, fmtN } from '../ui/charts';
import { DataTable, confirmTyped, Kpi } from '../ui/data';

const HS = { ok: ['Fonctionnement normal', 'green'], warning: ['Avertissement', 'amber'], problem: ['Problème', 'red'], down: ['Service indisponible', 'red'], skipped: ['Contrôle non effectué', 'grey'] };
const COMP = { backend: 'Backend (fonctions serveur)', database: 'Base de données', auth: 'Authentification', storage: 'Stockage', publication: 'Publication des sites', domains: 'Domaines', payments: 'Paiements', emails: 'E-mails', crons: 'Tâches automatiques', queue: 'File d’envoi' };

/* ---------------- Santé du système ---------------- */
export function Health() {
  const d = useLoad(() => rpc('admin_health'), []); const [busy, run] = useAction(); const [last, setLast] = useState(null);
  const launch = () => run(async () => { const r = await api('admin/health/run'); setLast(r); d.reload(); }, 'Contrôles exécutés.');
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const rows = d.data.last; const map = Object.fromEntries(rows.map((r) => [r.component, r]));
  // la note est recalculée côté serveur à l'exécution ; pour l'historique, même formule (poids documentés)
  const W = last ? Object.fromEntries(last.checks.map((c) => [c.key, c.weight])) : { backend: 15, database: 20, auth: 15, storage: 10, publication: 10, domains: 5, payments: 10, emails: 5, crons: 5, queue: 5 };
  const P = { ok: 1, warning: 0.5 }; const tot = Object.values(W).reduce((a, b) => a + b, 0);
  const score = rows.length ? Math.round((Object.keys(W).reduce((a, k) => a + W[k] * (P[(map[k] || {}).status] || 0), 0) / tot) * 100) : null;
  const executed = rows.filter((r) => r.status !== 'skipped').length;
  const hist = [...d.data.history].reverse().map((h) => ({ t: fmtDateTime(h.at).slice(0, 14), ok: h.ok, warning: h.warning, problem: h.problem, skipped: h.skipped }));
  return <>
    <div className="page-head"><h1>Santé du système</h1><Btn busy={busy} onClick={launch}>Lancer les contrôles</Btn></div>
    <div className="grid-2">
      <Card title="Note globale">{score == null ? <p className="muted">Aucun contrôle exécuté pour l’instant.</p> : <div className="row"><Gauge value={score} label="sur 100" /><div><p><strong>{executed}</strong> contrôle(s) exécuté(s) sur {Object.keys(W).length}.</p>{executed < Object.keys(W).length && <p className="muted">Les contrôles non effectués comptent 0 : la note ne peut pas atteindre 100 tant qu’ils ne sont pas exécutés.</p>}<p className="muted">Dernière vérification : {rows[0] ? fmtDateTime(rows[0].created_at) : '—'}</p></div></div>}
        <details><summary>Méthode de calcul</summary><p className="muted">Note = Σ(poids × points) ÷ Σ(poids), points : normal 1 ; avertissement 0,5 ; problème, indisponible ou non effectué 0.</p><ul className="log">{(last ? last.checks : Object.keys(W).map((k) => ({ key: k, weight: W[k] }))).map((c) => <li key={c.key}>{COMP[c.key]} — poids {c.weight}{c.description ? ' — ' + c.description : ''}</li>)}</ul></details></Card>
      <Card title="Historique (7 jours)"><LineChart bars data={hist} series={[{ key: 'ok', label: 'Normal', color: '#16A34A' }, { key: 'warning', label: 'Avertissement', color: '#D97706' }, { key: 'problem', label: 'Problème', color: '#DC2626' }, { key: 'skipped', label: 'Non effectué', color: '#9AA6BD' }]} /></Card>
    </div>
    <Card title="État des services"><DataTable search={false} rows={Object.keys(W).map((k) => ({ id: k, component: k, ...(map[k] || { status: null }) }))} columns={[{ key: 'component', label: 'Service', render: (r) => COMP[r.component] }, { key: 'status', label: 'Statut', render: (r) => (r.status ? <Badge tone={HS[r.status][1]}>{HS[r.status][0]}</Badge> : <Badge>jamais contrôlé</Badge>) }, { key: 'latency_ms', label: 'Temps de réponse', render: (r) => (r.latency_ms != null ? r.latency_ms + ' ms' : '—') }, { key: 'detail', label: 'Détail' }, { key: 'created_at', label: 'Vérifié', render: (r) => fmtDateTime(r.created_at) }]} /></Card>
    <Card title="Tâches automatiques (quotidiennes)"><DataTable search={false} rows={d.data.crons} columns={[{ key: 'created_at', label: 'Exécution', render: (c) => fmtDateTime(c.created_at) }, { key: 'job', label: 'Tâche' }, { key: 'ok', label: 'Résultat', render: (c) => (c.ok ? <Badge tone="green">réussie</Badge> : <Badge tone="red">échec</Badge>) }, { key: 'detail', label: 'Détail', render: (c) => <small>{JSON.stringify(c.detail)}</small> }]} empty="Aucune exécution enregistrée (la tâche quotidienne tourne à 05:17 UTC une fois CRON_SECRET configuré)." /></Card>
  </>;
}

/* ---------------- Sécurité ---------------- */
export function Security({ owner }) {
  const d = useLoad(() => rpc('admin_security'), []); const [cfg, setCfg] = useState(null); const [email, setEmail] = useState(''); const [role, setRole] = useState('support'); const [busy, run] = useAction();
  useEffect(() => { apiGet('admin/config-status').then((j) => setCfg(j.status)).catch(() => setCfg(false)); }, []);
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const s = d.data; const yes = (v) => (v ? <Badge tone="green">configuré</Badge> : <Badge tone="amber">non configuré</Badge>);
  return <>
    <div className="page-head"><h1>Sécurité</h1></div>
    <div className="stats-row compact"><Kpi label="Administrateurs" value={s.admins.length} /><Kpi label="Comptes non confirmés" value={fmtN(s.unconfirmed)} /><Kpi label="Événements de sécurité" value={s.security_events.length} /></div>
    <div className="grid-2">
      <Card title="Comptes administrateurs et rôles"><DataTable search={false} rows={s.admins} columns={[{ key: 'email', label: 'Compte' }, { key: 'role', label: 'Rôle', render: (a) => ({ owner: 'Propriétaire', admin: 'Administrateur', support: 'Support' }[a.role]) }, { key: 'since', label: 'Depuis', render: (a) => fmtDate(a.since) }, { key: 'last_sign_in_at', label: 'Dernière connexion', render: (a) => fmtDateTime(a.last_sign_in_at) }]} />
        {owner ? <div className="form-row"><Field label="E-mail du compte"><Input value={email} onChange={(e) => setEmail(e.target.value)} /></Field><Field label="Rôle"><Select value={role} onChange={(e) => setRole(e.target.value)} options={[{ value: 'support', label: 'Support' }, { value: 'admin', label: 'Administrateur' }, { value: 'owner', label: 'Propriétaire' }, { value: '', label: 'Retirer l’accès' }]} /></Field><Btn busy={busy} disabled={!email} onClick={() => confirmTyped('Modifier les droits de ' + email + ' ?') && run(async () => { await rpc('admin_set_platform_role', { p_email: email, p_role: role || null }); setEmail(''); d.reload(); }, 'Rôle mis à jour.')}>Appliquer</Btn></div> : <p className="muted">Seul le propriétaire gère les rôles.</p>}
        <details><summary>Permissions par rôle</summary><ul className="log"><li><strong>Support</strong> : lecture de toute l’administration.</li><li><strong>Administrateur</strong> : + suspendre/réactiver, offrir un abonnement, thèmes, sections, mail collectif, fonctionnalités.</li><li><strong>Propriétaire</strong> : + rôles, formules, paramètres avancés, accès privé TerangaResto.</li></ul></details></Card>
      <Card title="Intégrations (aucune valeur secrète n’est affichée)">{cfg === null ? <Loading /> : cfg === false ? <p className="muted">État indisponible.</p> : <dl className="dl"><dt>Environnement</dt><dd>{cfg.environment}</dd><dt>Base et authentification</dt><dd>{yes(cfg.supabase)}</dd><dt>Paiements PayTech</dt><dd>{yes(cfg.paytech)} {cfg.paytech && <small>({cfg.paytech_env})</small>}</dd><dt>E-mails</dt><dd>{yes(cfg.emails)}</dd><dt>Confirmations d’e-mails</dt><dd>{yes(cfg.email_webhook)}</dd><dt>Domaines (Vercel)</dt><dd>{yes(cfg.vercel_domains)}</dd><dt>Tâche quotidienne</dt><dd>{yes(cfg.cron)}</dd><dt>Accès privé TerangaResto</dt><dd>{yes(cfg.owner_sso)}</dd><dt>Sel de fréquentation</dt><dd>{yes(cfg.track_salt)}</dd></dl>}</Card>
    </div>
    <div className="grid-2">
      <Card title="Connexions récentes"><DataTable search={false} pageSize={10} rows={s.recent_sign_ins} columns={[{ key: 'email', label: 'Compte' }, { key: 'at', label: 'Date', render: (r) => fmtDateTime(r.at) }]} /><p className="muted">Les tentatives échouées et les sessions détaillées sont tenues par Supabase Auth (journal d’authentification du projet).</p></Card>
      <Card title="Événements de sécurité et d’administration"><DataTable search={false} pageSize={10} rows={s.security_events} columns={[{ key: 'at', label: 'Date', render: (r) => fmtDateTime(r.at) }, { key: 'action', label: 'Action', render: (r) => <code>{r.action}</code> }, { key: 'detail', label: 'Détail', render: (r) => <small>{JSON.stringify(r.detail).slice(0, 140)}</small> }]} /></Card>
    </div>
  </>;
}

/* ---------------- Paramètres avancés ---------------- */
const GROUPS = [
  ['general', 'Généraux', [['platform_name', 'Nom de la plateforme', 'text'], ['support_email', 'E-mail du support', 'text'], ['support_whatsapp', 'WhatsApp du support', 'text']]],
  ['trial', 'Essai gratuit', [['plan', 'Formule d’essai', 'plan'], ['days', 'Durée (jours)', 'number']]],
  ['subscriptions', 'Abonnements', [['grace_days', 'Délai de grâce après échéance (jours)', 'number']]],
  ['maintenance', 'Maintenance et publication', [['publishing_paused', 'Suspendre toutes les publications', 'bool'], ['message', 'Message de maintenance', 'text']]],
  ['publication', 'Publication', [['default_noindex', 'Nouveaux sites masqués des moteurs de recherche', 'bool']]],
  ['emails', 'E-mails', [['from_name', 'Nom de l’expéditeur', 'text'], ['batch_size', 'Taille des lots d’envoi', 'number']]],
  ['notifications', 'Notifications', [['admin_email_alerts', 'Recevoir les alertes critiques par e-mail', 'bool']]],
];
export function Settings({ owner }) {
  const d = useLoad(async () => ({ s: await q(sb.from('platform_settings').select('*')), f: await q(sb.from('feature_flags').select('*').order('key')), plans: await q(sb.from('plans').select('id, name')) }), []);
  const [busy, run] = useAction(); const [draft, setDraft] = useState({});
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const val = (g) => ({ ...((d.data.s.find((x) => x.key === g) || {}).value || {}), ...(draft[g] || {}) });
  const save = (g, label) => { if (!confirmTyped('Enregistrer les paramètres « ' + label + ' » ? La modification est journalisée.')) return; run(async () => { await q(sb.from('platform_settings').upsert({ key: g, value: val(g), updated_at: new Date().toISOString() })); setDraft({ ...draft, [g]: undefined }); d.reload(); }, 'Paramètres enregistrés.'); };
  return <>
    <div className="page-head"><h1>Paramètres avancés</h1></div>
    {!owner && <div className="alert alert-info">Lecture seule : seul le propriétaire modifie les paramètres de la plateforme.</div>}
    <p className="muted">Chaque enregistrement demande une confirmation et est inscrit au journal (valeur avant / après). Formules et limites : menu Formules. Thèmes : Laboratoire de thèmes. Secrets (clés PayTech, e-mail, Vercel) : variables d’environnement du serveur, jamais affichées ici.</p>
    <div className="grid-2">{GROUPS.map(([g, label, fields]) => { const v = val(g); return <Card key={g} title={label}>{fields.map(([k, l, type]) => type === 'bool' ? <label key={k} className="check"><input type="checkbox" disabled={!owner} checked={!!v[k]} onChange={(e) => setDraft({ ...draft, [g]: { ...(draft[g] || {}), [k]: e.target.checked } })} /> {l}</label>
      : type === 'plan' ? <Field key={k} label={l}><Select disabled={!owner} value={v[k] || ''} onChange={(e) => setDraft({ ...draft, [g]: { ...(draft[g] || {}), [k]: e.target.value } })} options={[{ value: '', label: 'Aucun essai' }, ...d.data.plans.map((p) => ({ value: p.id, label: p.name }))]} /></Field>
      : <Field key={k} label={l}><Input disabled={!owner} type={type} value={v[k] ?? ''} onChange={(e) => setDraft({ ...draft, [g]: { ...(draft[g] || {}), [k]: type === 'number' ? +e.target.value : e.target.value } })} /></Field>)}
      {owner && <div className="row end"><Btn busy={busy} disabled={!draft[g]} onClick={() => save(g, label)}>Enregistrer</Btn></div>}</Card>; })}
      <Card title="Fonctionnalités activables">{d.data.f.map((f) => <label key={f.key} className="check"><input type="checkbox" checked={f.enabled} onChange={(e) => confirmTyped((e.target.checked ? 'Activer' : 'Désactiver') + ' « ' + f.description + ' » ?') && run(async () => { await q(sb.from('feature_flags').update({ enabled: e.target.checked, updated_at: new Date().toISOString() }).eq('key', f.key)); d.reload(); }, 'Fonctionnalité mise à jour.')} /> {f.description} <code>{f.key}</code></label>)}<p className="muted">Appliquées côté serveur : inscriptions, paiements, ajout de domaines personnalisés.</p></Card>
      <Card title="Domaines et stockage"><dl className="dl"><dt>Domaine racine</dt><dd>221.digital (sous-domaines gratuits)</dd><dt>Domaines personnalisés</dt><dd>à partir des formules qui l’incluent (menu Formules)</dd><dt>Stockage</dt><dd>compartiment « site-media », 10 Mo par fichier, quota par formule</dd></dl></Card>
    </div>
  </>;
}

/* ---------------- Journaux d'audit ---------------- */
export function Logs() {
  const [f, setF] = useState(''); const [s, setS] = useState(''); const [page, setPage] = useState(0); const size = 50;
  const d = useLoad(async () => { let r = sb.from('audit_log').select('*', { count: 'exact' }).order('at', { ascending: false }).range(page * size, page * size + size - 1); if (f) r = r.ilike('action', f + '%'); if (s) r = r.or(`action.ilike.%${s.replace(/[,()]/g, '')}%,target_id.ilike.%${s.replace(/[,()]/g, '')}%`); const { data, error, count } = await r; if (error) throw error; return { rows: data, count }; }, [f, s, page]);
  return <><div className="page-head"><h1>Journaux d’audit</h1></div>
    <div className="filters"><Select value={f} onChange={(e) => { setF(e.target.value); setPage(0); }} options={[{ value: '', label: 'Tout' }, { value: 'admin', label: 'Administration' }, { value: 'payment', label: 'Paiements' }, { value: 'site', label: 'Sites' }, { value: 'owner_sso', label: 'Accès privé' }, { value: 'account', label: 'Comptes' }]} /><Input placeholder="Rechercher une action ou un identifiant…" value={s} onChange={(e) => { setS(e.target.value); setPage(0); }} /></div>
    <ErrorBox error={d.error} retry={d.reload} />
    <Card>{d.loading && !d.data ? <Loading /> : d.data && <DataTable rows={d.data.rows} serverTotal={d.data.count} pageSize={size} page={page} onPage={setPage} columns={[{ key: 'at', label: 'Date', render: (l) => fmtDateTime(l.at), sortable: false }, { key: 'action', label: 'Action', render: (l) => <code>{l.action}</code>, sortable: false }, { key: 'target', label: 'Cible', render: (l) => <>{l.target_type} <small className="muted">{String(l.target_id || '').slice(0, 12)}</small></>, sortable: false }, { key: 'actor', label: 'Auteur', render: (l) => <small className="muted">{l.actor_id ? l.actor_id.slice(0, 8) : 'système'}</small>, sortable: false }, { key: 'detail', label: 'Détail', render: (l) => <small>{JSON.stringify(l.detail).slice(0, 160)}</small>, sortable: false }]} />}</Card></>;
}
