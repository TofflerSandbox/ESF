import { useEffect, useState } from 'react';
import { api, qs } from '../api';
import { useMeta } from '../App';
import { useSort } from '../sort';
import { ErrorBox, Loading, OrgLink, OrgList, PH_COL, PH_NAME, PH_SHORT, d10, go, useAsync, ProgramLink } from '../ui';
import { LaneTable } from './AdoptLaneMap';
import { HubProposal } from './Ownership';

/** Which path the board shows: every project, the standard path only, or the adopt lane (a Hub proposal). */
type Path = 'all' | 'standard' | 'adopt';
const PATHS: [Path, string][] = [['all', 'All paths'], ['standard', 'Standard path'], ['adopt', 'Adopt lane']];

/** The expanded lane: one row per project, sortable. */
function LaneRows({ items, exits }: { items: any[]; exits: boolean }) {
  const meta = useMeta();
  const progName = (c: string | null) => (c ? meta.programs.find(p => p.code === c)?.name ?? c : '—');
  const { sorted, Th } = useSort(items, { key: 'title' }, { program: r => progName(r.program_code), sponsor: r => r.sponsor_list?.[0]?.name ?? null, pop_end: r => (r.pop_end ? new Date(r.pop_end).getTime() : null) });
  if (!items.length) return <div className="empty" style={{ padding: 16 }}>No projects</div>;
  return (
    <div className="lane-rows">
      <table className="list flat rows">
        <thead><tr><Th k="esh_id">ID</Th><Th k="title">Project</Th><Th k="program">Program</Th><Th k="sponsor">Sponsor</Th><Th k="status_code">Status</Th><Th k="pop_end">Contract ends</Th></tr></thead>
        <tbody>{sorted.map(p => (
          <tr key={p.esh_id} onClick={() => go('#/p/' + p.esh_id)} className={p.esf_source === 'SUGGESTED' ? 'sugg' : ''}>
            <td className="mono code">{p.esh_id}</td>
            <td className="ttl">{p.title}{p.pathway === 'ADOPT' && <span className="lane-tag">adopt lane</span>}</td>
            <td className="sm"><ProgramLink code={p.program_code} name={progName(p.program_code)} full /></td>
            <td className="sm">{p.sponsor_list?.length ? <OrgList list={p.sponsor_list} /> : <span className="muted">—</span>}</td>
            <td className="sm nowrap">
              {exits ? <span style={{ color: p.esf_status === 'SUNSET' ? 'var(--red)' : 'var(--slate)', fontWeight: 600 }}>{p.esf_status === 'SUNSET' ? 'Sunset' : 'Descoped'}</span>
                : p.esf_status === 'HOLD' ? <b style={{ color: 'var(--goldD)' }}>On hold</b> : p.esf_source === 'SUGGESTED' ? <span className="muted">Suggested phase</span> : 'Active'}
            </td>
            <td className="mono sm nowrap">{d10(p.pop_end)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

type Lane = { key: string; label: string; items: any[]; color: string; fg: string; dash: string | null; sub: string; skip?: string; adopt?: boolean; pilot?: boolean };

export function Pipeline({ initial = '' }: { initial?: string }) {
  const meta = useMeta();
  const path: Path = (['standard', 'adopt'].includes(new URLSearchParams(initial).get('path') ?? '') ? new URLSearchParams(initial).get('path') : 'all') as Path;
  const adoptView = path === 'adopt';
  const [element, setElement] = useState('');
  const [program, setProgram] = useState('');
  const [onlyConfirmed, setOnlyConfirmed] = useState(false);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<number | null>(null);   // the one expanded lane; null = all lanes at equal width
  useEffect(() => setOpen(null), [path]);
  const { data, error } = useAsync(() => api(`/projects${qs({ fy: meta.latestFy, element, program, source: onlyConfirmed ? 'CONFIRMED' : '' })}`), [element, program, onlyConfirmed]);
  const { data: lane } = useAsync<any>(() => api('/adopt-lane'), []);
  if (error) return <ErrorBox msg={error} />;
  if (!data || !lane) return <Loading />;
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (...xs: any[]) => !terms.length || terms.every(t => xs.join(' ').toLowerCase().includes(t));
  const setPath = (p: Path) => go('#/board' + (p === 'all' ? '' : '?path=' + p));

  // standard and all-paths views: the FY portfolio by ESF phase
  const rows: any[] = (data.rows as any[]).filter(p => match(p.esh_id, p.title, p.pm, p.sponsors, p.program_code, p.element_code) && (path !== 'standard' || p.pathway !== 'ADOPT'));
  // adopt-lane view: every project that is or was on the lane, placed at its step
  const elOf = (code: string | null) => meta.programs.find(p => p.code === code)?.element_code;
  const lp: any[] = (lane.projects as any[]).filter(p => match(p.esh_id, p.title, p.sponsor, p.program_code, p.basis_note)
    && (!program || p.program_code === program) && (!element || elOf(p.program_code) === element));

  const pcard = (p: any) => {
    const col = p.esf_status === 'SUNSET' ? 'var(--red)' : p.esf_status === 'DESCOPED' ? 'var(--slate2)' : PH_COL[p.esf_phase];
    return (
      <div key={p.esh_id} className={'pcard' + (p.esf_source === 'SUGGESTED' ? ' sugg' : '')} style={{ borderLeftColor: col }} onClick={() => go('#/p/' + p.esh_id)}
        title={`${p.title}${p.esf_source === 'SUGGESTED' ? ' — phase suggested from workbook data, not yet confirmed' : ''}`}>
        <div className="code">{p.esh_id}{p.esf_status === 'HOLD' && <span style={{ color: 'var(--goldD)' }}> · HOLD</span>}{p.esf_source === 'SUGGESTED' && <span className="sg">suggested</span>}
          {path === 'all' && p.pathway === 'ADOPT' && <span className="lane-tag" title="On the adopt lane (Hub proposal)">adopt</span>}</div>
        <div className="nm">{p.title}</div>
        <div className="mt"><span>{p.sponsor_list?.[0] ? <OrgLink id={p.sponsor_list[0].id} name={p.sponsor_list[0].name} /> : 'no sponsor'}</span><span className="mono prog"><ProgramLink code={p.program_code} /></span></div>
      </div>
    );
  };
  const acard = (p: any) => {
    const col = p.step === 'LEFT' ? (p.returned_at ? 'var(--slate2)' : 'var(--red)') : PH_COL[p.phase];
    const flag = p.overrun ? <span className="aflag red">past 1.5× time box</span>
      : p.step === 'GATE_A' ? <span className="aflag">ready for Gate A</span>
      : p.step === 'GATE_3' ? <span className="aflag">ready for Gate 3</span>
      : p.step === 'LEFT' ? <span className="aflag grey">{p.returned_at ? 'returned to standard' : 'stopped'}</span> : null;
    return (
      <div key={p.esh_id} className="pcard acard" style={{ borderLeftColor: col }} onClick={() => go('#/p/' + p.esh_id)} title={p.title}>
        <div className="code">{p.esh_id}{flag}</div>
        <div className="nm">{p.title}</div>
        <div className="why">{meta.adoptBasis[p.basis] ?? p.basis}</div>
        {p.phase === 3 && p.step !== 'LEFT' && <div className="pbar" title={`${p.months} of ${p.pilot_months} months in pilot`}>
          <span style={{ width: `${Math.min(100, (p.months / p.pilot_months) * 100)}%`, background: p.overrun ? 'var(--red)' : p.months > p.pilot_months ? 'var(--goldD)' : PH_COL[3] }} />
          <em>{p.months} / {p.pilot_months} mo</em></div>}
        {p.phase === 0 && p.step === 'STAGE0' && <div className="why sub">{p.open} criteri{p.open === 1 ? 'on' : 'a'} open for Gate A</div>}
        <div className="mt"><span>{p.sponsor ?? 'no sponsor'}</span><span className="mono prog">{p.program_code}</span></div>
      </div>
    );
  };

  let lanes: Lane[];
  if (adoptView) {
    const at = (...s: string[]) => lp.filter(p => s.includes(p.step));
    const s0 = at('STAGE0', 'GATE_A'), pilot = at('PILOT', 'GATE_3'), past = at('PAST');
    const ready = (xs: any[]) => xs.filter(p => p.ready).length;
    lanes = [
      { key: '0', label: 'Stage 0', items: s0, color: PH_COL[0], fg: '#fff', dash: '#/gates/0', adopt: true, sub: `Toward Gate A · ${ready(s0)} ready` },
      { key: '1', label: 'Phase I', items: [], color: '#B9B4AB', fg: '#fff', dash: null, sub: 'Skipped', skip: 'Gate A asks for what feasibility would show: in production elsewhere, an estimated value case, an authorization path.' },
      { key: '2', label: 'Phase II', items: [], color: '#B9B4AB', fg: '#fff', dash: null, sub: 'Skipped', skip: 'Nothing to prototype; the product exists. Its fit at DLA is tested in the pilot.' },
      { key: '3', label: 'Phase III', items: pilot, color: PH_COL[3], fg: '#fff', dash: '#/gates/3', adopt: true, pilot: true, sub: `Pilot · ${ready(pilot)} ready for Gate 3` },
      { key: '4', label: 'Phase IV', items: past.filter(p => p.phase === 4), color: PH_COL[4], fg: '#fff', dash: '#/phase/4', adopt: true, sub: 'Transition, unchanged' },
      { key: '5', label: 'Stage 5', items: past.filter(p => p.phase === 5), color: PH_COL[5], fg: '#16233C', dash: '#/phase/5', adopt: true, sub: 'At scale, unchanged' },
      { key: 'left', label: 'Left the lane', items: at('LEFT'), color: '#5E5A55', fg: '#fff', dash: null, adopt: true, sub: 'Returned or stopped' },
    ];
  } else {
    const cols = [0, 1, 2, 3, 4, 5].map(ph => ({ ph, items: rows.filter(p => p.esf_phase === ph && (ph === 5 ? p.esf_status === 'AT_SCALE' : ['ACTIVE', 'HOLD'].includes(p.esf_status))) }));
    const exits = rows.filter(p => p.esf_status === 'SUNSET' || p.esf_status === 'DESCOPED');
    lanes = [
      ...cols.map(c => ({ key: String(c.ph), label: PH_SHORT[c.ph], items: c.items, color: PH_COL[c.ph], fg: c.ph === 5 ? '#16233C' : '#fff', dash: '#/phase/' + c.ph,
        sub: `${PH_NAME[c.ph]} · ${c.items.filter(p => p.esf_source === 'CONFIRMED').length} confirmed` })),
      { key: 'exits', label: 'Managed exits', items: exits, color: '#5E5A55', fg: '#fff', dash: '#/exits', sub: 'Sunset + descoped' },
    ];
  }
  const shown = adoptView ? lp.length : rows.length, total = adoptView ? lane.projects.length : data.rows.length;
  const onLane = (data.rows as any[]).filter(p => p.pathway === 'ADOPT').length;

  return (
    <>
      <div className="vhead">
        <div><h2 className="vt">Pipeline</h2>
          <div className="vsub">{adoptView
            ? <>The adopt lane, an expedited path for work that needs proving at DLA, not inventing. Gate A replaces Gates 0 and 1, Phases I and II are skipped, and a pilot of 6 months or less runs in Phase III before the unchanged Gate 3. <HubProposal /></>
            : <>FY{meta.latestFy} portfolio by ESF phase{path === 'standard' ? ', standard path only' : ''}. Click a phase to expand it and read its projects; click it again to see every phase. Dashed cards are unconfirmed suggestions.</>}</div></div>
        <div className="pathsw" role="radiogroup" aria-label="Path">
          {PATHS.map(([k, l]) => <button key={k} role="radio" aria-checked={path === k} className={path === k ? 'on' : ''} onClick={() => setPath(k)}>
            {l}{k === 'adopt' && <em title="Projects on the adopt lane now">{onLane}</em>}</button>)}
        </div>
      </div>
      <div className="fbar">
        <input type="search" className="search" placeholder="Find a project — title, ESH ID, PM, sponsor…" value={search} onChange={e => setSearch(e.target.value)} autoFocus />
        <select value={element} onChange={e => { setElement(e.target.value); setProgram(''); }}><option value="">Element: all</option>{meta.elements.map(e => <option key={e.code} value={e.code}>{e.code}</option>)}</select>
        <select value={program} onChange={e => setProgram(e.target.value)}><option value="">Program: all</option>{meta.programs.filter(p => !element || p.element_code === element).map(p => <option key={p.code} value={p.code}>{p.code} — {p.name}</option>)}</select>
        {!adoptView && <label className="chk"><input type="checkbox" checked={onlyConfirmed} onChange={e => setOnlyConfirmed(e.target.checked)} /> Confirmed only</label>}
        {adoptView && lane.synthetic && <span className="syn" title="Synthetic demo data — generated by npm run synth, not reported by DLA">SYNTHETIC</span>}
        <span className="cnt">{terms.length || (adoptView && (element || program)) ? `${shown} of ${total} match` : `${shown} projects`}</span>
      </div>
      <div id="board" className={(open != null ? 'focus' : '') + (adoptView ? ' lanev' : '')}
        style={open != null ? { gridTemplateColumns: lanes.map((_, i) => (i === open ? 'minmax(0,1fr)' : '52px')).join(' ') } : undefined}>
        {lanes.map((l, i) => {
          const isOpen = open === i, isMini = open != null && !isOpen;
          if (l.skip) return (
            <div key={l.key} className={'col skip' + (isMini ? ' mini' : '')}>
              <div className="colh band" style={{ ['--ph' as any]: l.color, ['--phfg' as any]: l.fg }}>
                <div className="t"><span className="nm">{l.label}</span></div><div className="s">{l.sub}</div>
              </div>
              {!isMini && <div className="cards"><div className="skipnote">{l.skip}</div></div>}
            </div>
          );
          return (
            <div key={l.key} className={'col' + (isOpen ? ' wide' : '') + (isMini ? ' mini' : '')}>
              <button className="colh band" onClick={() => setOpen(isOpen ? null : i)} aria-expanded={isOpen}
                title={isOpen ? 'Click to show all phases again' : `Click to expand ${l.label}`}
                style={{ ['--ph' as any]: l.color, ['--phfg' as any]: l.fg }}>
                <div className="t"><span className="nm">{l.label}</span><span className="cnt">{l.items.length}</span></div>
                <div className="s">{l.sub}</div>
                {isOpen && <span className="bandx">{l.dash && <span className="lnk" role="link" onClick={e => { e.stopPropagation(); go(l.dash!); }}>{l.key === 'exits' ? 'Exits dashboard →' : l.dash.startsWith('#/gates') ? 'Gate dashboard →' : 'Phase dashboard →'}</span>}<span>Show all phases ✕</span></span>}
              </button>
              {isOpen ? (l.adopt ? <div className="lane-rows"><LaneTable rows={l.items} basis={meta.adoptBasis} pilot={l.pilot} /></div> : <LaneRows items={l.items} exits={l.key === 'exits'} />)
                : !isMini && <div className="cards">{l.items.length ? l.items.map(p => (l.adopt ? acard(p) : pcard(p))) : <div className="empty">No projects</div>}</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}
