import { useState } from 'react';
import { useApp } from '../lib/app';
import { sb, q } from '../lib/sb';
import { Card, Btn, Field, Input, useAction, useLoad, Loading } from '../ui/kit';

export function AccountPage({ route }) {
  const app = useApp(); const [busy, run] = useAction();
  const prof = useLoad(() => q(sb.from('profiles').select('*').eq('id', app.user.id).single()), [app.user.id]);
  const [p, setP] = useState(null); const [ws, setWs] = useState(app.workspace.name); const [pw, setPw] = useState('');
  if (prof.loading) return <Loading />;
  const v = p || prof.data || { full_name: '', phone: '' };
  return <>
    <div className="page-head"><h1>Mon compte</h1></div>
    {route.query.get('nouveau-mot-de-passe') && <div className="alert alert-info">Choisissez votre nouveau mot de passe ci-dessous.</div>}
    <Card title="Profil"><Field label="Nom complet"><Input value={v.full_name} maxLength={120} onChange={(e) => setP({ ...v, full_name: e.target.value })} /></Field><Field label="Téléphone"><Input value={v.phone} maxLength={40} onChange={(e) => setP({ ...v, phone: e.target.value })} /></Field><Field label="Adresse e-mail"><Input value={app.user.email} disabled /></Field>
      <div className="row end"><Btn busy={busy} onClick={() => run(() => q(sb.from('profiles').update({ full_name: v.full_name, phone: v.phone }).eq('id', app.user.id)), 'Profil enregistré.')}>Enregistrer</Btn></div></Card>
    {(app.role === 'owner' || app.role === 'admin') && <Card title="Espace client"><Field label="Nom de l’espace (entreprise)"><Input value={ws} maxLength={120} onChange={(e) => setWs(e.target.value)} /></Field><div className="row end"><Btn busy={busy} onClick={() => run(async () => { await q(sb.from('workspaces').update({ name: ws }).eq('id', app.workspace.id)); await app.refresh(); }, 'Enregistré.')}>Enregistrer</Btn></div></Card>}
    <Card title="Mot de passe"><Field label="Nouveau mot de passe" hint="8 caractères minimum"><Input type="password" value={pw} minLength={8} autoComplete="new-password" onChange={(e) => setPw(e.target.value)} /></Field><div className="row end"><Btn busy={busy} disabled={pw.length < 8} onClick={() => run(async () => { const { error } = await sb.auth.updateUser({ password: pw }); if (error) throw error; setPw(''); }, 'Mot de passe modifié.')}>Modifier</Btn></div></Card>
    <Card title="Sessions"><p className="muted">Déconnecte cet appareil et tous les autres appareils connectés à votre compte.</p><Btn kind="ghost" onClick={() => sb.auth.signOut({ scope: 'global' })}>Se déconnecter partout</Btn></Card>
  </>;
}
