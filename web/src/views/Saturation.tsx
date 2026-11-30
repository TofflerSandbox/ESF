import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { Card, ErrorBox, Help, Insights, Loading, d10, useAsync } from '../ui';

/* Change saturation (J1 / HCT): how many workforce changes each organization is carrying at once, by fiscal quarter,
   so change fatigue risk is visible before go-live dates are locked. Each change is in flight from its preparation
   (training and notices before go-live) until it has been absorbed after go-live. Rows are in name order; nothing is ranked
   unless the reader asks for it. */

type Item = { esh_id: string; title: string; esf_phase: number; esf_status: string; org: string; series: string; series_title: string; headcount: number;
  change_type: 'NEW_TOOL' | 'PROCESS' | 'ROLE_REDESIGN'; go_live: string; training_pct: number | null; training_timing: string | null; union_notice: string; synthetic: boolean; ent?: boolean };
type Q = { key: string; start: string; end: string; current: boolean; past: boolean };

const TYPE: Record<Item['change_type'], { l: string; w: number; lead: number }> = {
  NEW_TOOL: { l: 'New tool', w: 1, lead: 45 },
  PROCESS: { l: 'Process change', w: 2, lead: 60 },
  ROLE_REDESIGN: { l: 'Role redesign', w: 3, lead: 90 },
};
const BANDS = [
  { min: 0, l: 'None', bg: 'transparent', c: 'var(--slate2)' },
  { min: 1, l: 'Low', bg: '#FBF3DC', c: '#5B4A14' },
  { min: 3, l: 'Moderate', bg: '#F5D58E', c: '#4A3A0C' },
  { min: 5, l: 'High', bg: '#E8925A', c: '#3A1A06' },
  { min: 7, l: 'Very high', bg: '#B83A2E', c: '#fff' },
];
const band = (load: number) => [...BANDS].reverse().find(b => load >= b.min)!;
const DAY = 864e5;
const t = (s: string) => new Date(s + 'T00:00:00Z').getTime();
const ENT = /enterprise|all MSCs/i;
/** Organizing unit → its parent: "DLA Troop Support — C&T" → "DLA Troop Support"; "DLA J344" → "DLA J3". */
const parentOf = (org: string) => org.includes(' — ') ? org.split(' — ')[0] : (/^DLA J(\d)\d+$/.exec(org) ? `DLA J${org[5]}` : org);
const MEASURES = { load: 'Peak segment load', changes: 'Changes in flight', people: 'People affected' } as const;
type Measure = keyof typeof MEASURES;

/** A workforce segment is one occupational series in one organizing unit: the same group of people meeting every change
    that reaches them. Risk is scored per segment; a row's risk is its most loaded segment, so a large command is not
    penalized for running many changes that land on different people. */
type Seg = { label: string; load: number; changes: number; people: number };
type Cell = { items: Item[]; load: number; seg: string | null; segs: Seg[]; changes: number; people: number };
const loadOf = (items: Item[]) => {
  const byP = new Map<string, number>();
  for (const i of items) byP.set(i.esh_id, Math.max(byP.get(i.esh_id) ?? 0, TYPE[i.change_type].w));
  return { load: [...byP.values()].reduce((a, n) => a + n, 0), changes: byP.size };
};
function score(items: Item[]): Cell {
  const by = new Map<string, Item[]>();
  for (const i of items) { const k = `${i.series_title}s · ${i.org}`; by.set(k, [...(by.get(k) ?? []), i]); }
  const segs = [...by.entries()].map(([label, l]) => ({ label, ...loadOf(l), people: l.reduce((a, i) => a + i.headcount, 0) }))
    .sort((a, b) => b.load - a.load || a.label.localeCompare(b.label));
  return { items, load: segs[0]?.load ?? 0, seg: segs[0]?.label ?? null, segs, changes: new Set(items.map(i => i.esh_id)).size, people: items.reduce((a, i) => a + i.headcount, 0) };
}
const fmt = (m: Measure, c: Cell) => (m === 'people' ? (c.people >= 1000 ? `${(c.people / 1000).toFixed(1)}k` : String(c.people)) : String(c[m]));

type Row = { key: string; label: string; level: 0 | 1; parent?: string; cells: Cell[]; peak: number; kids?: number };

function Detail({ row, q, cell, absorb, asOf, onClose }: { row: Row; q: Q; cell: Cell; absorb: number; asOf: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose); onCloseRef.current = onClose;
  useEffect(() => {
    closeRef.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [row.key, q.key]);
  const b = band(cell.load);
  // one entry per project, with every unit and series it reaches in this row
  const byP = new Map<string, Item[]>();
  for (const i of cell.items) byP.set(i.esh_id, [...(byP.get(i.esh_id) ?? []), i]);
  const list = [...byP.values()].sort((a, c) => a[0].go_live.localeCompare(c[0].go_live));
  const mid = (t(q.start) + t(q.end)) / 2;
  return (
    <div className="ob-back" onClick={onClose}>
      <aside className="ob-panel" role="dialog" aria-modal="true" aria-labelledby="sat-h" onClick={e => e.stopPropagation()}>
        <div className="ob-ph">
          <div>
            <div className="ob-pk">{q.key}{q.current ? ' · this quarter' : q.past ? ' · past quarter' : ''}</div>
            <h3 id="sat-h">{row.label}</h3>
            <span className="sat-pill" style={{ background: b.bg === 'transparent' ? '#EEF0F3' : b.bg, color: b.c }}>Change fatigue risk: {b.l}</span>
          </div>
          <button ref={closeRef} className="as-x" onClick={onClose} aria-label="Close details">✕</button>
        </div>
        <div className="ob-pb">
          <div className="sat-nums">
            <div><b>{cell.load}</b><span>peak segment load</span></div>
            <div><b>{cell.changes}</b><span>change{cell.changes === 1 ? '' : 's'} in flight</span></div>
            <div><b>{cell.people.toLocaleString()}</b><span>people affected</span></div>
          </div>
          <p className="sub">In flight means preparing for go-live (training, notices) or absorbing it in the {absorb} days after. Load counts a new tool as 1, a process change as 2 and a role redesign as 3, for each group of people (one occupational series in one unit).</p>
          <h4 className="ob-h4">Workforce segments ({cell.segs.length})</h4>
          <ul className="sat-segs">{cell.segs.map(s => { const sb = band(s.load); return (
            <li key={s.label}><span className="sat-sw" style={{ background: sb.bg }} aria-hidden="true" /><span className="sat-sl">{s.label}</span>
              <span className="sat-sv">{sb.l} · load {s.load} · {s.changes} change{s.changes === 1 ? '' : 's'} · {s.people.toLocaleString()} people</span></li>); })}</ul>
          <h4 className="ob-h4">Changes in flight ({list.length})</h4>
          {list.length === 0 && <p className="note">Nothing in flight this quarter.</p>}
          <ul className="sat-list">{list.map(rows => {
            const i = rows[0], go = t(i.go_live), days = Math.round((go - mid) / DAY);
            const stage = days > 0 ? `preparing · go-live ${d10(i.go_live)}` : `absorbing · went live ${d10(i.go_live)}`;
            const types = [...new Set(rows.map(r => TYPE[r.change_type].l))].join(', ');
            const pending = rows.some(r => r.union_notice === 'PENDING');
            return (
              <li key={i.esh_id}>
                <a href={'#/p/' + i.esh_id}><span className="mono">{i.esh_id}</span> {i.title}</a>
                <span className="sub">{types} · {stage}{rows.some(r => r.ent) ? ' · enterprise-wide' : ''}</span>
                <span className="sub">{rows.map(r => `${r.headcount.toLocaleString()} ${r.series_title}s${row.level === 0 && r.org !== row.label && !r.ent ? ` (${r.org})` : ''}`).join(' · ')}</span>
                <span className="sub">Trained so far: {i.training_pct ?? '—'}%{pending ? ' · bargaining-unit notice pending' : ''}</span>
              </li>
            );
          })}</ul>
          <p className="fine">As of {d10(asOf)}. Headcounts come from each project's CM Impact Assessment.</p>
        </div>
      </aside>
    </div>
  );
}

export function Saturation() {
  const { data: d, error } = useAsync(() => api<{ asOf: string; quarters: Q[]; items: Item[]; mscs: string[]; unassessed: number }>('/saturation'), []);
  const [measure, setMeasure] = useState<Measure>('load');
  const [rowsBy, setRowsBy] = useState<'org' | 'series'>('org');
  const [absorb, setAbsorb] = useState(90);
  const [spread, setSpread] = useState(true);
  const [types, setTypes] = useState<Set<string>>(new Set(Object.keys(TYPE)));
  const [order, setOrder] = useState<'name' | 'peak'>('name');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState<{ row: string; q: number } | null>(null);
  const lastCell = useRef<HTMLButtonElement | null>(null);

  const model = useMemo(() => {
    if (!d) return null;
    // enterprise-wide changes land on every MSC, or stay on a row of their own
    const items: Item[] = d.items.filter(i => types.has(i.change_type)).flatMap(i =>
      spread && ENT.test(i.org) ? d.mscs.map(m => ({ ...i, org: m, ent: true })) : [i]);
    const inQ = (i: Item, q: Q) => { const go = t(i.go_live); return go - TYPE[i.change_type].lead * DAY <= t(q.end) && go + absorb * DAY >= t(q.start); };
    const cellsFor = (list: Item[]) => d.quarters.map(q => score(list.filter(i => inQ(i, q))));
    const ahead = (cells: Cell[]) => Math.max(0, ...cells.filter((_, k) => !d.quarters[k].past).map(c => c.load));
    let rows: Row[] = [];
    if (rowsBy === 'series') {
      const by = new Map<string, Item[]>();
      for (const i of items) by.set(i.series_title, [...(by.get(i.series_title) ?? []), i]);
      rows = [...by.entries()].map(([k, list]) => { const cells = cellsFor(list); return { key: 's:' + k, label: `${k} (${list[0].series})`, level: 0 as const, cells, peak: ahead(cells) }; });
    } else {
      const by = new Map<string, Item[]>();
      for (const i of items) { const p = parentOf(i.org); by.set(p, [...(by.get(p) ?? []), i]); }
      for (const [p, list] of by) {
        const units = [...new Set(list.map(i => i.org))].sort();
        const cells = cellsFor(list);
        rows.push({ key: 'o:' + p, label: p, level: 0, cells, peak: ahead(cells), kids: units.length > 1 ? units.length : 0 });
      }
    }
    rows.sort((a, b) => order === 'peak' ? b.peak - a.peak || a.label.localeCompare(b.label) : a.label.localeCompare(b.label));
    // sub-units under their parent, when it is expanded
    const out: Row[] = [];
    for (const r of rows) {
      out.push(r);
      if (rowsBy === 'org' && r.kids && open.has(r.key)) {
        const units = [...new Set(items.filter(i => parentOf(i.org) === r.label).map(i => i.org))].sort();
        for (const u of units) {
          const cells = cellsFor(items.filter(i => i.org === u));
          out.push({ key: 'u:' + u, label: u === r.label ? `${u} (command level)` : u, level: 1, parent: r.key, cells, peak: ahead(cells) });
        }
      }
    }
    const parents = rows;
    const upcoming = d.quarters.map((q, k) => ({ q, k })).filter(x => !x.q.past);
    const highBy = upcoming.map(({ q, k }) => ({ q, n: parents.filter(r => r.cells[k].load >= 5).length }));
    const peakQ = highBy.reduce((a, x) => (x.n > a.n ? x : a), { q: upcoming[0].q, n: -1 });
    const asOf = t(d.asOf);
    const people12 = d.items.filter(i => types.has(i.change_type) && t(i.go_live) >= asOf && t(i.go_live) < asOf + 365 * DAY).reduce((a, i) => a + i.headcount, 0);
    return { rows: out, parents, highUnits: parents.filter(r => r.peak >= 5).length, peakQ, people12 };
  }, [d, rowsBy, absorb, spread, types, order, open]);

  if (error) return <ErrorBox msg={error} />;
  if (!d || !model) return <Loading />;
  const close = () => { setSel(null); requestAnimationFrame(() => lastCell.current?.focus()); };
  const selRow = sel && model.rows.find(r => r.key === sel.row);
  const toggleType = (k: string) => setTypes(s => { const n = new Set(s); n.has(k) ? n.size > 1 && n.delete(k) : n.add(k); return n; });
  const rowWord = rowsBy === 'org' ? 'organizations' : 'occupational series';

  return (
    <div className="home">
      <div className="vhead">
        <div><h2 className="vt">Change saturation</h2>
          <div className="vsub">How many workforce changes each organization is carrying at once, quarter by quarter, from every project's CM Impact Assessment. Use it to see where change fatigue could set in, before go-live dates are locked. Select a cell to see the changes behind it.</div></div>
      </div>

      <div className="kpi-grid">
        <div className="kpi"><div className="v">{model.highUnits} <small>of {model.parents.length}</small></div><div className="l">{rowWord} reach High or Very high load in at least one quarter from now on</div></div>
        <div className="kpi"><div className="v">{model.peakQ.q.key}</div><div className="l">the coming quarter with the most {rowWord} at High or above ({Math.max(0, model.peakQ.n)})</div></div>
        <div className="kpi"><div className="v">{model.people12.toLocaleString()}</div><div className="l">people reached by changes going live in the next 12 months</div></div>
        <div className="kpi" onClick={() => (location.hash = '#/j1')} style={{ cursor: 'pointer' }}><div className="v">{d.unassessed}</div><div className="l">projects screened at intake as changing work, not yet on the map (no impact assessment yet)</div></div>
      </div>

      <Insights items={[
        { t: <>Risk is scored for each group of people (one occupational series in one unit): a new tool in flight counts 1, a process change 2, a role redesign 3. A load of five or more in one quarter is High. Each row takes its most loaded group.</> },
        ...(d.items.some(i => ENT.test(i.org)) ? [{ t: <>{new Set(d.items.filter(i => ENT.test(i.org)).map(i => i.esh_id)).size} enterprise-wide change{new Set(d.items.filter(i => ENT.test(i.org)).map(i => i.esh_id)).size === 1 ? '' : 's'} {spread ? 'is counted in every MSC' : 'is shown on its own row'}. Change this under “Enterprise-wide”.</> }] : []),
      ]} />

      <Card title={<>Change saturation heatmap <Help title="Reading the heatmap">Each row is an {rowsBy === 'org' ? 'organization (select ▸ to see its sub-units)' : 'occupational series across DLA'}; each column a fiscal quarter. A change is <b>in flight</b> from its preparation before go-live (45 days for a new tool, 60 for a process change, 90 for a role redesign) until the absorption window after go-live has passed. Load is scored for each <b>workforce segment</b> (one occupational series in one unit, the same people meeting every change that reaches them): a new tool counts 1, a process change 2, a role redesign 3. <b>Color</b> always shows change fatigue risk for the row's most loaded segment: Low 1–2, Moderate 3–4, High 5–6, Very high 7 or more. <b>The number</b> shows the measure you pick: that peak load, all changes in flight in the row, or the people they reach. These thresholds are a starting point for HCT to calibrate.</Help></>}
        pad={false} right={
          <span className="ob-toggle" role="group" aria-label="Measure shown in each cell">
            {(Object.keys(MEASURES) as Measure[]).map(m => <button key={m} aria-pressed={measure === m} className={measure === m ? 'on' : ''} onClick={() => setMeasure(m)}>{MEASURES[m]}</button>)}
          </span>}>
        <div className="sat-ctl">
          <label>Rows <select value={rowsBy} onChange={e => { setRowsBy(e.target.value as any); setSel(null); }}><option value="org">Organizations</option><option value="series">Occupational series</option></select></label>
          <label>Order <select value={order} onChange={e => setOrder(e.target.value as any)}><option value="name">By name</option><option value="peak">By highest load ahead</option></select></label>
          <label>Absorption after go-live <select value={absorb} onChange={e => setAbsorb(Number(e.target.value))}><option value={90}>90 days</option><option value={180}>180 days</option></select></label>
          <label className="sat-chk"><input type="checkbox" checked={spread} onChange={e => setSpread(e.target.checked)} /> Enterprise-wide changes count in every MSC</label>
          <span className="sat-types" role="group" aria-label="Change types included">
            {Object.entries(TYPE).map(([k, v]) => <button key={k} aria-pressed={types.has(k)} className={types.has(k) ? 'on' : ''} onClick={() => toggleType(k)}>{v.l}</button>)}
          </span>
        </div>
        <div className="ob-key">Change fatigue risk {BANDS.slice(1).map(b => <span key={b.l} className="sat-k"><i style={{ background: b.bg }} />{b.l}</span>)}<span className="muted">· the outlined column is this quarter</span></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="sat">
            <caption className="sr-only">Change saturation by {rowWord} and fiscal quarter; each cell shows {MEASURES[measure].toLowerCase()} and change fatigue risk</caption>
            <thead><tr><th scope="col" className="sat-rh">{rowsBy === 'org' ? 'Organization' : 'Occupational series'}</th>
              {d.quarters.map(q => <th key={q.key} scope="col" className={(q.current ? 'cur' : '') + (q.past ? ' past' : '')}>{q.key}{q.current && <small>now</small>}</th>)}</tr></thead>
            <tbody>{model.rows.map(r => (
              <tr key={r.key} className={r.level ? 'sub' : ''}>
                <th scope="row" className="sat-rh">
                  {r.kids ? <button className="sat-exp" aria-expanded={open.has(r.key)} aria-label={`${open.has(r.key) ? 'Hide' : 'Show'} ${r.kids} sub-units of ${r.label}`}
                    onClick={() => setOpen(s => { const n = new Set(s); n.has(r.key) ? n.delete(r.key) : n.add(r.key); return n; })}>{open.has(r.key) ? '▾' : '▸'}</button> : <span className="sat-exp-sp" />}
                  <span>{r.label}</span>{r.kids ? <small className="muted"> {r.kids} units</small> : null}
                </th>
                {r.cells.map((c, k) => {
                  const q = d.quarters[k], b = band(c.load), on = sel?.row === r.key && sel.q === k;
                  return (
                    <td key={k} className={(q.current ? 'cur' : '') + (q.past ? ' past' : '')}>
                      {c.changes ? (
                        <button className={'sat-cell' + (on ? ' on' : '')} style={{ background: b.bg, color: b.c }} aria-haspopup="dialog"
                          aria-label={`${r.label}, ${q.key}: ${b.l} risk. Most loaded segment ${c.seg}, load ${c.load}. ${c.changes} change${c.changes === 1 ? '' : 's'} in flight, ${c.people} people.`}
                          title={`${b.l} risk · most loaded: ${c.seg} (load ${c.load})\n${c.changes} change${c.changes === 1 ? '' : 's'} in flight · ${c.people.toLocaleString()} people`}
                          onClick={e => { lastCell.current = e.currentTarget; setSel({ row: r.key, q: k }); }}>{fmt(measure, c)}</button>
                      ) : <span className="sat-none" aria-label={`${r.label}, ${q.key}: nothing in flight`}>·</span>}
                    </td>
                  );
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Card>
      <div className="fine" style={{ marginTop: 8 }}>Counts come from CM Impact Assessments on live and recently scaled projects. Projects without an assessment are not on the map yet.<span className="dm"> The workforce impacts in this demo are synthetic.</span></div>

      {sel && selRow && <Detail row={selRow} q={d.quarters[sel.q]} cell={selRow.cells[sel.q]} absorb={absorb} asOf={d.asOf} onClose={close} />}
    </div>
  );
}
