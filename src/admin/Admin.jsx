import { useState } from 'react';
import { useApp } from '../lib/app';
import { sb, api, CONFIG } from '../lib/sb';
import { useAction, useLoad } from '../ui/kit';
import { q } from '../lib/sb';
import { Overview, Stats, Reports, ControlCenter } from './Pilotage';
import { SitesAdmin, ClientDetail, SubscriptionsAdmin, PaymentsAdmin, DomainsAdmin, ChannelsAdmin } from './Clients';
import { NotificationsAdmin, RemindersAdmin, MailAdmin } from './Comms';
import { ThemesLab, SectionsLab, Plans } from './Produit';
import { Health, Security, Settings, Logs } from './Plateforme';

/* Administration propriétaire de 221 Digital — séparée de l'espace client.
   Chaque écran lit des données réelles ; chaque action est revérifiée côté serveur (rôle plateforme). */
const MENU = [
  ['Pilotage', [['', 'Vue d’ensemble'], ['controle', 'Centre de contrôle'], ['statistiques', 'Statistiques et fréquentation'], ['rapports', 'Rapports']]],
  ['Clients', [['sites', 'Sites et clients'], ['abonnements', 'Abonnements'], ['paiements', 'Paiements et revenus'], ['domaines', 'Domaines'], ['canaux', 'Canaux de contact']]],
  ['Communication', [['notifications', 'Notifications'], ['rappels', 'Rappels d’abonnement'], ['mail', 'Mail collectif']]],
  ['Produit', [['themes', 'Laboratoire de thèmes'], ['sections', 'Laboratoire de sections'], ['formules', 'Formules']]],
  ['Plateforme', [['sante', 'Santé du système'], ['securite', 'Sécurité'], ['parametres', 'Paramètres avancés'], ['journaux', 'Journaux']]],
];

/* Accès privé vers l'administration TerangaResto : jeton à usage unique (60 s) remis par POST */
export async function openTerangaResto() {
  const r = await api('owner-sso/issue');
  const f = document.createElement('form'); f.method = 'POST'; f.action = r.action; f.style.display = 'none';
  const i = document.createElement('input'); i.type = 'hidden'; i.name = 'token'; i.value = r.token; f.appendChild(i);
  document.body.appendChild(f); f.submit();
}

export function AdminApp({ route }) {
  const app = useApp(); const sec = route.parts[1] || ''; const [busy, run] = useAction(); const [menu, setMenu] = useState(false);
  const owner = app.platformRole === 'owner';
  const unread = useLoad(() => q(sb.from('admin_notifications').select('id').eq('status', 'new')), [sec]);
  let page;
  switch (sec) {
    case '': page = <Overview />; break;
    case 'controle': page = <ControlCenter />; break;
    case 'statistiques': page = <Stats route={route} />; break;
    case 'rapports': page = <Reports />; break;
    case 'sites': page = <SitesAdmin route={route} key={route.query.toString()} />; break;
    case 'clients': page = route.parts[2] ? <ClientDetail id={route.parts[2]} /> : <SitesAdmin route={route} />; break;
    case 'abonnements': page = <SubscriptionsAdmin route={route} key={route.query.toString()} />; break;
    case 'paiements': page = <PaymentsAdmin route={route} key={route.query.toString()} />; break;
    case 'domaines': page = <DomainsAdmin />; break;
    case 'canaux': page = <ChannelsAdmin />; break;
    case 'notifications': page = <NotificationsAdmin />; break;
    case 'rappels': page = <RemindersAdmin />; break;
    case 'mail': page = <MailAdmin />; break;
    case 'themes': page = <ThemesLab />; break;
    case 'sections': page = <SectionsLab />; break;
    case 'formules': page = <Plans owner={owner} />; break;
    case 'sante': page = <Health />; break;
    case 'securite': page = <Security owner={owner} />; break;
    case 'parametres': page = <Settings owner={owner} />; break;
    case 'journaux': page = <Logs />; break;
    default: page = <div className="alert alert-error">Page inconnue.</div>;
  }
  const n = unread.data ? unread.data.length : 0;
  return <div className={'shell admin' + (menu ? ' nav-open' : '')}>
    <aside className="side">
      <a className="logo" href="#/admin">221<span>Admin</span></a>
      <nav onClick={() => setMenu(false)}>{MENU.map(([g, items]) => <div key={g} className="nav-group"><span className="nav-title">{g}</span>{items.map(([k, l]) => <a key={k} href={'#/admin' + (k ? '/' + k : '')} className={sec === k || (k === 'sites' && sec === 'clients') ? 'on' : ''}>{l}{k === 'notifications' && n > 0 && <b className="count">{n}</b>}</a>)}</div>)}</nav>
      <div className="side-foot">
        {owner && <details className="private-access"><summary>Accès privé ▾</summary>{CONFIG.terangarestoAdmin ? <button className="link" disabled={busy} onClick={() => run(openTerangaResto)}>Administration TerangaResto</button> : <small>Accès TerangaResto non configuré dans cet environnement.</small>}</details>}
        <a className="link" href="#/">← Mon espace client</a><span className="who">{app.user.email} · {{ owner: 'propriétaire', admin: 'administrateur', support: 'support' }[app.platformRole]}</span>
      </div>
    </aside>
    <div className="main"><header className="top"><button className="icon-btn burger" onClick={() => setMenu(!menu)} aria-label="Menu">☰</button><div className="grow" /><a className="btn btn-ghost sm" href="#/admin/notifications">Notifications{n ? ' (' + n + ')' : ''}</a><button className="btn btn-ghost sm" onClick={() => sb.auth.signOut()}>Se déconnecter</button></header>
      <main className="content wide">{page}</main></div>
  </div>;
}
