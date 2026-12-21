import { useState } from 'react';
import { useApp } from '../lib/app';
import { sb, api } from '../lib/sb';
import { useLoad } from '../ui/kit';
import { Shell } from '../ui/shell';
import { LayoutGrid, LineChart, AppWindow, BadgeCheck, CreditCard, Globe, Inbox, Bell, CalendarClock, Send, TrendingUp, ShieldCheck, Palette, Blocks, Gauge, SlidersHorizontal, HeartPulse, Tags, ScrollText, RefreshCw } from 'lucide-react';
import { q } from '../lib/sb';
import { Overview, Stats, Reports, ControlCenter } from './Pilotage';
import { SitesAdmin, ClientDetail, SubscriptionsAdmin, PaymentsAdmin, DomainsAdmin, ChannelsAdmin } from './Clients';
import { NotificationsAdmin, RemindersAdmin, MailAdmin } from './Comms';
import { ThemesLab, SectionsLab, Plans } from './Produit';
import { Health, Security, Settings, Logs } from './Plateforme';

/* Administration propriétaire de 221 Digital — séparée de l'espace client.
   Chaque écran lit des données réelles ; chaque action est revérifiée côté serveur (rôle plateforme). */
const MENU = [
  ['', 'Vue d’ensemble', LayoutGrid, 'Indicateurs réels de la plateforme : clients, sites, abonnements et revenus.'],
  ['statistiques', 'Statistiques et fréquentation', LineChart, 'Fréquentation des sites et activité par période, avec comparaison.'],
  ['sites', 'Sites et clients', AppWindow, 'Espaces clients, sites, formules, échéances et dernières activités.'],
  ['abonnements', 'Abonnements', BadgeCheck, 'Formules souscrites, statuts, échéances et renouvellements.'],
  ['paiements', 'Paiements', CreditCard, 'Revenus de 221 Digital, confirmés par le serveur uniquement.'],
  ['domaines', 'Domaines personnalisés', Globe, 'Sous-domaines et domaines des clients : vérification, registre et expiration.'],
  ['canaux', 'Canaux de contact', Inbox, 'Moyens de contact configurés par les clients sur leurs sites.'],
  ['notifications', 'Notifications', Bell, 'Alertes et événements importants de la plateforme.'],
  ['rappels', 'Rappels d’abonnement', CalendarClock, 'Rappels d’échéance planifiés, envoyés et preuves de distribution.'],
  ['mail', 'Mail collectif', Send, 'Messages groupés : segments, aperçu, file d’envoi et historique.'],
  ['rapports', 'Rapports et statistiques', TrendingUp, 'Synthèses par période et exports.'],
  ['securite', 'Sécurité et accès', ShieldCheck, 'Rôles d’administration, intégrations et événements de sécurité.'],
  ['themes', 'Laboratoire de thèmes', Palette, 'Créer, tester, publier et versionner les thèmes du catalogue.'],
  ['sections', 'Sections', Blocks, 'Bibliothèque de sections visuelles ou en code contrôlé, isolé.'],
  ['controle', 'Centre de contrôle', Gauge, 'Indicateurs stratégiques et techniques, chacun avec sa source.'],
  ['parametres', 'Paramètres avancés', SlidersHorizontal, 'Réglages de la plateforme, protégés et journalisés.'],
  ['sante', 'Santé du système', HeartPulse, 'État des services et note globale calculée sur des contrôles documentés.'],
  ['formules', 'Formules', Tags, 'Prix, limites et options de chaque formule.'],
  ['journaux', 'Journaux d’audit', ScrollText, 'Historique des actions sensibles et des connexions.'],
];

/* Accès privé vers l'administration TerangaResto : jeton à usage unique (60 s) remis par POST */
export async function openTerangaResto() {
  const r = await api('owner-sso/issue');
  const f = document.createElement('form'); f.method = 'POST'; f.action = r.action; f.style.display = 'none';
  const i = document.createElement('input'); i.type = 'hidden'; i.name = 'token'; i.value = r.token; f.appendChild(i);
  document.body.appendChild(f); f.submit();
}

export function AdminApp({ route }) {
  const app = useApp(); const sec = route.parts[1] || ''; const [key, setKey] = useState(0);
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
  const cur = sec === 'clients' ? null : MENU.find((m) => m[0] === sec);
  const head = sec === 'clients' ? { kicker: 'CONSOLE DE SUPERVISION', title: 'Fiche client', sub: 'Détail, historique et actions sur ce client.' }
    : { kicker: 'CONSOLE DE SUPERVISION', title: cur ? cur[1] : 'Page inconnue', sub: cur ? cur[3] : '' };
  const nav = MENU.map(([k, label, icon]) => ({ key: k || 'home', href: '#/admin' + (k ? '/' + k : ''), label, icon, on: sec === k || (k === 'sites' && sec === 'clients'), count: k === 'notifications' ? n : 0 }));
  return <Shell variant="admin" sub="Administration privée" home="#/admin" nav={nav} head={head}
    tools={<>
      <span className="identity-pill" title={app.user.email}>Session {{ owner: 'propriétaire', admin: 'administrateur', support: 'support' }[app.platformRole]} vérifiée</span>
      <button className="btn btn-light" onClick={() => { setKey((k) => k + 1); unread.reload(); }}><RefreshCw size={14} strokeWidth={2.2} />Actualiser</button>
      <a className="btn btn-light icon-only" href="#/admin/notifications" aria-label={'Notifications' + (n ? ' : ' + n + ' non lue(s)' : '')}><Bell size={16} />{n > 0 && <b className="dot-count">{n > 9 ? '9+' : n}</b>}</a>
      <a className="btn btn-light" href="#/">Espace client</a>
      <button className="btn btn-dark" onClick={() => sb.auth.signOut()}>Déconnexion</button>
    </>}
    foot={<span className="foot-line"><i className="dot-ok" />Accès privé · contrôle serveur</span>}>
    <div key={sec + ':' + key} className="page-anim">{page}</div>
  </Shell>;
}
