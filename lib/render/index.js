/* 221 DIGITAL — moteur de rendu des sites clients (serveur ET éditeur).
   Entrée : un instantané { site, theme, pages } (publication ou aperçu).
   Sortie : une page HTML complète, sans script, sûre par construction :
   tout texte est échappé, toute URL est filtrée, aucun HTML client n'est interprété.
   La personnalisation du client (site.settings) surcharge les jetons du thème sans les modifier. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Render221 = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- Catalogue des types de sections (partagé avec l'éditeur) ---------------- */
  const SECTION_TYPES = {
    hero:         { label: 'Bandeau d’accueil', fields: ['eyebrow', 'title', 'subtitle', 'image', 'buttons'], items: null },
    about:        { label: 'À propos', fields: ['eyebrow', 'title', 'text', 'image', 'buttons'], items: { label: 'Points clés', fields: ['title'], max: 8 } },
    services:     { label: 'Services', fields: ['eyebrow', 'title', 'subtitle', 'columns'], items: { label: 'Services', fields: ['icon', 'title', 'text', 'url'], max: 12 } },
    advantages:   { label: 'Avantages', fields: ['eyebrow', 'title', 'subtitle'], items: { label: 'Avantages', fields: ['title', 'text'], max: 10 } },
    stats:        { label: 'Chiffres clés', fields: ['eyebrow', 'title', 'columns'], items: { label: 'Chiffres', fields: ['value', 'label'], max: 8 } },
    portfolio:    { label: 'Réalisations', fields: ['eyebrow', 'title', 'subtitle', 'columns'], items: { label: 'Réalisations', fields: ['title', 'sub', 'image', 'url'], max: 12 } },
    clients:      { label: 'Clients et partenaires', fields: ['eyebrow', 'title'], items: { label: 'Clients', fields: ['title', 'image', 'url'], max: 24 } },
    testimonials: { label: 'Témoignages', fields: ['eyebrow', 'title', 'columns'], items: { label: 'Avis', fields: ['text', 'title', 'sub', 'rating'], max: 9 } },
    faq:          { label: 'Questions fréquentes', fields: ['eyebrow', 'title'], items: { label: 'Questions', fields: ['title', 'text'], max: 20 } },
    cta:          { label: 'Appel à l’action', fields: ['eyebrow', 'title', 'subtitle', 'buttons'], items: null },
    process:      { label: 'Étapes', fields: ['eyebrow', 'title'], items: { label: 'Étapes', fields: ['title', 'text'], max: 8 } },
    team:         { label: 'Équipe', fields: ['eyebrow', 'title', 'columns'], items: { label: 'Membres', fields: ['title', 'sub', 'image'], max: 12 } },
    pricing:      { label: 'Tarifs', fields: ['eyebrow', 'title', 'subtitle'], items: { label: 'Offres', fields: ['title', 'value', 'label', 'text', 'url'], max: 4 } },
    gallery:      { label: 'Galerie', fields: ['eyebrow', 'title', 'columns'], items: { label: 'Images', fields: ['image', 'title'], max: 18 } },
    menu:         { label: 'Carte / menu', fields: ['eyebrow', 'title', 'subtitle'], items: { label: 'Plats', fields: ['title', 'text', 'value', 'sub'], max: 40 } },
    text:         { label: 'Texte libre', fields: ['eyebrow', 'title', 'text', 'buttons'], items: null },
    contact:      { label: 'Coordonnées', fields: ['eyebrow', 'title', 'text', 'buttons'], items: { label: 'Moyens de contact', fields: ['icon', 'title', 'text', 'url'], max: 6 } },
  };
  const FIELD_LABELS = { eyebrow: 'Surtitre', title: 'Titre', subtitle: 'Sous-titre', text: 'Texte', image: 'Image', buttons: 'Boutons', columns: 'Colonnes', icon: 'Icône', url: 'Lien', sub: 'Détail', value: 'Valeur', label: 'Libellé', rating: 'Note (0 à 5)' };
  const FONTS = {
    'Inter': "'Inter', system-ui, sans-serif", 'Poppins': "'Poppins', system-ui, sans-serif", 'Montserrat': "'Montserrat', system-ui, sans-serif",
    'Playfair Display': "'Playfair Display', Georgia, serif", 'Lora': "'Lora', Georgia, serif", 'DM Sans': "'DM Sans', system-ui, sans-serif",
    'Space Grotesk': "'Space Grotesk', system-ui, sans-serif", 'Cormorant Garamond': "'Cormorant Garamond', Georgia, serif",
  };
  const ICONS = { star: '★', check: '✓', phone: '☎', mail: '✉', pin: '⌖', clock: '◷', heart: '♥', bolt: 'ϟ', leaf: '❦', chef: '♨', cart: '⛁', chat: '✆', globe: '◍', shield: '⛨', spark: '✦' };

  /* ---------------- Sûreté ---------------- */
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function safeUrl(u) {
    u = String(u || '').trim();
    if (/^(https?:\/\/|mailto:|tel:|#)/i.test(u)) return u;
    if (/^\/(?!\/)[^\s]*$/.test(u)) return u;
    return '';
  }
  const COLOR = /^#[0-9a-f]{3,8}$/i;
  const color = (v, d) => (COLOR.test(String(v || '')) ? v : d);
  const clampInt = (v, a, b, d) => { const n = parseInt(v, 10); return isNaN(n) ? d : Math.min(b, Math.max(a, n)); };

  /* ---------------- Jetons : thème + personnalisation du client ---------------- */
  function resolveTokens(theme, settings) {
    const t = (theme && theme.tokens) || {}, s = (settings && settings.design) || {};
    const tc = t.colors || {}, sc = s.colors || {};
    const c = {
      primary: color(sc.primary, color(tc.primary, '#2F6BFF')), secondary: color(sc.secondary, color(tc.secondary, '#142C6E')),
      background: color(sc.background, color(tc.background, '#FFFFFF')), surface: color(sc.surface, color(tc.surface, '#F5F7FB')),
      text: color(sc.text, color(tc.text, '#0E1628')), muted: color(sc.muted, color(tc.muted, '#5B6780')), onPrimary: color(sc.onPrimary, color(tc.onPrimary, '#FFFFFF')),
    };
    const tf = t.fonts || {}, sf = s.fonts || {};
    const heading = FONTS[sf.heading] ? sf.heading : (FONTS[tf.heading] ? tf.heading : 'Inter');
    const body = FONTS[sf.body] ? sf.body : (FONTS[tf.body] ? tf.body : 'Inter');
    return { colors: c, fonts: { heading, body }, radius: clampInt(s.radius != null ? s.radius : t.radius, 0, 32, 14), layout: t.layout || 'classic' };
  }
  function cssVars(tok) {
    const c = tok.colors;
    return `--c-primary:${c.primary};--c-secondary:${c.secondary};--c-bg:${c.background};--c-surface:${c.surface};--c-text:${c.text};--c-muted:${c.muted};--c-on-primary:${c.onPrimary};` +
      `--f-heading:${FONTS[tok.fonts.heading]};--f-body:${FONTS[tok.fonts.body]};--radius:${tok.radius}px`;
  }
  function fontLink(tok) {
    const fam = [...new Set([tok.fonts.heading, tok.fonts.body])].map((f) => 'family=' + encodeURIComponent(f).replace(/%20/g, '+') + ':wght@400;600;700').join('&');
    return `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?${fam}&display=swap">`;
  }

  /* ---------------- Blocs communs ---------------- */
  function makeCtx(opts) {
    const mediaBase = (opts && opts.mediaBase) || '';
    return {
      img(v) { v = String(v || ''); if (!v) return ''; if (/^https:\/\//i.test(v)) return v; if (/^media:/.test(v)) return mediaBase + v.slice(6).replace(/[^a-zA-Z0-9/_.-]/g, ''); return ''; },
      link: (opts && opts.link) || ((u) => u),
    };
  }
  const head = (c, center) => (c.eyebrow || c.title || c.subtitle)
    ? `<header class="s-head${center ? ' is-center' : ''}">${c.eyebrow ? `<span class="s-eyebrow">${esc(c.eyebrow)}</span>` : ''}${c.title ? `<h2 class="s-title">${esc(c.title)}</h2>` : ''}${c.subtitle ? `<p class="s-lead">${esc(c.subtitle)}</p>` : ''}</header>` : '';
  const paras = (t, cls) => String(t || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p class="${cls || 's-text'}">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  function buttons(list, ctx) {
    const b = (Array.isArray(list) ? list : []).slice(0, 3).map((x) => { const u = safeUrl(x && x.url); return u && x.label ? `<a class="btn ${x.style === 'ghost' ? 'btn-ghost' : 'btn-primary'}" href="${esc(ctx.link(u))}">${esc(x.label)}</a>` : ''; }).join('');
    return b ? `<div class="s-actions">${b}</div>` : '';
  }
  const picture = (src, alt, cls, ctx) => { const u = ctx.img(src); return u ? `<img class="${cls}" src="${esc(u)}" alt="${esc(alt || '')}" loading="lazy" decoding="async">` : ''; };
  const items = (c, max) => (Array.isArray(c.items) ? c.items : []).slice(0, max || 40).map((i) => i || {});
  const icon = (k) => `<span class="s-icon" aria-hidden="true">${esc(ICONS[k] || ICONS.spark)}</span>`;
  const cols = (c, d) => clampInt(c.columns, 1, 4, d);

  /* ---------------- Rendu par type ---------------- */
  const R = {
    hero(c, ctx) {
      const im = picture(c.image, c.imageAlt, 'hero-img', ctx);
      return `<div class="hero${im ? ' has-media' : ''}"><div class="hero-text">${c.eyebrow ? `<span class="s-eyebrow">${esc(c.eyebrow)}</span>` : ''}${c.title ? `<h1 class="hero-title">${esc(c.title)}</h1>` : ''}${c.subtitle ? `<p class="s-lead lg">${esc(c.subtitle)}</p>` : ''}${buttons(c.buttons, ctx)}</div>${im ? `<div class="hero-media">${im}</div>` : ''}</div>`;
    },
    about(c, ctx) {
      const pts = items(c, 8).filter((i) => i.title);
      return `<div class="split">${picture(c.image, c.imageAlt, 'split-img', ctx) || '<div class="split-ph" aria-hidden="true"></div>'}<div>${head(c)}${paras(c.text)}${pts.length ? `<ul class="checks">${pts.map((p) => `<li>${esc(p.title)}</li>`).join('')}</ul>` : ''}${buttons(c.buttons, ctx)}</div></div>`;
    },
    services(c, ctx) {
      return head(c, true) + `<div class="grid" style="--cols:${cols(c, 3)}">${items(c, 12).map((i) => { const u = safeUrl(i.url); return `<article class="card">${icon(i.icon)}<h3>${esc(i.title)}</h3>${paras(i.text, 'card-text')}${u ? `<a class="more" href="${esc(ctx.link(u))}">En savoir plus →</a>` : ''}</article>`; }).join('')}</div>`;
    },
    advantages(c) {
      return head(c, true) + `<ol class="adv">${items(c, 10).map((i) => `<li><h3>${esc(i.title)}</h3>${paras(i.text, 'card-text')}</li>`).join('')}</ol>`;
    },
    stats(c) {
      return head(c, true) + `<div class="stats" style="--cols:${cols(c, 4)}">${items(c, 8).map((i) => `<div class="stat"><strong>${esc(i.value)}</strong><span>${esc(i.label)}</span></div>`).join('')}</div>`;
    },
    portfolio(c, ctx) {
      return head(c, true) + `<div class="grid" style="--cols:${cols(c, 3)}">${items(c, 12).map((i) => { const u = safeUrl(i.url); const inner = `${picture(i.image, i.title, 'work-img', ctx) || '<div class="work-ph"></div>'}<div class="work-meta"><h3>${esc(i.title)}</h3>${i.sub ? `<span>${esc(i.sub)}</span>` : ''}</div>`; return u ? `<a class="work" href="${esc(ctx.link(u))}">${inner}</a>` : `<div class="work">${inner}</div>`; }).join('')}</div>`;
    },
    clients(c, ctx) {
      return head(c, true) + `<div class="logos">${items(c, 24).map((i) => { const im = picture(i.image, i.title, 'logo-img', ctx); const inner = im || `<span>${esc(i.title)}</span>`; const u = safeUrl(i.url); return u ? `<a class="logo" href="${esc(ctx.link(u))}">${inner}</a>` : `<div class="logo">${inner}</div>`; }).join('')}</div>`;
    },
    testimonials(c) {
      return head(c, true) + `<div class="grid" style="--cols:${cols(c, 3)}">${items(c, 9).map((i) => { const r = clampInt(i.rating, 0, 5, 0); return `<figure class="card quote">${r ? `<div class="stars" aria-label="${r} sur 5">${'★'.repeat(r)}${'☆'.repeat(5 - r)}</div>` : ''}<blockquote>${esc(i.text)}</blockquote><figcaption><strong>${esc(i.title)}</strong>${i.sub ? ` · ${esc(i.sub)}` : ''}</figcaption></figure>`; }).join('')}</div>`;
    },
    faq(c) {
      return head(c, true) + `<div class="faq">${items(c, 20).map((i) => `<details><summary>${esc(i.title)}</summary>${paras(i.text)}</details>`).join('')}</div>`;
    },
    cta(c, ctx) {
      return `<div class="cta">${head(c, true)}${buttons(c.buttons, ctx)}</div>`;
    },
    process(c) {
      return head(c, true) + `<ol class="steps">${items(c, 8).map((i, n) => `<li><span class="num">${n + 1}</span><h3>${esc(i.title)}</h3>${paras(i.text, 'card-text')}</li>`).join('')}</ol>`;
    },
    team(c, ctx) {
      return head(c, true) + `<div class="grid" style="--cols:${cols(c, 3)}">${items(c, 12).map((i) => `<div class="member">${picture(i.image, i.title, 'avatar', ctx) || `<span class="avatar ph">${esc(String(i.title || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</span>`}<h3>${esc(i.title)}</h3><span>${esc(i.sub)}</span></div>`).join('')}</div>`;
    },
    pricing(c, ctx) {
      return head(c, true) + `<div class="grid" style="--cols:${Math.min(4, Math.max(1, items(c, 4).length))}">${items(c, 4).map((i) => { const u = safeUrl(i.url); return `<div class="card price"><h3>${esc(i.title)}</h3><p class="amount">${esc(i.value)} <small>${esc(i.label)}</small></p><ul class="checks">${String(i.text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>${u ? `<a class="btn btn-primary" href="${esc(ctx.link(u))}">Choisir</a>` : ''}</div>`; }).join('')}</div>`;
    },
    gallery(c, ctx) {
      return head(c, true) + `<div class="gallery" style="--cols:${cols(c, 3)}">${items(c, 18).map((i) => { const im = picture(i.image, i.title, 'gal-img', ctx); return im ? `<figure>${im}${i.title ? `<figcaption>${esc(i.title)}</figcaption>` : ''}</figure>` : ''; }).join('')}</div>`;
    },
    menu(c) {
      return head(c, true) + `<div class="menu">${items(c, 40).map((i) => `<div class="dish"><div><h3>${esc(i.title)}</h3>${i.text ? `<p>${esc(i.text)}</p>` : ''}${i.sub ? `<span class="tag">${esc(i.sub)}</span>` : ''}</div><strong>${esc(i.value)}</strong></div>`).join('')}</div>`;
    },
    text(c, ctx) {
      return `<div class="narrow">${head(c)}${paras(c.text)}${buttons(c.buttons, ctx)}</div>`;
    },
    contact(c, ctx) {
      return `<div class="split">${`<div>${head(c)}${paras(c.text)}${buttons(c.buttons, ctx)}</div>`}<div class="contact-cards">${items(c, 6).map((i) => { const u = safeUrl(i.url); const inner = `${icon(i.icon)}<div><strong>${esc(i.title)}</strong><span>${esc(i.text)}</span></div>`; return u ? `<a class="contact-card" href="${esc(ctx.link(u))}">${inner}</a>` : `<div class="contact-card">${inner}</div>`; }).join('')}</div></div>`;
    },
  };

  /* Sections de bibliothèque : visuelles (préréglage d'un type existant) ou code contrôlé.
     Le code est assaini puis isolé dans un cadre sans script (sandbox vide + CSP) : il ne peut ni
     exécuter de JavaScript, ni lire la page, ni envoyer de formulaire. */
  function cleanHtml(html) {
    return String(html || '').slice(0, 100000)
      .replace(/<\s*(script|iframe|object|embed|link|meta|base|form|frame|frameset|applet|style)\b[\s\S]*?(<\s*\/\s*\1\s*>|$)/gi, '')
      .replace(/<\s*(script|iframe|object|embed|link|meta|base|form|input|button|textarea|select|frame|applet)\b[^>]*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(href|src|xlink:href|action|formaction|srcdoc|style)\s*=\s*("|')?\s*(javascript|vbscript|data:text\/html|expression)[^"'>\s]*("|')?/gi, '$1="#"');
  }
  function cleanCss(css) {
    return String(css || '').slice(0, 50000).replace(/<\/?[a-z][^>]*>/gi, '').replace(/@import[^;]*;?/gi, '')
      .replace(/expression\s*\(|behavior\s*:|-moz-binding\s*:|javascript\s*:/gi, '')
      .replace(/url\(\s*(['"]?)\s*(?!https:|data:image\/(png|jpe?g|webp|gif);)[^)]*\)/gi, 'url()');
  }
  function renderCodeSection(def, values, tok) {
    const vals = values || {};
    const html = cleanHtml(def.html).replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (m, k) => esc(vals[k] != null ? vals[k] : ''));
    const css = cleanCss(def.css);
    const doc = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src https:"><style>:root{${tok ? cssVars(tok) : ''}}body{margin:0;font-family:var(--f-body,system-ui)}${css}</style></head><body>${html}</body></html>`;
    const h = clampInt(def.height, 40, 2000, 240);
    return `<iframe class="code-sec" title="${esc(def.title || 'Section')}" sandbox="" referrerpolicy="no-referrer" loading="lazy" style="width:100%;border:0;display:block;height:${h}px" srcdoc="${esc(doc)}"></iframe>`;
  }

  function renderSection(sec, ctx) {
    if (sec.type === 'library') {
      const tpl = sec.template;
      if (!tpl || !tpl.definition) return '';
      if (tpl.kind === 'code') return `<section class="s s-library" data-section="${esc(sec.id || '')}">${renderCodeSection(tpl.definition, (sec.content || {}).values, ctx.tok)}</section>`;
      const d = tpl.definition;
      return renderSection({ id: sec.id, type: R[d.base] ? d.base : 'text', content: Object.assign({}, d.content || {}, (sec.content || {}).overrides || {}), style: Object.assign({}, d.style || {}, sec.style || {}) }, ctx);
    }
    const type = R[sec.type] ? sec.type : 'text';
    const c = sec.content || {}, st = sec.style || {};
    const tone = ['light', 'dark', 'accent', 'surface'].includes(st.tone) ? st.tone : (type === 'cta' ? 'accent' : 'light');
    const bg = ctx.img(st.bgImage);
    const style = [st.padY != null ? `--pad:${clampInt(st.padY, 0, 200, 80)}px` : '', bg ? `background-image:linear-gradient(rgba(0,0,0,${clampInt(st.overlay, 0, 90, 40) / 100}),rgba(0,0,0,${clampInt(st.overlay, 0, 90, 40) / 100})),url('${esc(bg).replace(/'/g, '%27')}')` : ''].filter(Boolean).join(';');
    const align = ['left', 'center'].includes(st.align) ? ' align-' + st.align : '';
    const anchor = c.anchor && /^[a-z0-9-]{1,40}$/.test(c.anchor) ? ` id="${c.anchor}"` : '';
    return `<section${anchor} class="s s-${type} tone-${bg ? 'dark has-bg' : tone}${align}" data-section="${esc(sec.id || '')}"${style ? ` style="${style}"` : ''}><div class="wrap">${R[type](c, ctx)}</div></section>`;
  }

  /* ---------------- Page complète ---------------- */
  function findPage(snap, path) {
    const pages = (snap && snap.pages) || [];
    const p = String(path || '/').replace(/\/+$/, '') || '/';
    return pages.find((x) => x.path === p) || null;
  }

  function renderPage(snap, path, opts) {
    opts = opts || {};
    const page = findPage(snap, path);
    if (!page) return null;
    const ctx = makeCtx(opts);
    const site = snap.site || {}, settings = site.settings || {}, idn = settings.identity || {}, seoG = settings.seo || {}, seoP = page.seo || {};
    const tok = resolveTokens(snap.theme, settings); ctx.tok = tok;
    const name = idn.name || site.name || '';
    const title = seoP.title || (page.path === '/' ? (seoG.title || name) : `${page.title} · ${name}`);
    const desc = seoP.description || seoG.description || '';
    const ogImg = ctx.img(seoP.image || seoG.image);
    const canonical = opts.baseUrl ? opts.baseUrl.replace(/\/$/, '') + (page.path === '/' ? '/' : page.path) : '';
    const nav = (Array.isArray(site.navigation) ? site.navigation : []).slice(0, 8).map((n) => { const u = safeUrl(n && n.url); return u && n.label ? `<a href="${esc(ctx.link(u))}"${u === page.path ? ' aria-current="page"' : ''}>${esc(n.label)}</a>` : ''; }).join('');
    const logo = ctx.img(idn.logo);
    const body = (page.sections || []).map((s) => renderSection(s, ctx)).join('\n');
    const social = ['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube', 'x'].map((k) => { const u = safeUrl((settings.social || {})[k]); return /^https:\/\//.test(u) ? `<a href="${esc(u)}" rel="noopener" target="_blank">${k[0].toUpperCase() + k.slice(1)}</a>` : ''; }).join('');
    const wa = String(idn.whatsapp || '').replace(/[^\d]/g, '');
    const noindex = !!seoG.noindex || !!opts.preview;
    return `<!DOCTYPE html>
<html lang="${esc(settings.lang || 'fr')}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
${desc ? `<meta name="description" content="${esc(desc)}">` : ''}
${noindex ? '<meta name="robots" content="noindex,nofollow">' : ''}
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ''}
<meta property="og:title" content="${esc(title)}">${desc ? `<meta property="og:description" content="${esc(desc)}">` : ''}${ogImg ? `<meta property="og:image" content="${esc(ogImg)}">` : ''}
<meta name="theme-color" content="${tok.colors.primary}">
${ctx.img(idn.favicon) ? `<link rel="icon" href="${esc(ctx.img(idn.favicon))}">` : ''}
${fontLink(tok)}
<style>:root{${cssVars(tok)}}${BASE_CSS}</style>
</head>
<body class="layout-${esc(tok.layout)}">
<header class="topbar"><div class="wrap bar"><a class="brand" href="${esc(ctx.link('/'))}">${logo ? `<img src="${esc(logo)}" alt="${esc(name)}">` : `<span>${esc(name)}</span>`}</a>${nav ? `<input id="nav-t" type="checkbox" hidden><label for="nav-t" class="burger" aria-label="Menu">☰</label><nav class="nav">${nav}</nav>` : ''}</div></header>
<main>
${body}
</main>
<footer class="foot"><div class="wrap foot-in"><div><strong>${esc(name)}</strong>${idn.tagline ? `<p>${esc(idn.tagline)}</p>` : ''}${idn.address ? `<p>${esc(idn.address)}</p>` : ''}</div><div class="foot-links">${idn.email ? `<a href="mailto:${esc(idn.email)}">${esc(idn.email)}</a>` : ''}${idn.phone ? `<a href="tel:${esc(String(idn.phone).replace(/[^\d+]/g, ''))}">${esc(idn.phone)}</a>` : ''}${social}</div></div>
<div class="wrap legal">© ${new Date().getFullYear()} ${esc(name)}${site.branding ? ' · Site créé avec <a href="https://www.221.digital" rel="noopener">221 Digital</a>' : ''}</div></footer>
${opts.track ? `<img class="px" src="/api/t?p=${encodeURIComponent(page.path)}${opts.trackHost ? '&amp;h=' + encodeURIComponent(opts.trackHost) : ''}" alt="" width="1" height="1" referrerpolicy="no-referrer">` : ''}
${wa.length >= 8 ? `<a class="wa" href="https://wa.me/${wa}" rel="noopener" target="_blank" aria-label="WhatsApp">✆</a>` : ''}
</body>
</html>`;
  }

  const BASE_CSS = `*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font-family:var(--f-body);color:var(--c-text);background:var(--c-bg);line-height:1.6;-webkit-font-smoothing:antialiased}
img{max-width:100%;display:block}a{color:var(--c-primary)}h1,h2,h3{font-family:var(--f-heading);line-height:1.15;margin:0 0 .5em}
.wrap{max-width:1180px;margin:0 auto;padding:0 24px}
.topbar{position:sticky;top:0;z-index:10;background:color-mix(in srgb,var(--c-bg) 92%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid color-mix(in srgb,var(--c-text) 8%,transparent)}
.bar{display:flex;align-items:center;justify-content:space-between;min-height:68px;gap:16px}.brand{font-family:var(--f-heading);font-weight:700;font-size:20px;color:var(--c-text);text-decoration:none}.brand img{max-height:44px;width:auto}
.nav{display:flex;gap:22px}.nav a{color:var(--c-text);text-decoration:none;font-weight:600;font-size:15px;opacity:.82}.nav a:hover,.nav a[aria-current]{opacity:1;color:var(--c-primary)}.burger{display:none;font-size:26px;cursor:pointer}
@media(max-width:760px){.burger{display:block}.nav{display:none;position:absolute;left:0;right:0;top:68px;flex-direction:column;background:var(--c-bg);padding:16px 24px;border-bottom:1px solid #0001}#nav-t:checked~.nav{display:flex}}
.s{padding:var(--pad,88px) 0;background-size:cover;background-position:center}.tone-surface{background-color:var(--c-surface)}.tone-dark{background-color:var(--c-secondary);color:#fff}.tone-dark .s-lead,.tone-dark .s-text{color:#ffffffcc}.tone-accent{background-color:var(--c-primary);color:var(--c-on-primary)}.tone-accent .s-lead{color:inherit;opacity:.85}
.s-head{max-width:720px;margin-bottom:40px}.s-head.is-center,.align-center .s-head{margin-left:auto;margin-right:auto;text-align:center}.align-center{text-align:center}
.s-eyebrow{display:inline-block;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--c-primary);margin-bottom:12px}.tone-dark .s-eyebrow,.tone-accent .s-eyebrow{color:inherit;opacity:.8}
.s-title{font-size:clamp(28px,4vw,42px)}.s-lead{font-size:18px;color:var(--c-muted);margin:0}.s-lead.lg{font-size:20px}.s-text{margin:0 0 1em}
.btn{display:inline-flex;align-items:center;justify-content:center;padding:13px 24px;border-radius:var(--radius);font-weight:700;text-decoration:none;border:2px solid var(--c-primary);transition:transform .15s}.btn:hover{transform:translateY(-2px)}
.btn-primary{background:var(--c-primary);color:var(--c-on-primary)}.btn-ghost{color:var(--c-primary);background:transparent}.tone-dark .btn-ghost,.tone-accent .btn-ghost{color:inherit;border-color:currentColor}.tone-accent .btn-primary{background:var(--c-on-primary);color:var(--c-primary);border-color:var(--c-on-primary)}
.s-actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:28px}.align-center .s-actions,.cta .s-actions{justify-content:center}
.hero{display:grid;gap:48px;align-items:center;min-height:52vh}.hero.has-media{grid-template-columns:1.1fr 1fr}.hero-title{font-size:clamp(36px,6vw,64px);margin-bottom:18px}.hero-img{border-radius:calc(var(--radius)*1.5);width:100%;aspect-ratio:4/3;object-fit:cover}
.split{display:grid;grid-template-columns:1fr 1fr;gap:56px;align-items:center}.split-img{border-radius:calc(var(--radius)*1.5);width:100%;aspect-ratio:4/3;object-fit:cover}.split-ph{aspect-ratio:4/3;border-radius:calc(var(--radius)*1.5);background:linear-gradient(135deg,var(--c-primary),var(--c-secondary));opacity:.9}
.grid{display:grid;grid-template-columns:repeat(var(--cols,3),1fr);gap:24px}.card{background:var(--c-bg);border:1px solid color-mix(in srgb,var(--c-text) 10%,transparent);border-radius:var(--radius);padding:28px;color:var(--c-text);text-align:left}.tone-light .card{background:var(--c-surface);border-color:transparent}
.card h3{font-size:20px}.card-text{color:var(--c-muted);margin:0 0 .6em}.s-icon{display:inline-grid;place-items:center;width:48px;height:48px;border-radius:var(--radius);background:color-mix(in srgb,var(--c-primary) 14%,transparent);color:var(--c-primary);font-size:22px;margin-bottom:16px}.more{font-weight:700;text-decoration:none}
.checks{list-style:none;padding:0;margin:16px 0}.checks li{padding-left:28px;position:relative;margin:8px 0}.checks li:before{content:'✓';position:absolute;left:0;color:var(--c-primary);font-weight:700}
.adv{display:grid;grid-template-columns:repeat(2,1fr);gap:28px 48px;padding:0;list-style:none;counter-reset:a}.adv li{counter-increment:a;padding-left:64px;position:relative}.adv li:before{content:counter(a,decimal-leading-zero);position:absolute;left:0;top:0;font:700 28px var(--f-heading);color:var(--c-primary)}
.stats{display:grid;grid-template-columns:repeat(var(--cols,4),1fr);gap:24px;text-align:center}.stat strong{display:block;font:700 clamp(34px,5vw,52px) var(--f-heading);color:var(--c-primary)}.tone-dark .stat strong,.tone-accent .stat strong{color:inherit}.stat span{color:var(--c-muted)}
.work{display:block;border-radius:var(--radius);overflow:hidden;background:var(--c-surface);text-decoration:none;color:var(--c-text)}.work-img,.work-ph{width:100%;aspect-ratio:4/3;object-fit:cover;background:linear-gradient(135deg,var(--c-primary),var(--c-secondary))}.work-meta{padding:16px 20px}.work-meta h3{font-size:18px;margin:0}.work-meta span{color:var(--c-muted);font-size:14px}
.logos{display:flex;flex-wrap:wrap;justify-content:center;gap:16px}.logo{display:grid;place-items:center;min-width:150px;height:84px;padding:12px 20px;border-radius:var(--radius);background:var(--c-surface);color:var(--c-muted);font-weight:700;text-decoration:none}.logo-img{max-height:52px;width:auto;filter:grayscale(1);opacity:.8}
.quote blockquote{margin:0 0 16px;font-size:17px}.quote figcaption{color:var(--c-muted);font-size:14px}.stars{color:#F5A623;margin-bottom:10px;letter-spacing:2px}
.faq{max-width:820px;margin:0 auto}.faq details{border-bottom:1px solid color-mix(in srgb,var(--c-text) 12%,transparent);padding:18px 0}.faq summary{cursor:pointer;font-weight:700;font-size:18px}.faq details p{color:var(--c-muted);margin:12px 0 0}
.cta{text-align:center;max-width:760px;margin:0 auto}.cta .s-head{margin-bottom:0}
.steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:24px;list-style:none;padding:0}.steps .num{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:50%;background:var(--c-primary);color:var(--c-on-primary);font-weight:700;margin-bottom:14px}
.member{text-align:center}.avatar{width:120px;height:120px;border-radius:50%;object-fit:cover;margin:0 auto 14px}.avatar.ph{display:grid;place-items:center;background:var(--c-surface);color:var(--c-primary);font:700 32px var(--f-heading)}.member span{color:var(--c-muted)}
.price .amount{font:700 34px var(--f-heading);margin:8px 0}.price .amount small{font:400 15px var(--f-body);color:var(--c-muted)}
.gallery{columns:var(--cols,3);column-gap:16px}.gallery figure{margin:0 0 16px;break-inside:avoid}.gal-img{border-radius:var(--radius);width:100%}.gallery figcaption{font-size:14px;color:var(--c-muted);margin-top:6px}
.menu{display:grid;grid-template-columns:1fr 1fr;gap:20px 48px;max-width:1000px;margin:0 auto}.dish{display:flex;justify-content:space-between;gap:16px;border-bottom:1px dashed color-mix(in srgb,var(--c-text) 20%,transparent);padding-bottom:14px;text-align:left}.dish h3{font-size:18px;margin:0}.dish p{margin:4px 0 0;color:var(--c-muted);font-size:15px}.dish strong{color:var(--c-primary);white-space:nowrap;font-size:18px}.tag{display:inline-block;margin-top:6px;font-size:12px;padding:2px 8px;border-radius:99px;background:var(--c-surface)}
.narrow{max-width:760px;margin:0 auto}.contact-cards{display:grid;gap:14px}.contact-card{display:flex;gap:16px;align-items:center;padding:18px 20px;border-radius:var(--radius);background:var(--c-surface);color:var(--c-text);text-decoration:none}.contact-card .s-icon{margin:0}.contact-card span{display:block;color:var(--c-muted)}
.foot{background:var(--c-secondary);color:#ffffffd9;padding:48px 0 24px}.foot-in{display:flex;justify-content:space-between;gap:32px;flex-wrap:wrap}.foot p{margin:6px 0;opacity:.8}.foot-links{display:flex;flex-direction:column;gap:8px}.foot a{color:#fff}.legal{margin-top:32px;padding-top:20px;border-top:1px solid #ffffff22;font-size:14px;opacity:.75}
.px{position:absolute;left:-9999px;width:1px;height:1px}.s-library{padding:0}.wa{position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%;background:#25D366;color:#fff;display:grid;place-items:center;font-size:28px;text-decoration:none;box-shadow:0 8px 24px #0003}
@media(max-width:860px){.hero.has-media,.split,.menu,.adv{grid-template-columns:1fr}.grid,.stats{grid-template-columns:repeat(min(var(--cols,3),2),1fr)}.gallery{columns:2}}
@media(max-width:520px){.grid,.stats{grid-template-columns:1fr}.gallery{columns:1}.s{padding:calc(var(--pad,88px)*.7) 0}}
.layout-bold .hero-title{text-transform:uppercase;letter-spacing:-.02em}.layout-elegant .s-title,.layout-elegant .hero-title{font-weight:600;letter-spacing:.01em}.layout-elegant .btn{border-radius:999px}`;

  function renderNotFound(name) {
    return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Page introuvable</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;color:#0E1628}main{text-align:center;padding:24px}a{color:#2F6BFF}</style></head><body><main><h1>Page introuvable</h1><p>Cette page n'existe pas ou n'est pas encore publiée.</p><p><a href="/">Retour à l'accueil${name ? ' de ' + esc(name) : ''}</a></p></main></body></html>`;
  }

  return { cleanHtml, cleanCss, renderCodeSection, SECTION_TYPES, FIELD_LABELS, FONTS, ICONS, esc, safeUrl, resolveTokens, renderSection, renderPage, renderNotFound, findPage };
});
