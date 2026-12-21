import { useState } from 'react';

/* Graphiques SVG légers (aucune dépendance), lisibles sur mobile, avec infobulle au survol/toucher */
const PALETTE = ['#356AE6', '#13A89E', '#E7A93B', '#8064D8', '#D94B55', '#168A62'];
const nf = new Intl.NumberFormat('fr-FR');
export const fmtN = (n) => nf.format(Math.round(n || 0));
const nice = (max) => { if (max <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(max))); const m = max / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };

export function LineChart({ data, series, height = 220, format = fmtN, bars = false }) {
  const [hover, setHover] = useState(null);
  if (!data || !data.length) return <div className="chart-empty">Aucune donnée sur la période.</div>;
  const W = 720, H = height, L = 48, R = 12, T = 12, B = 28;
  const max = nice(Math.max(1, ...data.flatMap((d) => series.map((s) => +d[s.key] || 0))));
  const x = (i) => L + (data.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (data.length - 1));
  const bw = Math.max(2, ((W - L - R) / data.length) * 0.7 / series.length);
  const xb = (i) => L + ((i + 0.5) * (W - L - R)) / data.length;
  const y = (v) => T + (H - T - B) * (1 - (v || 0) / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => k * max);
  const step = Math.max(1, Math.ceil(data.length / 8));
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Graphique" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} style={{ stroke: 'var(--chart-grid)' }} /><text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="11" style={{ fill: 'var(--chart-text)' }}>{format(t)}</text></g>)}
        {data.map((d, i) => (i % step === 0 ? <text key={i} x={bars ? xb(i) : x(i)} y={H - 8} textAnchor="middle" fontSize="11" style={{ fill: 'var(--chart-text)' }}>{String(d.t).slice(-5)}</text> : null))}
        {series.map((s, k) => bars
          ? data.map((d, i) => <rect key={s.key + i} x={xb(i) - (bw * series.length) / 2 + k * bw} y={y(+d[s.key])} width={bw - 1} height={Math.max(0, H - B - y(+d[s.key]))} rx="2" fill={s.color || PALETTE[k]} />)
          : <g key={s.key}><polyline fill="none" stroke={s.color || PALETTE[k]} strokeWidth="2.5" strokeLinejoin="round" points={data.map((d, i) => `${x(i)},${y(+d[s.key])}`).join(' ')} />
            {data.length <= 40 && data.map((d, i) => <circle key={i} cx={x(i)} cy={y(+d[s.key])} r="3" fill={s.color || PALETTE[k]} />)}</g>)}
        {data.map((d, i) => <rect key={'h' + i} x={(bars ? xb(i) : x(i)) - (W - L - R) / data.length / 2} y={T} width={(W - L - R) / data.length} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} />)}
        {hover != null && <line x1={bars ? xb(hover) : x(hover)} x2={bars ? xb(hover) : x(hover)} y1={T} y2={H - B} stroke="#0E162833" />}
      </svg>
      <div className="chart-legend">{series.map((s, k) => <span key={s.key}><i style={{ background: s.color || PALETTE[k] }} />{s.label}{hover != null ? ' : ' + format(+data[hover][s.key]) : ''}</span>)}{hover != null && <span className="muted">{data[hover].t}</span>}</div>
    </div>
  );
}

export function Donut({ parts, size = 150 }) {
  const total = parts.reduce((a, p) => a + (p.value || 0), 0);
  if (!total) return <div className="chart-empty">Aucune donnée.</div>;
  let acc = 0; const r = 52, c = 2 * Math.PI * r;
  return <div className="donut"><svg width={size} height={size} viewBox="0 0 140 140"><g transform="rotate(-90 70 70)">{parts.map((p, i) => { const len = (p.value / total) * c; const el = <circle key={i} cx="70" cy="70" r={r} fill="none" stroke={p.color || PALETTE[i % PALETTE.length]} strokeWidth="22" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-acc} />; acc += len; return el; })}</g><text x="70" y="76" textAnchor="middle" fontSize="20" fontWeight="700">{fmtN(total)}</text></svg>
    <ul>{parts.map((p, i) => <li key={i}><i style={{ background: p.color || PALETTE[i % PALETTE.length] }} />{p.label} <strong>{fmtN(p.value)}</strong> <span className="muted">({Math.round((p.value / total) * 1000) / 10} %)</span></li>)}</ul></div>;
}

export function Gauge({ value, label }) {
  const v = Math.max(0, Math.min(100, value || 0)); const color = v >= 85 ? '#16A34A' : v >= 60 ? '#D97706' : '#DC2626';
  const a = Math.PI * (1 - v / 100); const x = 70 + 56 * Math.cos(a), y = 70 - 56 * Math.sin(a);
  return <svg width="180" height="110" viewBox="0 0 140 86" role="img" aria-label={label + ' ' + v + ' sur 100'}><path d="M14 70 A56 56 0 0 1 126 70" fill="none" style={{ stroke: 'var(--chart-grid)' }} strokeWidth="12" strokeLinecap="round" /><path d={`M14 70 A56 56 0 0 1 ${x} ${y}`} fill="none" stroke={color} strokeWidth="12" strokeLinecap="round" /><text x="70" y="66" textAnchor="middle" fontSize="24" fontWeight="800" fill={color}>{v}</text><text x="70" y="82" textAnchor="middle" fontSize="9" style={{ fill: 'var(--chart-text)' }}>{label}</text></svg>;
}

/* Variation : jamais de pourcentage inventé quand la période précédente vaut zéro */
export function Delta({ cur, prev, pct }) {
  const p = pct !== undefined ? pct : (prev ? Math.round(((cur - prev) * 1000) / prev) / 10 : null);
  if (p === null || p === undefined) return <span className="delta neutral" title="Période précédente à zéro : variation non calculable">{cur > 0 ? 'nouveau' : '—'}</span>;
  return <span className={'delta ' + (p > 0 ? 'up' : p < 0 ? 'down' : 'neutral')}>{p > 0 ? '+' : ''}{String(p).replace('.', ',')} %</span>;
}
export const ratio = (num, den) => (den ? Math.round((num * 1000) / den) / 10 : null);
