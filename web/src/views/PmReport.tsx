import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useMeta } from '../App';
import { ErrorBox, Loading, PH_COL, PH_SHORT, d10, money, useAsync } from '../ui';
import { contactLine } from './NextSteps';
import { DraftPanel } from './Drafts';

/* One PM's (or one seat's) transition report: every live project, where it stands, who takes it, what money it needs, and who to see.
   Read top-down: the filter tiles and two charts say where attention is needed; each project is one scannable row that opens to its detail;
   the drafted transition roadmap opens from the row in one click. Built from the record. */

const READY: Record<string, { l: string; c: string; bg: string; d: string }> = {
  NONE: { l: 'No pathway', c: '#9B1B2E', bg: '#FAF0F1', d: 'no transition pathway declared' },
  DECLARED: { l: 'Declared only', c: '#8A6B25', bg: '#F7F0DF', d: 'a pathway is declared, not yet committed by the sponsor' },
  INCOMPLETE: { l: 'Committed, incomplete', c: '#A65E17', bg: '#FBF0E4', d: 'committed, but the receiver, funding line or POM year is missing' },
  COMMITTED: { l: 'Committed', c: '#2F7D5C', bg: '#EDF5F0', d: 'the sponsor committed a receiver and funding line' },
  ACTIVE: { l: 'Running', c: '#1F6E4A', bg: '#EDF5F0', d: 'the handoff is under way' },
};
const R_ORDER = ['NONE', 'DECLARED', 'INCOMPLETE', 'COMMITTED', 'ACTIVE'];
const R_BAR: Record<string, string> = { NONE: '#9B1B2E', DECLARED: '#C9A961', INCOMPLETE: '#D9822B', COMMITTED: '#6BA37E', ACTIVE: '#2F7D5C' };
const ROLE: Record<string, string> = { SPONSOR: 'Sponsor', CO_SPONSOR: 'Co-sponsor', TRANSITION_PARTNER: 'Transition partner' };
const J68C = '#3F90CB', SPC = '#2F7D5C';
const short$ = (v: number) => money(v).replace('.00M', 'M');

type Filter = 'ALL' | 'READY' | 'WAITING' | 'NEEDPATH' | 'LATE' | `R:${string}`;
type Group = 'phase' | 'readiness' | 'none';

export function PmReport({ initial }: { initial: string }) {
  const meta = useMeta();
  const pmArg = new URLSearchParams(initial).get('pm');
  const { data: d, error } = useAsync(() => api<any>('/pm-report' + (pmArg ? `?pm=${pmArg}` : '')), [pmArg, meta.me.id]);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [group, setGroup] = useState<Group>('phase');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [roadmap, setRoadmap] = useState<any | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // printing expands every row, so the PDF handed to leadership carries the full detail
  useEffect(() => {
    if (!d) return;
    const all = () => setOpen(new Set(d.projects.map((p: any) => p.esh_id)));
    addEventListener('beforeprint', all); return () => removeEventListener('beforeprint', all);
  }, [d]);
  const rows = useMemo<any[]>(() => {
    if (!d) return [];
    const needle = q.trim().toLowerCase();
    return d.projects.filter((p: any) => {
      if (needle && !`${p.title} ${p.esh_id} ${p.pm ?? ''} ${p.sponsors.join(' ')}`.toLowerCase().includes(needle)) return false;
      switch (filter) {
        case 'READY': return p.ready;
        case 'WAITING': return p.steps?.some((s: any) => s.others);
        case 'NEEDPATH': return (p.phase ?? 0) >= 2 && !['COMMITTED', 'ACTIVE'].includes(p.readiness);
        case 'LATE': return p.late;
        case 'ALL': return true;
        default: return p.readiness === filter.slice(2);
      }
    });
  }, [d, filter, q]);
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <Loading />;
  const T = d.totals;
  const fy2 = (f: number) => 'FY' + String(f).slice(2);
  const onePm = !!d.pm;
  const whole = d.scope ? d.scope.label : 'Whole J68 portfolio';
  const P: any[] = d.projects;

  const byR = R_ORDER.map(k => ({ k, n: P.filter(p => p.readiness === k).length })).filter(x => x.n);
  const fund = P.reduce((a, p) => ({ tJ: a.tJ + p.funding.thisJ68, tS: a.tS + p.funding.thisSponsor, nJ: a.nJ + p.funding.nextJ68, nS: a.nS + p.funding.nextSponsor }), { tJ: 0, tS: 0, nJ: 0, nS: 0 });
  const fundMax = Math.max(1, fund.tJ + fund.tS, fund.nJ + fund.nS);
  const rowMax = Math.max(1, ...P.map(p => Math.max(p.funding.thisJ68 + p.funding.thisSponsor, p.funding.nextJ68 + p.funding.nextSponsor)));
  const waitingProjects = P.filter(p => p.steps?.some((s: any) => s.others)).length;

  const groups: { k: string; l: string; c?: string; items: any[] }[] = group === 'none' ? [{ k: 'all', l: '', items: rows }]
    : group === 'phase' ? ([...new Set(rows.map((p: any) => (p.phase ?? -1) as number))] as number[]).sort((a, b) => b - a).map(ph => ({ k: 'p' + ph, l: ph < 0 ? 'Phase not confirmed' : PH_SHORT[ph], c: ph < 0 ? '#8A9099' : PH_COL[ph], items: rows.filter(p => (p.phase ?? -1) === ph) }))
    : R_ORDER.map(k => ({ k, l: READY[k].l, c: R_BAR[k], items: rows.filter(p => p.readiness === k) })).filter(g => g.items.length);

  const flip = (id: string) => setOpen(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const Tile = ({ f, n, l, sub, warn }: { f: Filter; n: number | string; l: string; sub?: string; warn?: boolean }) => (
    <button className={'rp-tile' + (filter === f ? ' on' : '') + (warn && Number(n) > 0 ? ' warn' : '')} onClick={() => setFilter(filter === f ? 'ALL' : f)} aria-pressed={filter === f}>
      <b>{n}</b><span>{l}</span>{sub && <small>{sub}</small>}
    </button>
  );

  return (
    <div className="rep">
      <div className="vhead">
        <div>
          <h2 className="vt">Transition report · {d.subject.label}</h2>
          <div className="vsub">
            {onePm && d.scope ? <>{d.pm.name}’s live projects within {d.scope.label}. </> : null}
            Where each live project stands, who takes it, what money it needs, and who to see. Built from the record as of {d10(d.asOf)}.
          </div>
        </div>
        {d.canPick && d.pms.length > 0 && (
          <label className="rep-pick">Program manager
            <select value={d.pm?.id ?? ''} onChange={e => (location.hash = '#/report' + (e.target.value ? '?pm=' + e.target.value : ''))}>
              <option value="">All ({whole})</option>
              {d.pms.map((x: any) => <option key={x.id} value={x.id}>{x.name} ({x.n})</option>)}
            </select>
          </label>
        )}
      </div>
      {msg && <div className="banner ok" onClick={() => setMsg(null)}>{msg}</div>}
      {!P.length ? <div className="mw-empty"><b>No live projects {d.scope ? `for ${d.scope.label}` : 'on record'}.</b></div> : <>

      <div className="rp-tiles">
        <Tile f="ALL" n={T.projects} l="Live projects" sub="show all" />
        <Tile f="READY" n={T.ready} l="Ready for a gate decision" />
        <Tile f="WAITING" n={waitingProjects} l="Waiting on others" sub={`${T.waitingOnOthers} open item${T.waitingOnOthers === 1 ? '' : 's'}`} warn />
        <Tile f="NEEDPATH" n={T.needPath} l="Phase II+ without a committed transition" warn />
        <Tile f="LATE" n={T.late} l="Past the time planned for their phase" warn />
        <div className="rp-tile pom" title={`The POM window opens ${d10(T.pomDate)}`}>
          <b>{T.daysToPom}</b><span>days to the POM window</span>
          <span className="rp-pombar"><i style={{ width: `${Math.max(3, 100 - 100 * T.daysToPom / 365)}%` }} /></span><small>{d10(T.pomDate)}</small>
        </div>
      </div>

      <div className="rp-charts">
        <div className="card rp-chart">
          <div className="rp-ch">Who takes it <span className="hint">transition readiness · click to filter</span></div>
          <div className="rp-rbar">
            {byR.map(x => (
              <button key={x.k} style={{ flexGrow: x.n, background: R_BAR[x.k] }} className={filter === `R:${x.k}` ? 'on' : filter.startsWith('R:') ? 'dim' : ''}
                title={`${READY[x.k].l}: ${x.n} — ${READY[x.k].d}`} onClick={() => setFilter(filter === `R:${x.k}` ? 'ALL' : `R:${x.k}` as Filter)}>{x.n}</button>))}
          </div>
          <div className="rp-leg">{byR.map(x => <span key={x.k}><i style={{ background: R_BAR[x.k] }} />{READY[x.k].l} <b>{x.n}</b></span>)}</div>
        </div>
        <div className="card rp-chart">
          <div className="rp-ch">Who pays <span className="hint">all funding lines on record, {fy2(T.fy)} → {fy2(T.fy + 1)}</span></div>
          {[{ l: fy2(T.fy), j: fund.tJ, s: fund.tS }, { l: fy2(T.fy + 1), j: fund.nJ, s: fund.nS }].map(y => (
            <div key={y.l} className="rp-frow">
              <span className="mono">{y.l}</span>
              <span className="rp-fbar" style={{ width: `${100 * (y.j + y.s) / fundMax}%` }}>
                {y.j > 0 && <i style={{ flexGrow: y.j, background: J68C }} title={`J68 R&D ${short$(y.j)}`} />}
                {y.s > 0 && <i style={{ flexGrow: y.s, background: SPC }} title={`Sponsor ${short$(y.s)}`} />}
              </span>
              <span className="rp-fv">{short$(y.j + y.s)}</span>
            </div>))}
          <div className="rp-leg"><span><i style={{ background: J68C }} />J68 R&D</span><span><i style={{ background: SPC }} />Sponsor (WCF / POM)</span>
            <span className="hint">Healthy projects shift to sponsor money as they near transition.</span></div>
        </div>
      </div>

      <div className="rp-tools">
        <input type="search" placeholder="Find a project, PM or sponsor…" value={q} onChange={e => setQ(e.target.value)} />
        <span className="rp-seg">Group by
          {(['phase', 'readiness', 'none'] as Group[]).map(g => <button key={g} className={group === g ? 'on' : ''} onClick={() => setGroup(g)}>{g === 'phase' ? 'Phase' : g === 'readiness' ? 'Readiness' : 'None'}</button>)}</span>
        <span className="grow" />
        <span className="hint">{rows.length} of {P.length} shown</span>
        {filter !== 'ALL' && <button className="link" onClick={() => setFilter('ALL')}>Clear filter</button>}
        <button className="link" onClick={() => setOpen(new Set(rows.map(p => p.esh_id)))}>Expand all</button>
        <button className="link" onClick={() => setOpen(new Set())}>Collapse all</button>
      </div>

      <div className="rp-list">
        <div className="rp-head"><span /><span>Project</span><span>Next gate</span><span>Who takes it</span><span>Funding {fy2(T.fy)} → {fy2(T.fy + 1)}</span><span /></div>
        {rows.length === 0 && <div className="rp-none">No projects match. <button className="link" onClick={() => { setFilter('ALL'); setQ(''); }}>Show all</button></div>}
        {groups.map(g => (
          <div key={g.k} className="rp-grp">
            {g.l && <div className="rp-gh"><i style={{ background: g.c }} />{g.l}<span>{g.items.length}</span></div>}
            {g.items.map(p => <Row key={p.esh_id} p={p} open={open.has(p.esh_id)} onFlip={() => flip(p.esh_id)} onRoadmap={() => setRoadmap(p)} rowMax={rowMax} onePm={onePm} />)}
          </div>))}
      </div>
      </>}
      <div className="note">“Who takes it” is the transition pathway: the sponsor commits the receiving organization, funding line and (Path B) POM year. Use Print / PDF to hand it to leadership; printing opens every row.</div>
      {roadmap && <DraftPanel kind="transition-roadmap" esh={roadmap.esh_id} me={meta.me.name} canSave={!!roadmap.canEdit}
        onClose={() => setRoadmap(null)} onSaved={t => { setRoadmap(null); setMsg(t); }} />}
    </div>
  );
}

function Row({ p, open, onFlip, onRoadmap, rowMax, onePm }: { p: any; open: boolean; onFlip: () => void; onRoadmap: () => void; rowMax: number; onePm: boolean }) {
  const s = p.steps?.[0];
  const R = READY[p.readiness];
  const warn = p.flags.filter((f: any) => f.tone === 'warn');
  const others = p.steps?.filter((x: any) => x.others).length ?? 0;
  const f = p.funding;
  const bar = (j: number, sp: number, l: string) => (
    <span className="rp-mini" title={`${l}: J68 ${short$(j)} · Sponsor ${short$(sp)}`}>
      <span style={{ width: `${Math.max(j + sp ? 4 : 0, 100 * (j + sp) / rowMax)}%` }}>
        {j > 0 && <i style={{ flexGrow: j, background: J68C }} />}{sp > 0 && <i style={{ flexGrow: sp, background: SPC }} />}
      </span>
    </span>
  );
  return (
    <div className={'rp-row' + (open ? ' open' : '')}>
      <div className="rp-sum" role="button" tabIndex={0} aria-expanded={open} onClick={onFlip} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFlip(); } }}>
        <span className="chev">›</span>
        <span className="rp-p">
          <b title={p.title}>{p.title}</b>
          <span className="rp-meta"><span className="mono">{p.esh_id}</span>{p.status === 'HOLD' && <span className="rp-hold">on hold</span>}{!onePm && p.pm && <> · PM {p.pm}</>}
            {warn.length > 0 && <span className="rp-flags" title={warn.map((x: any) => x.t).join('\n')}>⚠ {warn.length}</span>}</span>
        </span>
        <span className="rp-gate">
          {!p.applicable ? <span className="muted">Phase not confirmed</span>
            : p.ready ? <span className="rp-ready">Gate {p.gate} · ready</span>
            : <>
              <span className="rp-gl">Gate {p.gate} <span className="muted">{p.done}/{p.total}</span>{p.late && <span className="rp-late" title="Past the time planned for this phase">late</span>}</span>
              <span className="rp-pips">{Array.from({ length: p.total }, (_, i) => <i key={i} className={i < p.done ? 'on' : ''} />)}</span>
              {others > 0 && <span className="rp-wait">{others} waiting on others</span>}
            </>}
        </span>
        <span className="rp-who">
          {(p.phase ?? 0) < 2 && !p.pathway ? <span className="muted">Declared at Gate 2</span>
            : <span className="rep-chip" style={{ color: R.c, background: R.bg }} title={R.d}>{R.l}</span>}
          {p.pathway && <span className="rp-meta">{p.pathway.path === 'A_WCF' ? 'Path A · WCF' : `Path B · POM${p.pathway.pom_fy ? ` FY${String(p.pathway.pom_fy).slice(2)}` : ''}`}</span>}
        </span>
        <span className="rp-fund">
          {bar(f.thisJ68, f.thisSponsor, 'This year')}{bar(f.nextJ68, f.nextSponsor, 'Next year')}
          <span className="rp-meta">{short$(f.thisJ68 + f.thisSponsor)} → {short$(f.nextJ68 + f.nextSponsor)}</span>
        </span>
        <span className="rp-act" onClick={e => e.stopPropagation()}>
          <button className="btn sm" onClick={onRoadmap} title="Open the transition roadmap drafted from the record">Roadmap</button>
          <a className="btn sm ghost" href={'#/p/' + p.esh_id} title="Open the project record">Record</a>
        </span>
      </div>
      {open && (
        <div className="rp-det">
          {p.flags.length > 0 && <div className="rp-dflags">{p.flags.map((x: any, i: number) => <span key={i} className={'rep-flag ' + x.tone}>{x.t}</span>)}</div>}
          <div className="rp-dgrid">
            <div><div className="rp-dl">Next step</div>
              {!p.applicable ? <span className="muted">The phase is not confirmed yet.</span>
                : p.ready ? <><b>Gate {p.gate} is ready.</b> <span className="muted">{p.board ? `On the ${p.board.title}, ${d10(p.board.date)}` : 'Not yet on a board docket'}</span></>
                : s ? <>{s.text}<div className="muted">{s.others ? (s.closer.contact ? `Ask ${s.closer.contact.name} (${s.closer.label})` : `Ask ${s.closer.label}`) : 'Yours to close'}</div>
                  {p.steps.length > 1 && <div className="rp-meta">{p.steps.length - 1} more open · {p.steps.filter((x: any) => x.others).length} with others</div>}</> : <span className="muted">No open item.</span>}
            </div>
            <div><div className="rp-dl">Who takes it</div>
              <div><i className="rp-k">Receiver</i> {p.pathway?.receiver ?? <em className="rp-miss">not named</em>}</div>
              <div><i className="rp-k">Funding line</i> {p.pathway?.funding_line ?? <em className="rp-miss">not named</em>}</div>
              {p.pop_end && <div><i className="rp-k">Contract ends</i> {d10(p.pop_end)}</div>}
              <div className="rp-fnum"><span style={{ color: J68C }}>J68</span> {short$(f.thisJ68)} → {short$(f.nextJ68)} · <span style={{ color: SPC }}>Sponsor</span> {short$(f.thisSponsor)} → {short$(f.nextSponsor)}</div>
            </div>
            <div><div className="rp-dl">Who to see</div>
              {p.people.length ? p.people.map((c: any, i: number) => <div key={i}><i className="rp-k">{ROLE[c.role] ?? c.role}</i> {c.name}{c.title ? `, ${c.title}` : ''} · {c.org}</div>)
                : p.sponsors.length ? <div><i className="rp-k">Sponsor</i> {p.sponsors.join(' · ')} <span className="muted">(no named contact)</span></div>
                : <span className="muted">No sponsor on record</span>}
              {s?.others && s.closer.who !== 'SPONSOR' && <div><i className="rp-k">{s.closer.label}</i> {contactLine(s.closer)}</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
