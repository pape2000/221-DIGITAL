import { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';

/* Coque commune au gestionnaire client et à l'administration (organisation reprise de TerangaResto) :
   menu latéral à icônes (marque en haut, mention d'accès en bas), en-tête de page avec surtitre,
   titre, sous-titre et outils à droite. Chaque espace garde ses propres permissions. */
export function Shell({ variant, sub, home, nav, head, tools, topbar, banner, foot, children }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { const f = () => setOpen(false); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return (
    <div className={'shell ' + variant + (open ? ' nav-open' : '')}>
      <aside className="side" aria-label="Navigation principale">
        <a className="brand" href={home}>
          <span className="brand-mark" aria-hidden="true">221</span>
          <span className="brand-text"><strong>221 Digital</strong><small>{sub}</small></span>
        </a>
        <nav className="side-nav">
          {nav.map((i) => i.sep
            ? <span key={i.key} className="nav-sep" />
            : <a key={i.key} href={i.href} className={'nav-item' + (i.on ? ' on' : '')} aria-current={i.on ? 'page' : undefined}>
                <span className="nav-ic"><i.icon size={18} strokeWidth={1.75} /></span>
                <span className="nav-label">{i.label}</span>
                {i.count > 0 && <b className="count">{i.count > 99 ? '99+' : i.count}</b>}
              </a>)}
        </nav>
        <div className="side-foot">{foot}</div>
      </aside>
      {open && <button className="side-backdrop" aria-label="Fermer le menu" onClick={() => setOpen(false)} />}
      <div className="main">
        {topbar && topbar(() => setOpen(!open))}
        {banner}
        <main className="content">
          {head && <header className="page-header">
            <div className="ph-text">
              {!topbar && <button className="btn btn-light sm menu-btn" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? <X size={16} /> : <Menu size={16} />}<span>Menu</span></button>}
              {head.kicker && <p className="kicker">{head.kicker}</p>}
              <h1 className="ph-title">{head.title}</h1>
              {head.sub && <p className="ph-sub">{head.sub}</p>}
            </div>
            {tools && <div className="ph-tools">{tools}</div>}
          </header>}
          {children}
        </main>
      </div>
    </div>
  );
}

/* Petit bouton rond à icône (en-tête du gestionnaire) avec pastille de compteur */
export const RoundBtn = ({ icon: Icon, label, count, href, onClick }) => {
  const inner = <><Icon size={18} strokeWidth={1.75} />{count > 0 && <b className="dot-count">{count > 9 ? '9+' : count}</b>}</>;
  return href ? <a className="round-btn" href={href} aria-label={label} title={label}>{inner}</a>
    : <button className="round-btn" onClick={onClick} aria-label={label} title={label}>{inner}</button>;
};
