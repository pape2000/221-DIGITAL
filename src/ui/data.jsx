import { useMemo, useState } from 'react';
import { Select, Input } from './kit';

/* Période : préréglages, mois, année, période personnalisée ; comparaison automatique avec la précédente */
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function computePeriod(p) {
  const now = new Date(); let from, to, grain = 'day', label;
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (p.mode === 'today') { from = startOfDay(now); to = new Date(+from + 86400000); grain = 'day'; label = 'Aujourd’hui'; }
  else if (p.mode === 'week') { const d = startOfDay(now); const k = (d.getDay() + 6) % 7; from = new Date(+d - k * 86400000); to = new Date(+from + 7 * 86400000); label = 'Cette semaine'; }
  else if (p.mode === '30d') { to = new Date(+startOfDay(now) + 86400000); from = new Date(+to - 30 * 86400000); label = '30 derniers jours'; }
  else if (p.mode === 'month') { const [y, m] = (p.month || iso(now).slice(0, 7)).split('-').map(Number); from = new Date(y, m - 1, 1); to = new Date(y, m, 1); label = from.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); }
  else if (p.mode === 'year') { const y = +(p.year || now.getFullYear()); from = new Date(y, 0, 1); to = new Date(y + 1, 0, 1); grain = 'month'; label = 'Année ' + y; }
  else { from = new Date(p.from || iso(new Date(+now - 29 * 86400000))); to = new Date(+new Date(p.to || iso(now)) + 86400000); grain = (to - from) > 120 * 86400000 ? 'month' : 'day'; label = 'Du ' + from.toLocaleDateString('fr-FR') + ' au ' + new Date(+to - 1).toLocaleDateString('fr-FR'); }
  let prevFrom, prevTo;
  if (p.compare === 'year') { prevFrom = new Date(from); prevFrom.setFullYear(from.getFullYear() - 1); prevTo = new Date(to); prevTo.setFullYear(to.getFullYear() - 1); }
  else if (p.mode === 'month') { prevFrom = new Date(from.getFullYear(), from.getMonth() - 1, 1); prevTo = from; }
  else if (p.mode === 'year') { prevFrom = new Date(from.getFullYear() - 1, 0, 1); prevTo = from; }
  else { prevTo = from; prevFrom = new Date(+from - (to - from)); }
  return { from: from.toISOString(), to: to.toISOString(), prevFrom: prevFrom.toISOString(), prevTo: prevTo.toISOString(), grain, label,
    prevLabel: prevFrom.toLocaleDateString('fr-FR') + ' – ' + new Date(+prevTo - 1).toLocaleDateString('fr-FR') };
}
export function PeriodPicker({ value, onChange, allowToday = true }) {
  const now = new Date(); const years = Array.from({ length: 4 }, (_, i) => now.getFullYear() - i);
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return <div className="period">
    <Select value={value.mode} onChange={set('mode')} options={[...(allowToday ? [{ value: 'today', label: 'Aujourd’hui' }] : []), { value: 'week', label: 'Cette semaine' }, { value: '30d', label: '30 derniers jours' }, { value: 'month', label: 'Mois' }, { value: 'year', label: 'Année' }, { value: 'custom', label: 'Période personnalisée' }]} />
    {value.mode === 'month' && <Input type="month" value={value.month || iso(now).slice(0, 7)} onChange={set('month')} />}
    {value.mode === 'year' && <Select value={value.year || now.getFullYear()} onChange={set('year')} options={years.map((y) => ({ value: y, label: String(y) }))} />}
    {value.mode === 'custom' && <><Input type="date" value={value.from || ''} onChange={set('from')} /><Input type="date" value={value.to || ''} onChange={set('to')} /></>}
    <Select value={value.compare || 'previous'} onChange={set('compare')} options={[{ value: 'previous', label: 'Comparer à la période précédente' }, { value: 'year', label: 'Comparer à l’année précédente' }]} />
  </div>;
}

/* Tableau : tri, recherche, pagination (côté client) ; pour les grands volumes, la pagination est faite par le serveur */
export function DataTable({ columns, rows, pageSize = 20, search = true, onRow, empty = 'Aucun résultat.', serverTotal, page: sp, onPage }) {
  const [q, setQ] = useState(''); const [sort, setSort] = useState(null); const [page0, setPage0] = useState(0);
  const page = sp !== undefined ? sp : page0; const setPage = onPage || setPage0;
  const filtered = useMemo(() => {
    let r = rows || [];
    if (q && serverTotal === undefined) { const s = q.toLowerCase(); r = r.filter((x) => columns.some((c) => String(c.text ? c.text(x) : x[c.key] ?? '').toLowerCase().includes(s))); }
    if (sort) { const c = columns.find((k) => k.key === sort.key); const v = (x) => (c.sortValue ? c.sortValue(x) : x[c.key]); r = [...r].sort((a, b) => { const A = v(a), B = v(b); return (A == null ? 1 : B == null ? -1 : A > B ? 1 : A < B ? -1 : 0) * sort.dir; }); }
    return r;
  }, [rows, q, sort, columns, serverTotal]);
  const total = serverTotal !== undefined ? serverTotal : filtered.length;
  const shown = serverTotal !== undefined ? filtered : filtered.slice(page * pageSize, page * pageSize + pageSize);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return <div className="dt">
    {search && serverTotal === undefined && <Input className="input dt-search" placeholder="Rechercher…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />}
    <div className="dt-wrap"><table className="table"><thead><tr>{columns.map((c) => <th key={c.key} onClick={c.sortable === false ? undefined : () => setSort((s) => (s && s.key === c.key ? { key: c.key, dir: -s.dir } : { key: c.key, dir: 1 }))} className={c.sortable === false ? '' : 'sortable'}>{c.label}{sort && sort.key === c.key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>)}</tr></thead>
      <tbody>{shown.length ? shown.map((r, i) => <tr key={r.id || i} className={onRow ? 'clickable' : ''} onClick={onRow ? () => onRow(r) : undefined}>{columns.map((c) => <td key={c.key} data-label={c.label}>{c.render ? c.render(r) : r[c.key] ?? '—'}</td>)}</tr>) : <tr><td colSpan={columns.length} className="muted center">{empty}</td></tr>}</tbody></table></div>
    {pages > 1 && <div className="pager"><button className="btn btn-ghost sm" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Précédent</button><span>Page {page + 1} / {pages} · {total} élément(s)</span><button className="btn btn-ghost sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Suivant ›</button></div>}
  </div>;
}

export function exportCsv(name, columns, rows) {
  const cell = (v) => { const s = String(v == null ? '' : v); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const body = [columns.map((c) => cell(c.label)).join(';'), ...rows.map((r) => columns.map((c) => cell(c.csv ? c.csv(r) : c.text ? c.text(r) : r[c.key])).join(';'))].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8' })); a.download = name + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* Confirmation renforcée pour les modifications sensibles */
export function confirmTyped(message) { const v = prompt(message + '\n\nTapez CONFIRMER pour valider.'); return v === 'CONFIRMER'; }

/* Carte indicateur de l'administration (barre de couleur en haut, libellé, valeur, précision) */
const TONES = { green: 'success', amber: 'warning', red: 'danger', blue: 'blue', teal: 'teal', violet: 'violet', slate: 'neutral' };
export function Kpi({ label, value, sub, href, tone, children }) {
  const body = <><span className="k-label">{label}</span><strong className={'k-value' + (tone === 'red' || tone === 'amber' ? ' tone-' + tone : '')}>{value}</strong>{sub && <small className="k-hint">{sub}</small>}{children}</>;
  const t = TONES[tone] || 'blue';
  return href ? <a className="stat-card link-card" data-tone={t} href={href}>{body}</a> : <div className="stat-card" data-tone={t}>{body}</div>;
}
