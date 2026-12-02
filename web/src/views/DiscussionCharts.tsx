import { useState } from 'react';
import { PH_COL, PH_SHORT } from '../ui';

/* Charts for Senior leader discussions, in the ESF phase colors: navy (Stage 0), blue (Phases I-II), red (Phases III-IV), gold (Stage 5).
   Every mark carries a printed label or count, so phase identity never rests on color alone (navy and gold sit outside the
   validator's lightness band, and gold is low-contrast on white). */
export const EXIT_COL = '#5E5A55';
export const COLS = [...PH_SHORT.map((l, i) => ({ l, c: PH_COL[i] })), { l: 'Stopped', c: EXIT_COL }];
/** The ESF color of the phase where a topic mostly lands. */
export const topicColor = (r: any) => { const b: number[] = r.byPhase ?? []; const i = b.indexOf(Math.max(...b)); return COLS[i]?.c ?? PH_COL[0]; };

type Tip = { x: number; y: number; body: React.ReactNode } | null;
function useTip() {
  const [tip, setTip] = useState<Tip>(null);
  const on = (body: React.ReactNode) => ({
    onMouseMove: (e: React.MouseEvent) => setTip({ x: e.clientX, y: e.clientY, body }),
    onMouseLeave: () => setTip(null),
  });
  const el = tip && <div className="dc-tip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="tooltip">{tip.body}</div>;
  return { on, el };
}

/** A thin meter: the topic's headline share, filled in the ESF color where the topic lands, on a lighter step of the same hue. */
export function Meter({ m, color }: { m: { n: number; of: number; l: string }; color: string }) {
  const pct = m.of ? Math.max(0, Math.min(100, (m.n / m.of) * 100)) : 0;
  return (
    <span className="dc-meter" role="img" aria-label={`${m.n} of ${m.of} ${m.l}`} title={`${m.n} of ${m.of} ${m.l} (${Math.round(pct)}%)`}>
      <span className="trk" style={{ background: color + '26' }}><span style={{ width: `${pct}%`, background: color }} /></span>
      <em>{Math.round(pct)}%</em>
    </span>
  );
}

/** Where each discussion lands on the ESF: topics by phase, circle area = projects behind it. Click a row to open the topic. */
export function LandsMatrix({ rows, onPick }: { rows: any[]; onPick: (key: string) => void }) {
  const { on, el } = useTip();
  const max = Math.max(1, ...rows.flatMap(r => r.byPhase));
  const R = 13;   // largest radius, px
  const rad = (n: number) => (n ? Math.max(4, R * Math.sqrt(n / max)) : 0);
  const tot = COLS.map((_, i) => rows.reduce((s, r) => s + (r.byPhase[i] ?? 0), 0));
  return (
    <div className="dc-mx" role="table" aria-label="Projects behind each discussion, by ESF phase">
      <div className="dc-mx-r hd" role="row">
        <span role="columnheader" className="q">Discussion</span>
        {COLS.map((c, i) => <span key={i} role="columnheader" className="ph" style={{ ['--c' as any]: c.c }}>{c.l}</span>)}
      </div>
      {rows.map(r => (
        <button key={r.key} className="dc-mx-r" role="row" onClick={() => onPick(r.key)} title={`Open: ${r.question}`}>
          <span role="rowheader" className="q"><b>{r.theme}</b>{r.short ?? r.question}</span>
          {COLS.map((c, i) => {
            const n = r.byPhase[i] ?? 0;
            return (
              <span key={i} role="cell" className={'cell' + (n ? '' : ' zero')} aria-label={`${c.l}: ${n}`}
                {...(n ? on(<><b>{n}</b> project{n === 1 ? '' : 's'} in {c.l}<div className="sub">{r.question}</div></>) : {})}>
                {n > 0 && <svg width={R * 2 + 4} height={R * 2 + 4} aria-hidden="true"><circle cx={R + 2} cy={R + 2} r={rad(n)} fill={c.c} stroke="#fff" strokeWidth={2} /></svg>}
                <i>{n || '·'}</i>
              </span>
            );
          })}
        </button>
      ))}
      <div className="dc-mx-r ft" role="row">
        <span role="rowheader" className="q">Mentions by phase <small>(a project can sit under more than one topic)</small></span>
        {tot.map((n, i) => <span key={i} role="cell" className="cell"><i>{n}</i></span>)}
      </div>
      {el}
    </div>
  );
}

/** The next 12 months: senior forums, and the window or date that forces each discussion. */
export function DriverTimeline({ rows, forums, asOf, onPick }: { rows: any[]; forums: { date: string; title: string }[]; asOf: string; onPick: (key: string) => void }) {
  const { on, el } = useTip();
  const t0 = new Date(asOf + 'T00:00:00Z').getTime(), t1 = t0 + 365 * 864e5;
  const W = 1000, L = 230, PADR = 16, ROW = 30, TOP = 26;
  const x = (d: string) => L + ((Math.min(t1, Math.max(t0, new Date(d.slice(0, 10) + 'T00:00:00Z').getTime())) - t0) / (t1 - t0)) * (W - L - PADR);
  const lanes = [
    ...(forums.length ? [{ key: 'forum', l: 'Senior forum', c: PH_COL[0], items: forums.map(f => ({ start: f.date, end: undefined as string | undefined, l: f.title })) }] : []),
    ...rows.filter(r => r.when).map(r => ({ key: r.key, l: r.short ?? r.theme, c: topicColor(r), items: [r.when] })),
  ];
  const H = TOP + lanes.length * ROW + 8;
  const months = Array.from({ length: 13 }, (_, i) => { const d = new Date(t0); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + i + 1); return d; }).filter(d => d.getTime() <= t1);
  const fmt = (d: string) => new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  if (!lanes.length) return <div className="empty">No dated drivers in the next 12 months.</div>;
  return (
    <div className="dc-tl">
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label="Dates that force each discussion, next 12 months">
        {months.map((m, i) => {
          const xx = x(m.toISOString());
          return <g key={i}><line x1={xx} x2={xx} y1={TOP - 6} y2={H - 4} stroke="#ECE9E2" strokeWidth={1} />
            <text x={xx + 3} y={TOP - 10} fontSize={11} fill="var(--slate2)">{m.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}{m.getUTCMonth() === 0 ? ` ${m.getUTCFullYear()}` : ''}</text></g>;
        })}
        <line x1={L} x2={L} y1={TOP - 16} y2={H - 4} stroke="var(--ink)" strokeWidth={1} />
        <text x={L - 4} y={TOP - 10} fontSize={11} textAnchor="end" fill="var(--ink)" fontWeight={700}>Today</text>
        {lanes.map((ln, i) => {
          const y = TOP + i * ROW + ROW / 2;
          return (
            <g key={ln.key} className={ln.key === 'forum' ? '' : 'dc-lane'} onClick={() => ln.key !== 'forum' && onPick(ln.key)} style={{ cursor: ln.key === 'forum' ? 'default' : 'pointer' }}>
              <rect x={0} y={y - ROW / 2} width={W} height={ROW} fill="transparent" />
              <text x={L - 12} y={y + 4} fontSize={12.5} textAnchor="end" fill="var(--ink)">{ln.l.length > 34 ? ln.l.slice(0, 33) + '…' : ln.l}</text>
              {ln.items.map((it: any, k: number) => {
                const tipBody = <><b>{it.l}</b><div className="sub">{fmt(it.start)}{it.end ? ` – ${fmt(it.end)}` : ''}</div></>;
                if (it.end) {
                  const a = x(it.start), b = Math.max(a + 8, x(it.end));
                  return <g key={k} {...on(tipBody)}><rect x={a} y={y - 5} width={b - a} height={10} rx={4} fill={ln.c} />
                    <rect x={a} y={y - 12} width={b - a} height={24} fill="transparent" /></g>;
                }
                const cx = x(it.start);
                return <g key={k} {...on(tipBody)}><circle cx={cx} cy={y} r={6} fill={ln.c} stroke="#fff" strokeWidth={2} /><circle cx={cx} cy={y} r={12} fill="transparent" />
                  <text x={cx + 11} y={y + 4} fontSize={11} fill="var(--slate)">{fmt(it.start).replace(/, \d{4}$/, '')}</text></g>;
              })}
            </g>
          );
        })}
      </svg>
      {el}
    </div>
  );
}
