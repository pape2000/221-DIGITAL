import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { Ctx } from './lib/app';
import { boot, sb, rpc, q, errText } from './lib/sb';
import { useRoute, go } from './lib/router';
import { ToastProvider, Loading, useLoad } from './ui/kit';
import { Shell, RoundBtn } from './ui/shell';
import { LayoutGrid, AppWindow, Palette, Image as ImageIcon, Globe, CreditCard, Bell, Settings, ShieldCheck, Plus, LogOut, Menu as MenuIcon, CheckCircle2, AlertTriangle } from 'lucide-react';
import { AuthPage } from './pages/Auth';
import { Dashboard, SitesPage, NotificationsPage } from './pages/Dashboard';
import { NewSite } from './pages/NewSite';
import { Editor } from './pages/Editor';
import { MediaPage } from './pages/Media';
import { DomainsPage } from './pages/Domains';
import { BillingPage } from './pages/Billing';
import { AccountPage } from './pages/Account';
import { AdminApp } from './admin/Admin';

// Environnement de test : l'adresse d'administration ouvre directement l'administration (l'accès reste soumis à la connexion et au rôle propriétaire vérifié côté serveur).
if (/^admin(-test)?\./.test(location.hostname) && !location.hash) history.replaceState(null, '', location.pathname + '#/admin');


const CLIENT_NAV = [
  ['', 'Vue d’ensemble', LayoutGrid], ['sites', 'Mes sites', AppWindow], ['sites/nouveau', 'Thèmes et création', Palette],
  ['medias', 'Médias', ImageIcon], ['domaines', 'Domaines', Globe], ['facturation', 'Abonnement et paiements', CreditCard],
  ['notifications', 'Notifications', Bell], ['compte', 'Paramètres du compte', Settings],
];
const CLIENT_HEAD = {
  '': (ws) => ['Vue d’ensemble', 'Suivez l’activité de ' + ws + ' en un coup d’œil.'],
  sites: () => ['Mes sites', 'Tous vos sites, leur statut et leur dernière publication.'],
  'sites/nouveau': () => ['Thèmes et création', 'Choisissez un thème : textes, images, couleurs et pages se personnalisent ensuite.'],
  medias: () => ['Médias', 'Les images de vos sites, optimisées automatiquement.'],
  domaines: () => ['Domaines', 'Votre adresse gratuite en .221.digital et vos domaines personnalisés.'],
  facturation: () => ['Abonnement et paiements', 'Formule, échéance, paiements et factures.'],
  notifications: () => ['Notifications', 'Les informations importantes concernant votre espace.'],
  compte: () => ['Paramètres du compte', 'Profil, mot de passe et sécurité.'],
};
const daysLeft = (d) => Math.max(0, Math.ceil((new Date(d) - Date.now()) / 86400000));

function SubscriptionBanner({ app, ov }) {
  const w = app.workspace;
  if (w.status === 'suspended') return <div className="status-banner bad"><AlertTriangle size={16} />Votre espace est suspendu{w.suspended_reason ? ' : ' + w.suspended_reason : ''}. Contactez le support 221 Digital.</div>;
  if (!ov) return null;
  const s = ov.subscription; const plan = ov.plan && ov.plan.id ? ov.plan : null;
  if (!s || !plan) return <div className="status-banner bad"><AlertTriangle size={16} />Aucun abonnement actif : vos sites ne sont pas visibles en ligne. <a href="#/facturation">Choisir une formule</a></div>;
  const n = daysLeft(s.current_period_end); const j = n + (n > 1 ? ' jours' : ' jour');
  if (s.status === 'active') return <div className={'status-banner ' + (n <= 3 ? 'warn' : 'ok')}><CheckCircle2 size={16} />Abonnement actif — Formule {plan.name}. Accès valide encore {j}.{n <= 7 && <a href="#/facturation">Renouveler</a>}</div>;
  if (s.status === 'trialing') return <div className={'status-banner ' + (n <= 3 ? 'warn' : 'ok')}><CheckCircle2 size={16} />Essai gratuit — Formule {plan.name}. Accès valide encore {j}.<a href="#/facturation">Choisir ma formule</a></div>;
  if (s.status === 'past_due') return <div className="status-banner warn"><AlertTriangle size={16} />Paiement en attente — Formule {plan.name}. Vos sites restent en ligne pendant le délai de grâce.<a href="#/facturation">Régler maintenant</a></div>;
  return <div className="status-banner bad"><AlertTriangle size={16} />Abonnement expiré : vos sites ne sont plus visibles en ligne.<a href="#/facturation">Renouveler</a></div>;
}

function ClientShell({ app, route, children }) {
  const key = route.parts[0] === 'sites' && route.parts[1] === 'nouveau' ? 'sites/nouveau' : (route.parts[0] || '');
  const ov = useLoad(() => rpc('workspace_overview', { p_workspace: app.workspace.id }), [app.workspace.id, route.path]);
  const unread = useLoad(() => q(sb.from('notifications').select('id').eq('workspace_id', app.workspace.id).is('read_at', null)), [app.workspace.id, route.path]);
  const o = ov.data; const plan = o && o.plan && o.plan.id ? o.plan : null;
  const n = unread.data ? unread.data.length : 0;
  const full = app.user.user_metadata && app.user.user_metadata.full_name;
  const [title, sub] = (CLIENT_HEAD[key] || CLIENT_HEAD[''])(app.workspace.name);
  const nav = CLIENT_NAV.map(([k, label, icon]) => ({ key: k || 'home', href: '#/' + k, label, icon, on: key === k, count: k === 'notifications' ? n : 0 }));
  if (app.platformRole) nav.push({ key: 'sep', sep: true }, { key: 'admin', href: '#/admin', label: 'Administration 221 Digital', icon: ShieldCheck });
  return <Shell variant="client" sub="Espace client" home="#/" nav={nav} head={{ title, sub }}
    topbar={(toggle) => <header className="topbar">
      <button className="round-btn burger" onClick={toggle} aria-label="Menu"><MenuIcon size={18} /></button>
      <div className="tb-id"><small>Espace privé client</small>
        <div className="tb-line"><strong>{app.workspace.name}</strong>{plan && <span className="plan-pill">Formule {plan.name}</span>}{full && <span className="tb-user">{full}</span>}</div></div>
      <div className="grow" />
      <a className="btn btn-accent" href="#/sites/nouveau"><Plus size={16} strokeWidth={2.2} />Site</a>
      <RoundBtn icon={Bell} label="Notifications" count={n} href="#/notifications" />
      <RoundBtn icon={Settings} label="Paramètres du compte" href="#/compte" />
      <RoundBtn icon={LogOut} label="Se déconnecter" onClick={() => sb.auth.signOut()} />
    </header>}
    banner={<SubscriptionBanner app={app} ov={o} />}
    foot={<><span className="foot-line"><i className="dot-ok" />Connexion sécurisée</span><span className="foot-who">{app.user.email}</span></>}>
    {children}
  </Shell>;
}

function App() {
  const route = useRoute();
  const [state, setState] = useState({ phase: 'boot' });
  const load = async (session) => {
    if (!session) return setState({ phase: 'anon' });
    try {
      const user = session.user;
      const members = await q(sb.from('workspace_members').select('role, workspace:workspaces(id, name, status, suspended_reason)').eq('user_id', user.id));
      const pa = await q(sb.from('platform_admins').select('role').eq('user_id', user.id));
      const m = members[0];
      setState({ phase: 'in', user, workspace: m ? m.workspace : null, role: m ? m.role : null, platformRole: pa[0] ? pa[0].role : null });
    } catch (e) { setState({ phase: 'error', error: errText(e) }); }
  };
  useEffect(() => {
    let unsub = () => {};
    boot().then(async () => {
      const { data } = await sb.auth.getSession(); await load(data.session);
      const s = sb.auth.onAuthStateChange((ev, session) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT' || ev === 'USER_UPDATED') load(session); if (ev === 'PASSWORD_RECOVERY') go('/compte?nouveau-mot-de-passe=1'); });
      unsub = () => s.data.subscription.unsubscribe();
    }).catch((e) => setState({ phase: 'error', error: errText(e) }));
    return () => unsub();
  }, []);

  if (state.phase === 'boot') return <Loading label="Ouverture de votre espace…" />;
  if (state.phase === 'error') return <div className="center-page"><div className="alert alert-error">{state.error}</div></div>;
  if (state.phase === 'anon') return <AuthPage mode={route.parts[0] === 'inscription' ? 'signup' : route.parts[0] === 'mot-de-passe' ? 'reset' : 'login'} plan={route.query.get('formule')} />;
  const app = { ...state, refresh: async () => load((await sb.auth.getSession()).data.session) };
  const [a, b, c] = route.parts;
  let page;
  if (a === 'admin') {
    if (!app.platformRole) page = <div className="alert alert-error">Accès réservé à l’administration de la plateforme.</div>;
    else return <Ctx.Provider value={app}><AdminApp route={route} /></Ctx.Provider>;
  } else if (!app.workspace) page = <div className="alert alert-error">Aucun espace client n’est associé à ce compte.</div>;
  else if (a === 'sites' && b === 'nouveau') page = <NewSite />;
  else if (a === 'sites' && !b) page = <SitesPage />;
  else if (a === 'notifications') page = <NotificationsPage />;
  else if (a === 'sites' && b) return <Ctx.Provider value={app}><Editor siteId={b} tab={c || 'contenu'} route={route} /></Ctx.Provider>;
  else if (a === 'medias') page = <MediaPage />;
  else if (a === 'domaines') page = <DomainsPage />;
  else if (a === 'facturation') page = <BillingPage route={route} />;
  else if (a === 'compte') page = <AccountPage route={route} />;
  else page = <Dashboard />;
  if (!app.workspace) return <Ctx.Provider value={app}><div className="center-page">{page}</div></Ctx.Provider>;
  return <Ctx.Provider value={app}><ClientShell app={app} route={route}>{page}</ClientShell></Ctx.Provider>;
}

createRoot(document.getElementById('root')).render(<ToastProvider><App /></ToastProvider>);
