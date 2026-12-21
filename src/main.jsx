import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { Ctx } from './lib/app';
import { boot, sb, rpc, q, errText } from './lib/sb';
import { useRoute, go } from './lib/router';
import { ToastProvider, Loading } from './ui/kit';
import { AuthPage } from './pages/Auth';
import { Dashboard } from './pages/Dashboard';
import { NewSite } from './pages/NewSite';
import { Editor } from './pages/Editor';
import { MediaPage } from './pages/Media';
import { DomainsPage } from './pages/Domains';
import { BillingPage } from './pages/Billing';
import { AccountPage } from './pages/Account';
import { AdminApp } from './admin/Admin';

// Environnement de test : l'adresse d'administration ouvre directement l'administration (l'accès reste soumis à la connexion et au rôle propriétaire vérifié côté serveur).
if (/^admin(-test)?\./.test(location.hostname) && !location.hash) history.replaceState(null, '', location.pathname + '#/admin');


function Shell({ app, children, route }) {
  const [open, setOpen] = useState(false);
  const p = route.parts[0] || '';
  const nav = [['', 'Tableau de bord'], ['sites/nouveau', 'Créer un site'], ['medias', 'Médias'], ['domaines', 'Domaines'], ['facturation', 'Abonnement et paiements'], ['compte', 'Mon compte']];
  return (
    <div className={'shell' + (open ? ' nav-open' : '')}>
      <aside className="side">
        <a className="logo" href="#/">221<span>Digital</span></a>
        <nav onClick={() => setOpen(false)}>
          {nav.map(([h, l]) => <a key={h} href={'#/' + h} className={(h === '' ? p === '' : route.path.startsWith('/' + h.split('/')[0])) ? 'on' : ''}>{l}</a>)}
          {app.platformRole && <a href="#/admin" className={p === 'admin' ? 'on admin-link' : 'admin-link'}>Administration</a>}
        </nav>
        <div className="side-foot"><span className="who">{app.user.email}</span><span className="ws">{app.workspace && app.workspace.name}</span></div>
      </aside>
      <div className="main">
        <header className="top"><button className="icon-btn burger" onClick={() => setOpen(!open)} aria-label="Menu">☰</button><div className="grow" /><button className="btn btn-ghost sm" onClick={() => sb.auth.signOut()}>Se déconnecter</button></header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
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
  else if (a === 'sites' && b) return <Ctx.Provider value={app}><Editor siteId={b} tab={c || 'contenu'} route={route} /></Ctx.Provider>;
  else if (a === 'medias') page = <MediaPage />;
  else if (a === 'domaines') page = <DomainsPage />;
  else if (a === 'facturation') page = <BillingPage route={route} />;
  else if (a === 'compte') page = <AccountPage route={route} />;
  else page = <Dashboard />;
  return <Ctx.Provider value={app}><Shell app={app} route={route}>{app.workspace && app.workspace.status === 'suspended' && <div className="alert alert-error">Votre espace est suspendu{app.workspace.suspended_reason ? ' : ' + app.workspace.suspended_reason : ''}. Contactez le support 221 Digital.</div>}{page}</Shell></Ctx.Provider>;
}

createRoot(document.getElementById('root')).render(<ToastProvider><App /></ToastProvider>);
