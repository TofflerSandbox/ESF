import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useSort } from '../sort';
import { Card, ErrorBox, Help, Insights, Loading, d10, useAsync } from '../ui';
import { HubProposal } from './Ownership';

/* Stakeholder obligations: the ESF matrix of who owes what at each gate, tracked live against every project.
   Presented as facts with their counts, in the ESF's own order. Nothing is ranked; readers sort if they want to. */

const CODE: Record<string, { c: string; bg: string; l: string }> = {
  K: { c: '#fff', bg: '#16233C', l: 'Key decision' }, R: { c: '#fff', bg: '#3F6FA0', l: 'Required' },
  O: { c: '#16233C', bg: '#DCE7F3', l: 'Optional' }, 'O*': { c: '#16233C', bg: '#F1E3BF', l: 'Escalation only' }, '—': { c: '#6B7280', bg: 'transparent', l: 'Not applicable' },
};
const GATES: [string, string][] = [['Gate 0', 'Intake'], ['Gate 1', 'Phase I exit'], ['Gate 2', 'Phase II exit'], ['Gate 3', 'Commitment gate'], ['Gate 4', 'Handoff'], ['Stage 5', 'After transition']];
const gateName = (g: number) => `${GATES[g][0]} · ${GATES[g][1]}`;
/** one hue, lighter to darker with the share delivered: shows the amount without passing judgment */
const shade = (pct: number) => `rgba(39,86,143,${(0.06 + 0.34 * pct / 100).toFixed(3)})`;

function cellLabel(actor: string, g: number, c: any) {
  const base = `${actor}, ${gateName(g)}: ${CODE[c.code]?.l ?? c.code}${c.proposal ? ', Hub proposal' : ''}`;
  if (!c.tracked) return `${base}. Not tracked in the Hub.`;
  if (c.pct == null) return `${base}. ${c.open.length} decision${c.open.length === 1 ? '' : 's'} open.`;
  return `${base}. Delivered for ${c.met} of ${c.working} project${c.working === 1 ? '' : 's'} now at this gate.`;
}

function Spark({ v, label }: { v: number[]; label: string }) {
  const max = Math.max(1, ...v), w = 84, h = 22, bw = w / v.length;
  return (
    <svg width={w} height={h} role="img" aria-label={label} className="ob-spark">
      {v.map((n, i) => <rect key={i} x={i * bw + 1} y={h - (n / max) * (h - 2)} width={bw - 2} height={Math.max(n ? 1.5 : 0, (n / max) * (h - 2))} rx={1.5} />)}
    </svg>
  );
}

/** The details for one cell, in a side panel. Opens with focus on its close button; Escape or ✕ returns focus to the cell. */
function Detail({ d, sel, onClose }: { d: any; sel: { a: number; g: number }; onClose: () => void }) {
  const r = d.rows[sel.a], cell = r.cells[sel.g];
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose); onCloseRef.current = onClose;
  useEffect(() => {
    closeRef.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [sel.a, sel.g]);
  // open items grouped by sponsoring organization, each group in the order items reached this gate
  const groups = new Map<string, any[]>();
  for (const o of cell.open) { const k = o.sponsor ?? 'No sponsor recorded'; groups.set(k, [...(groups.get(k) ?? []), o]); }
  const sortedGroups = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  for (const [, list] of sortedGroups) list.sort((a: any, b: any) => (a.since ?? '').localeCompare(b.since ?? ''));
  return (
    <div className="ob-back" onClick={onClose}>
      <aside className="ob-panel" role="dialog" aria-modal="true" aria-labelledby="ob-panel-h" onClick={e => e.stopPropagation()}>
        <div className="ob-ph">
          <div>
            <div className="ob-pk">{gateName(sel.g)}</div>
            <h3 id="ob-panel-h">{r.actor}</h3>
            <span className="ocode big" style={{ background: CODE[cell.code].bg, color: CODE[cell.code].c }}>{CODE[cell.code].l}</span>{cell.proposal && <HubProposal />}
          </div>
          <button ref={closeRef} className="as-x" onClick={onClose} aria-label="Close details">✕</button>
        </div>
        <div className="ob-pb">
          <p className="ob-tip">{cell.tip}</p>
          {cell.esf && <p className="sub"><b>The ESF today ({CODE[cell.esf[0]]?.l ?? cell.esf[0]}):</b> {cell.esf[1]}</p>}
          {cell.tracked ? (<>
            {cell.evidence.length > 0 && <p className="sub"><b>What the Hub records:</b> {cell.evidence.join(' · ')}</p>}
            {cell.pct != null && (
              <div className="ob-count"><b>{cell.met}</b> of <b>{cell.working}</b> project{cell.working === 1 ? '' : 's'} now at this gate have it on record
                <span className="ob-bar" aria-hidden="true"><i style={{ width: `${cell.pct}%` }} /></span></div>
            )}
            <h4 className="ob-h4">{cell.pct == null ? `Decisions open (${cell.open.length})` : `Open items (${cell.open.length})`}</h4>
            {cell.open.length === 0 && <p className="note">Nothing open.</p>}
            {sortedGroups.map(([org, list]) => (
              <section key={org} className="ob-grp" aria-label={`${org}: ${list.length} open`}>
                <div className="ob-gh"><b>{org}</b><span>{list.length}</span></div>
                <ul>{list.map((o: any) => (
                  <li key={o.esh_id}><a href={'#/p/' + o.esh_id}><span className="mono">{o.esh_id}</span> {o.title.length < 3 ? `${o.title} (title to correct in the data call)` : o.title}</a>
                    <span className="sub">{o.owes}{o.pm ? ` · PM ${o.pm}` : ''}{o.since ? ` · at this gate since ${d10(o.since)}` : ''}</span></li>
                ))}</ul>
              </section>
            ))}
          </>) : <p className="note">The Hub doesn't record evidence for this obligation yet; it's shown for reference.</p>}
        </div>
      </aside>
    </div>
  );
}

export function Obligations() {
  const { data: d, error } = useAsync(() => api('/obligations'), []);
  const [view, setView] = useState<'delivery' | 'rule'>('delivery');
  const [sel, setSel] = useState<{ a: number; g: number } | null>(null);
  const lastCell = useRef<HTMLButtonElement | null>(null);
  const orgs = (d?.byOrg ?? []).filter((o: any) => !o.rd);
  const { sorted, Th } = useSort<any>(orgs, { key: 'name', dir: 1 }, { signed: (o: any) => o.pct ?? -1, recent: (o: any) => o.trend.reduce((a: number, n: number) => a + n, 0) });
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <Loading />;
  const co = d.rows.find((r: any) => r.key === 'COSPONSOR');
  const g3 = co?.cells[3];
  const rd = d.byOrg.filter((o: any) => o.rd);
  const close = () => { setSel(null); requestAnimationFrame(() => lastCell.current?.focus()); };
  const tmax = Math.max(1, ...d.trend);

  const OrgRow = ({ o }: { o: any }) => {
    const total = o.delivered + o.owed;
    return (
      <tr>
        <td className="ttl"><a href={'#/org/' + o.id}>{o.name}</a></td>
        <td className="num mono">{o.projects}</td>
        <td className="ob-signed">{total ? <><span className="mono">{o.delivered} / {total}</span><span className="ob-bar" aria-hidden="true"><i style={{ width: `${100 * o.delivered / total}%` }} /></span></> : <span className="muted">—</span>}</td>
        <td className="num mono">{o.owed || '—'}</td>
        <td className="num mono">{o.declined || '—'}</td>
        <td><Spark v={o.trend} label={`${o.name} signatures by quarter, ${d.quarters.map((q: string, i: number) => `${q}: ${o.trend[i]}`).join(', ')}`} /></td>
      </tr>
    );
  };

  return (
    <div className="home">
      <div className="vhead">
        <div><h2 className="vt">Stakeholder obligations</h2>
          <div className="vsub">Who owes what to the process at each gate: the ESF Stakeholder Obligation Matrix, tracked against every project working toward a gate. Select a cell to see what is on record and what is still open.</div></div>
      </div>

      {g3 && <Insights items={[
        { t: <>At the commitment gate (Gate 3), co-sponsors have signed the funding commitment for <b>{g3.met} of {g3.working}</b> projects.</> },
        { t: <>{d.trend.reduce((a: number, n: number) => a + n, 0)} sponsor signatures recorded over the last six quarters ({d.quarters[0]} to {d.quarters[d.quarters.length - 1]}).</> },
      ]} />}

      <Card title={<>The matrix <Help title="Reading the matrix">The ESF assigns each actor a role at each gate: <b>Key decision</b> (cannot be delegated), <b>Required</b> participation, <b>Optional</b>, or <b>Escalation only</b>. In the <b>Delivery</b> view, each cell shows how many projects now at that gate have the obligation on record, out of how many; darker means a larger share. <b>The ESF rule</b> view shows the roles alone. ✚ marks a Hub proposal: after transition, R&D, the owner, J8 and J1 keep obligations until the value is proven.</Help></>}
        pad={false} right={
          <span className="ob-toggle" role="group" aria-label="Matrix view">
            <button aria-pressed={view === 'delivery'} className={view === 'delivery' ? 'on' : ''} onClick={() => setView('delivery')}>Delivery</button>
            <button aria-pressed={view === 'rule'} className={view === 'rule' ? 'on' : ''} onClick={() => setView('rule')}>The ESF rule</button>
          </span>}>
        <div className="ob-key">{view === 'delivery'
          ? <>Each cell: projects with the obligation on record / projects now at that gate. <span className="ob-ramp" aria-hidden="true"><i style={{ background: shade(0) }} /><i style={{ background: shade(50) }} /><i style={{ background: shade(100) }} /></span> lighter to darker as more is on record.</>
          : <>{Object.entries(CODE).filter(([k]) => k !== '—').map(([k, v]) => <span key={k} className="ob-kitem"><span className="ocode" style={{ background: v.bg, color: v.c }}>{k}</span>{v.l}</span>)}</>}</div>
        <div style={{ overflowX: 'auto' }}>
          <table className="omatrix ob">
            <caption className="sr-only">ESF stakeholder obligations by actor and gate{view === 'delivery' ? ', with delivery counts for projects now at each gate' : ''}</caption>
            <thead><tr><th scope="col">Actor</th>{GATES.map(([g, l], i) => <th key={i} scope="col" className={i === 3 ? 'ob-commit' : ''}><span className="ob-g">{g}</span><span className="ob-gl">{l}</span></th>)}</tr></thead>
            <tbody>{d.rows.map((r: any, ai: number) => (
              <tr key={r.key}>
                <th scope="row" className="actor">{r.actor}{r.hub && <span className="j1tag">HUB</span>}</th>
                {r.cells.map((c: any, gi: number) => {
                  if (c.code === '—') return <td key={gi} className={'na' + (gi === 3 ? ' ob-commit' : '')}><span className="muted" aria-label="Not applicable">—</span></td>;
                  const on = sel?.a === ai && sel?.g === gi;
                  const delivery = view === 'delivery' && c.tracked;
                  return (
                    <td key={gi} className={(gi === 3 ? 'ob-commit' : '') + (c.proposal ? ' prop' : '')}>
                      <button className={'ob-cell' + (on ? ' on' : '')} aria-haspopup="dialog" aria-label={cellLabel(r.actor, gi, c)}
                        style={delivery && c.pct != null ? { background: shade(c.pct) } : undefined}
                        onClick={e => { lastCell.current = e.currentTarget; setSel({ a: ai, g: gi }); }}>
                        {delivery && c.pct != null ? <><span className="ob-n">{c.met}<span> / {c.working}</span></span><span className="ob-sub">{CODE[c.code].l}</span></>
                          : delivery ? <><span className="ob-n">{c.open.length}</span><span className="ob-sub">decision{c.open.length === 1 ? '' : 's'} open</span></>
                          : <><span className="ocode" style={{ background: CODE[c.code].bg, color: CODE[c.code].c }}>{c.code}</span><span className="ob-sub">{CODE[c.code].l}{view === 'delivery' ? ' · not tracked' : ''}</span></>}
                        {c.proposal && <span className="opropmark" aria-hidden="true">✚</span>}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Card>

      <div className="grid2" style={{ marginTop: 14, gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)' }}>
        <Card title={<>Sponsoring organizations <Help title="Sponsoring organizations">For each sponsoring organization: its live projects, how many of the co-sponsor obligations due at their current gate are on record (LOI, reaffirmation, the Gate 3 funding signature, Gate 4 acceptance), how many are open now, how many times a project it sponsored ended at Gate 3 because the sponsor withdrew or no one took ownership, and signatures recorded each quarter. Sorted by name; select a column to sort by it.</Help></>} pad={false}>
          <div style={{ overflowX: 'auto', maxHeight: 520, overflowY: 'auto' }}>
            <table className="list flat ob-orgs">
              <thead><tr><Th k="name">Organization</Th><Th k="projects" num>Live projects</Th><Th k="signed" num>On record</Th><Th k="owed" num>Open now</Th><Th k="declined" num>Ended at Gate 3</Th><Th k="recent" num>By quarter</Th></tr></thead>
              <tbody>{sorted.map((o: any) => <OrgRow key={o.name} o={o} />)}</tbody>
              {rd.length > 0 && <tbody className="ob-rd">
                <tr><td colSpan={6} className="ob-rdh">R&D office: J68 sponsors its own internal projects, so it is shown apart from the sponsoring organizations.</td></tr>
                {rd.map((o: any) => <OrgRow key={o.name} o={o} />)}
              </tbody>}
            </table>
          </div>
        </Card>
        <Card title="Signatures by quarter">
          <div className="ob-trend" role="img" aria-label={`Sponsor signatures recorded by quarter: ${d.quarters.map((q: string, i: number) => `${q} ${d.trend[i]}`).join(', ')}`}>
            {d.trend.map((n: number, i: number) => (
              <div key={i} className="ob-tcol"><span className="ob-tv">{n}</span><span className="ob-tb" style={{ height: `${Math.max(4, 100 * n / tmax)}%` }} /><span className="ob-tl">{d.quarters[i]}</span></div>
            ))}
          </div>
          <p className="note">Gate criteria signed by sponsoring organizations, by the fiscal quarter they were recorded. {d.quarters[d.quarters.length - 1]} is the quarter to date.</p>
        </Card>
      </div>
      <div className="fine" style={{ marginTop: 8 }}>The J1 row and the ✚ obligations after transition are Hub additions to the ESF matrix.<span className="dm"> Delivery figures rest on synthetic criteria evidence in this demo.</span></div>

      {sel && <Detail d={d} sel={sel} onClose={close} />}
    </div>
  );
}
