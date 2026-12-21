import { useState } from 'react';
import { sb, errText } from '../lib/sb';
import { Btn, Field, Input } from '../ui/kit';

export function AuthPage({ mode: initial, plan }) {
  const [mode, setMode] = useState(initial);
  const [f, setF] = useState({ email: '', password: '', full_name: '', company: '' });
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      if (mode === 'login') {
        const { error } = await sb.auth.signInWithPassword({ email: f.email.trim(), password: f.password }); if (error) throw error;
      } else if (mode === 'signup') {
        if (f.password.length < 8) throw new Error('Mot de passe trop court (8 caractères minimum).');
        const { data, error } = await sb.auth.signUp({ email: f.email.trim(), password: f.password, options: { data: { full_name: f.full_name.trim(), company: f.company.trim() }, emailRedirectTo: location.origin + '/app/' + (plan ? '#/facturation?formule=' + encodeURIComponent(plan) : '') } });
        if (error) throw error;
        if (!data.session) setMsg({ ok: true, text: 'Compte créé. Ouvrez le lien reçu par e-mail pour confirmer votre adresse, puis connectez-vous.' });
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(f.email.trim(), { redirectTo: location.origin + '/app/' }); if (error) throw error;
        setMsg({ ok: true, text: 'Si un compte existe pour cette adresse, un lien de réinitialisation vient d’être envoyé.' });
      }
    } catch (err) { setMsg({ ok: false, text: errText(err) }); } finally { setBusy(false); }
  };
  return (
    <div className="auth">
      <div className="auth-side"><a className="logo light" href="/">221<span>Digital</span></a><h1>Créez le site de votre activité, sans écrire une ligne de code.</h1><p>Choisissez un thème, personnalisez vos textes, vos couleurs et vos images, puis publiez en un clic.</p></div>
      <form className="auth-box" onSubmit={submit}>
        <h2>{mode === 'login' ? 'Connexion' : mode === 'signup' ? 'Créer mon compte' : 'Mot de passe oublié'}</h2>
        {mode === 'signup' && <><Field label="Nom complet"><Input value={f.full_name} onChange={set('full_name')} required autoComplete="name" /></Field><Field label="Entreprise (facultatif)"><Input value={f.company} onChange={set('company')} autoComplete="organization" /></Field></>}
        <Field label="Adresse e-mail"><Input type="email" value={f.email} onChange={set('email')} required autoComplete="email" /></Field>
        {mode !== 'reset' && <Field label="Mot de passe" hint={mode === 'signup' ? '8 caractères minimum' : null}><Input type="password" value={f.password} onChange={set('password')} required minLength={mode === 'signup' ? 8 : undefined} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} /></Field>}
        {msg && <div className={'alert ' + (msg.ok ? 'alert-ok' : 'alert-error')}>{msg.text}</div>}
        <Btn busy={busy} type="submit">{mode === 'login' ? 'Se connecter' : mode === 'signup' ? 'Créer mon compte — essai gratuit' : 'Envoyer le lien'}</Btn>
        <div className="auth-links">
          {mode !== 'login' && <button type="button" className="link" onClick={() => setMode('login')}>J’ai déjà un compte</button>}
          {mode !== 'signup' && <button type="button" className="link" onClick={() => setMode('signup')}>Créer un compte</button>}
          {mode === 'login' && <button type="button" className="link" onClick={() => setMode('reset')}>Mot de passe oublié ?</button>}
        </div>
      </form>
    </div>
  );
}
