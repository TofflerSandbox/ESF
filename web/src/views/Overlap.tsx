import { useEffect, useState } from 'react';
import { api } from '../api';
import { useMeta } from '../App';
import { Card, ErrorBox, Help, Loading, PhaseChip, ProgramLink, Syn, d10, money, useAsync } from '../ui';
import { HubProposal } from './Ownership';

const KIND_C: Record<string, string> = { FOLLOW_ON: '#27568F', DUPLICATE: '#CE0F3E', RELATED: '#2F7D5C', PLANNED: '#6B3FA0', NOT_RELATED: '#8A8378' };
const KIND_L: [string, string][] = [['FOLLOW_ON', 'Follow-on'], ['DUPLICATE', 'Duplicate record'], ['RELATED', 'Related'], ['PLANNED', 'Planned overlap'], ['NOT_RELATED', 'Not related']];
const Score = ({ s, strong }: { s: number; strong: boolean }) => (
  <span className="ov-score" title={`Similarity ${Math.round(100 * s)}%${strong ? ' (likely overlap)' : ''}`}>
    <span className="mini-track"><span style={{ width: `${Math.round(100 * Math.min(1, s))}%`, background: strong ? '#CE0F3E' : '#C9A961' }} /></span>
    <span className="mono sm">{Math.round(100 * s)}%</span>
  </span>
);
const Why = ({ why, same }: { why: string[]; same?: boolean }) => (
  <span className="ov-why">{same && <span className="ov-same">same effort name</span>}{why.map(w => <span key={w}>{w}</span>)}</span>
);

/** Link or dismiss: the decision form shared by the record card and the Overlaps page. */
function Resolve({ esh, other, onDone }: { esh: string; other: string; onDone: () => void }) {
  const [kind, setKind] = useState('');
  const [dir, setDir] = useState('THIS_CONTINUES');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  if (!kind) return (
    <span className="ov-acts">
      {KIND_L.map(([k, l]) =>
        <button key={k} className="chip-btn" style={{ borderColor: KIND_C[k], color: KIND_C[k] }} onClick={e => { e.stopPropagation(); setKind(k); }}>{l}</button>)}
    </span>
  );
  const needNote = kind === 'DUPLICATE' || kind === 'NOT_RELATED' || kind === 'PLANNED';
  return (
    <span className="inline-form" onClick={e => e.stopPropagation()}>
      {kind === 'FOLLOW_ON' && <select value={dir} onChange={e => setDir(e.target.value)}><option value="THIS_CONTINUES">{esh} continues {other}</option><option value="THIS_IS_CONTINUED">{other} continues {esh}</option></select>}
      <input placeholder={needNote ? 'Why (required)' : 'Note (optional)'} value={note} onChange={e => setNote(e.target.value)} />
      <button className="btn sm" onClick={async () => {
        setErr(null);
        try { await api(`/projects/${esh}/links`, { method: 'POST', body: { other, kind, ...(kind === 'FOLLOW_ON' ? { direction: dir } : {}), note: note.trim() || null } }); onDone(); }
        catch (e: any) { setErr(String(e.message)); }
      }}>Save</button>
      <button className="btn sm ghost" onClick={() => setKind('')}>Cancel</button>
      {err && <span className="err sm">{err}</span>}
    </span>
  );
}

/* ── on the project record ── */
export function RelatedWork({ esh }: { esh: string }) {
  const { data: d, error, reload } = useAsync(() => api(`/projects/${esh}/overlaps`), [esh]);
  const [showAll, setShowAll] = useState(false);
  if (error) return <ErrorBox msg={error} />;
  if (!d) return null;
  const open = d.candidates.filter((c: any) => !c.link);
  const shown = showAll ? open : open.slice(0, 4);
  const unlink = async (id: number) => { await api(`/links/${id}`, { method: 'DELETE' }); reload(); };
  if (!d.links.length && !open.length && !d.lineage.length) return null;
  return (
    <Card title={<>Related work <Help title="Related work">Projects whose titles and descriptions cover the same ground, found by the Hub across the whole inventory. Link them (follow-on, duplicate record, related) or dismiss the flag (not related). At Gate 0 the ESF asks for "no disqualifying duplication"; the Hub checks it: likely overlaps must be resolved first.</Help></>}
      right={d.unresolvedStrong.length ? <b style={{ color: 'var(--red)' }}>{d.unresolvedStrong.length} likely overlap{d.unresolvedStrong.length === 1 ? '' : 's'} to resolve</b> : <span className="hint">{d.candidates.length} similar project{d.candidates.length === 1 ? '' : 's'}</span>}>
      {d.lineage.length > 1 && (
        <div className="ov-lineage">
          {d.lineage.map((x: any, i: number) => (
            <span key={x.id} className="ov-step">
              {i > 0 && <span className="ov-arrow">→</span>}
              <a href={'#/p/' + x.esh_id} className={x.esh_id === esh ? 'on' : ''} title={x.title}><b className="mono">{x.esh_id}</b><span>{x.title}</span><PhaseChip p={x} /></a>
            </span>
          ))}
        </div>
      )}
      {d.links.map((l: any) => (
        <div key={l.id} className="ov-link" style={{ borderLeftColor: KIND_C[l.kind] }}>
          <span className="ov-kind" style={{ color: KIND_C[l.kind] }}>{l.role}</span>
          <a href={'#/p/' + l.other.esh_id}><b className="mono">{l.other.esh_id}</b> {l.other.title}</a> <PhaseChip p={l.other} />
          {l.note && <div className="sub">{l.note} · {l.created_by}, {d10(l.created_at)} <Syn on={l.synthetic} /></div>}
          {d.canLink && <button className="link" onClick={() => unlink(l.id)}>remove</button>}
        </div>
      ))}
      {open.length > 0 && <div className="lbl" style={{ marginTop: 8 }}>Possible overlaps, not yet reviewed</div>}
      {shown.map((c: any) => (
        <div key={c.id} className={'ov-cand' + (c.strong ? ' strong' : '')}>
          <div className="row">
            <a href={'#/p/' + c.esh_id}><b className="mono">{c.esh_id}</b> {c.title}</a>
            <Score s={c.score} strong={c.strong} />
          </div>
          <div className="sub"><PhaseChip p={c} /> <ProgramLink code={c.program_code} /> · first in FY{c.first_fy ?? '—'} <Why why={c.why} same={c.sameName} /></div>
          {d.canLink && <Resolve esh={esh} other={c.esh_id} onDone={reload} />}
        </div>
      ))}
      {open.length > 4 && <button className="as-link" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${open.length}`}</button>}
    </Card>
  );
}

/* ── the page ──
   Two modes on one page. Explore (everyone): search the portfolio for overlap, see it by program and by topic, and browse the
   overlaps already known, including planned ones, which are a feature of the portfolio rather than an error. Review: the PM of
   either project decides each overlap; the J68 admin sees every PM's queue. */
const LANES: Record<string, { l: string; d: string }> = {
  CONCURRENT: { l: 'Concurrent efforts', d: 'Both projects are active. The real duplication risk: two teams may be paying for the same work.' },
  SAME: { l: 'Possibly the same record', d: 'Same effort name, or near-identical text in one program, often re-entered in a later data call. Confirming cleans up the record and the totals.' },
  PRIOR: { l: 'Build on prior work', d: 'An active project that resembles finished, fielded or stopped work. Read what happened before.' },
  REVIEWED: { l: 'Decided', d: 'Linked or dismissed by a PM or the J68 admin.' },
};
const SIM: Record<string, [string, string, string]> = {
  VERY: ['Very similar', '#B3261E', '#FBE9EC'], SIMILAR: ['Similar', '#8A6B25', '#F7F0DF'], RELATED: ['Related', '#525B69', '#EDEBE4'],
};
const SimTag = ({ sim, score }: { sim: string; score: number }) => (
  <span className="ovx-sim" style={{ color: SIM[sim][1], background: SIM[sim][2] }} title={`Text similarity ${Math.round(100 * score)} out of 100. It measures shared wording and topics, not the probability of a duplicate.`}>{SIM[sim][0]}</span>
);
const fyRange = (fys: number[]) => !fys.length ? '' : fys.length === 1 ? `FY${fys[0]}` : `FY${fys[0]}–${String(fys[fys.length - 1]).slice(-2)}`;
const qs = () => new URLSearchParams(location.hash.split('?')[1] ?? '');

function stake(p: any) {
  if (p.lane === 'CONCURRENT' || (p.lane === 'REVIEWED' && p.live === 'LIVE'))
    return p.atRisk > 0 ? <>Both funded in {fyRange(p.sharedFys)}: up to <b>{money(p.atRisk)}</b> spent in parallel</> : p.sharedFys.length ? <>Both funded in {fyRange(p.sharedFys)}</> : <>Not funded in the same years</>;
  if (p.lane === 'SAME') return p.doubleCount > 0 ? <>If one effort, <b>{money(p.doubleCount)}</b> may be counted twice in portfolio totals</> : <>Same effort recorded twice?</>;
  return <>{p.b.total ? <><b>{money(p.b.total)}</b> invested before · </> : null}{p.b.outcome}</>;
}

function Side({ x, prior }: { x: any; prior?: boolean }) {
  return (
    <div className="ovx-side">
      <a href={'#/p/' + x.esh_id} onClick={e => e.stopPropagation()}><b className="mono">{x.esh_id}</b> {x.title}</a>
      <span className="sub"><PhaseChip p={x} /> <ProgramLink code={x.program_code} /> · FY{x.first_fy}{x.last_fy && x.last_fy !== x.first_fy ? `–${String(x.last_fy).slice(-2)}` : ''}{x.total ? ` · ${money(x.total)}` : ''}{x.pm ? ` · PM ${x.pm}` : ''}</span>
      {prior && <span className="sub"><b>{x.outcome}</b></span>}
    </div>
  );
}

function PairRow({ p, onOpen, sel, onSel }: { p: any; onOpen: () => void; sel?: boolean; onSel?: (v: boolean) => void }) {
  return (
    <div className={'ovx-row' + (p.lane === 'CONCURRENT' && p.strong ? ' hot' : '') + (sel ? ' sel' : '')} onClick={onOpen} role="button" tabIndex={0} onKeyDown={e => e.key === 'Enter' && onOpen()}>
      {onSel && <input type="checkbox" className="ovx-cb" checked={!!sel} onClick={e => e.stopPropagation()} onChange={e => onSel(e.target.checked)} aria-label={`Select ${p.a.esh_id} and ${p.b.esh_id}`} />}
      <div className="ovx-pp">
        <Side x={p.a} />
        <div className="ovx-mid"><SimTag sim={p.sim} score={p.score} />{p.link ? <b style={{ color: KIND_C[p.link.kind] }}>{KIND_L.find(k => k[0] === p.link.kind)?.[1]}</b> : <span className="ovx-arrow">⇄</span>}</div>
        <Side x={p.b} prior={p.live === 'PRIOR'} />
      </div>
      <div className="ovx-meta">
        <span className="ovx-stake">{stake(p)}</span>
        {p.blocks.length > 0 && <span className="ovx-flag warn">Holds Gate 0</span>}
        {p.cross && <span className="ovx-flag">Across programs</span>}
        {!p.link && <span className="ovx-own">Decides: {p.owner ? `PM ${p.owner}` : 'no PM recorded'}{p.since ? ` · open since FY${p.since}` : ''}</span>}
        {p.link?.note && <span className="ovx-own">“{p.link.note}” · {p.link.by}</span>}
      </div>
      <div className="ovx-foot"><Why why={p.why} same={p.sameName} /><span className="ovx-go">{p.canDecide && !p.link ? 'Compare & decide →' : 'Compare →'}</span></div>
    </div>
  );
}

/** Two projects side by side, with the decision at the bottom for whoever may make it. */
function Compare({ a, b, onClose, onDone }: { a: string; b: string; onClose: () => void; onDone: () => void }) {
  const { data: d, error } = useAsync(() => api(`/overlaps/compare?a=${a}&b=${b}`), [a, b]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const words = new Set((d?.why ?? []).flatMap((w: string) => w.toLowerCase().split(/\s+/)).filter((w: string) => w.length > 2 && !w.includes('&')));
  const mark = (t: string) => t.split(/(\b[\w-]+\b)/).map((s, i) => words.has(s.toLowerCase()) ? <mark key={i}>{s}</mark> : s);
  const fys = d ? [...new Set([...Object.keys(d.a.fund ?? {}), ...Object.keys(d.b.fund ?? {})])].map(Number).sort() : [];
  const max = d ? Math.max(1, ...fys.map(fy => Math.max(d.a.fund?.[fy] ?? 0, d.b.fund?.[fy] ?? 0))) : 1;
  return (
    <div className="dr-back" onClick={onClose}>
      <div className="dr ovx-cmp" onClick={e => e.stopPropagation()} role="dialog" aria-label="Compare two projects">
        <div className="dr-h">
          <div><div className="dr-k">Compare</div><h3>{a} and {b}</h3>
            {d && <div className="sub"><SimTag sim={d.sameName || d.score >= 0.6 ? 'VERY' : d.score >= 0.42 ? 'SIMILAR' : 'RELATED'} score={d.score} /> <Why why={d.why} same={d.sameName} /></div>}</div>
          <button className="as-x" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="dr-body">
          {error && <ErrorBox msg={error} />}
          {!d && !error && <Loading />}
          {d && (<>
            <div className="ovx-cols">
              {[d.a, d.b].map((x: any) => (
                <div key={x.esh_id} className="ovx-col">
                  <a href={'#/p/' + x.esh_id} className="ovx-ct"><b className="mono">{x.esh_id}</b> {x.title}</a>
                  <div className="sub"><PhaseChip p={x} /> <ProgramLink code={x.program_code} /> · {x.outcome}</div>
                  <dl className="ovx-dl">
                    <dt>PM</dt><dd>{x.pm ?? '—'}</dd>
                    <dt>Sponsor</dt><dd>{x.sponsor ?? '—'}</dd>
                    <dt>Performer</dt><dd>{x.vendors.length ? x.vendors.join(' · ') : '—'}</dd>
                    <dt>Period</dt><dd>{x.pop_start ? `${d10(x.pop_start)} – ${d10(x.pop_end)}` : `FY${x.first_fy}–${x.last_fy}`}</dd>
                    <dt>Funding</dt><dd>{x.total ? money(x.total) : '—'}</dd>
                  </dl>
                  <div className="ovx-desc">{x.description ? mark(x.description) : <span className="muted">No description recorded.</span>}</div>
                </div>
              ))}
            </div>
            {fys.length > 0 && (
              <div className="ovx-fund">
                <div className="lbl">Funding by fiscal year</div>
                {fys.map(fy => (
                  <div key={fy} className="ovx-fy"><span className="mono">FY{fy}</span>
                    {[d.a, d.b].map((x: any, i: number) => <span key={i} className="ovx-fb"><i style={{ width: `${100 * (x.fund?.[fy] ?? 0) / max}%`, background: i ? '#C9A961' : 'var(--navy)' }} /><em>{x.fund?.[fy] ? money(x.fund[fy]) : ''}</em></span>)}
                    {(d.a.fund?.[fy] ?? 0) > 0 && (d.b.fund?.[fy] ?? 0) > 0 && <span className="ovx-flag warn">both</span>}
                  </div>
                ))}
                <div className="legend"><span><i style={{ background: 'var(--navy)' }} />{d.a.esh_id}</span><span><i style={{ background: '#C9A961' }} />{d.b.esh_id}</span></div>
              </div>
            )}
          </>)}
        </div>
        <div className="dr-f ovx-dec">
          {d?.link && <div><b style={{ color: KIND_C[d.link.kind] }}>Decided: {d.kinds[d.link.kind].l}</b>{d.link.note ? ` — “${d.link.note}”` : ''} <span className="muted">· {d.link.by}, {d10(d.link.at)}</span></div>}
          {d && d.canDecide && <div><div className="lbl" style={{ margin: '0 0 6px' }}>{d.link ? 'Change the decision' : 'Your decision'}</div><Resolve esh={a} other={b} onDone={onDone} /></div>}
          {d && !d.canDecide && !d.link && <div className="muted">Decided by the PM of either project, or the J68 portfolio admin.</div>}
        </div>
      </div>
    </div>
  );
}

function Queue({ d, explore, pmFilter, setPmFilter, progFilter, setProgFilter, onOpen, reload }: {
  d: any; explore: boolean; pmFilter: string; setPmFilter: (s: string) => void; progFilter: string[]; setProgFilter: (s: string[]) => void; onOpen: (p: any) => void; reload: () => void;
}) {
  const T = d.totals;
  const [lane, setLane] = useState(explore ? 'ALL' : 'CONCURRENT');
  const [q, setQ] = useState('');
  const [likely, setLikely] = useState(false);
  const [sort, setSort] = useState(explore ? 'score' : 'stake');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [limit, setLimit] = useState(40);
  const isAdmin = d.me.role === 'ADMIN';
  const rows = d.pairs.filter((p: any) => {
    if (explore) { if (lane === 'OPEN' ? !!p.link : lane !== 'ALL' && p.link?.kind !== lane) return false; }
    else if (p.lane !== lane) return false;
    if (likely && !p.strong) return false;
    if (pmFilter === 'MINE' ? !(p.a.pm === d.me.pm || p.b.pm === d.me.pm) : pmFilter && p.owner !== pmFilter) return false;
    if (progFilter.length === 1 && p.a.program_code !== progFilter[0] && p.b.program_code !== progFilter[0]) return false;
    if (progFilter.length === 2 && !([p.a.program_code, p.b.program_code].sort().join('|') === [...progFilter].sort().join('|'))) return false;
    if (q && !`${p.a.esh_id} ${p.a.title} ${p.b.esh_id} ${p.b.title} ${p.why.join(' ')}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  }).sort((x: any, y: any) => sort === 'score' ? y.score - x.score
    : sort === 'age' ? (x.since ?? 9999) - (y.since ?? 9999) || y.score - x.score
    : (y.blocks.length - x.blocks.length) || ((y.atRisk + y.doubleCount + (y.lane === 'PRIOR' ? y.b.total : 0)) - (x.atRisk + x.doubleCount + (x.lane === 'PRIOR' ? x.b.total : 0))) || y.score - x.score);
  const canBatch = !explore && lane === 'SAME';
  const batchable = rows.filter((p: any) => p.canDecide);
  const runBatch = async (kind: string) => {
    setErr(null);
    try { await api('/overlaps/batch', { method: 'POST', body: { kind, note, pairs: [...sel].map(k => { const p = d.pairs.find((x: any) => x.key === k); return [p.a.esh_id, p.b.esh_id]; }) } }); setSel(new Set()); setNote(''); reload(); }
    catch (e: any) { setErr(String(e.message)); }
  };
  const decidedTabs: [string, string][] = [['ALL', 'All'], ['OPEN', 'Not yet decided'], ['PLANNED', 'Planned'], ['RELATED', 'Related'], ['FOLLOW_ON', 'Follow-ons'], ['DUPLICATE', 'Duplicate records'], ['NOT_RELATED', 'Dismissed']];
  return (
    <Card title={explore ? <>Overlaps in the portfolio <Help title="Overlaps in the portfolio">Every pair of similar projects that touches live work, decided or not. Some overlap is deliberate (competing prototypes, complementary efforts): those are marked <b>planned</b> and kept. Click a pair to compare the two projects side by side.</Help></> : <>Decisions <Help title="Deciding overlaps">The PM of either project decides each overlap; the J68 admin can decide any. <b>Follow-on</b>: one continues the other. <b>Duplicate record</b>: the same effort entered twice. <b>Related</b>: distinct efforts that should know about each other. <b>Planned overlap</b>: deliberate, kept by design. <b>Not related</b>: similar wording, different work. Likely overlaps must be decided before Gate 0.</Help></>}
      pad={false} right={<span className="tabs">
        {explore ? decidedTabs.map(([k, l]) => <button key={k} className={lane === k ? 'on' : ''} onClick={() => setLane(k)}>{l}{k === 'ALL' ? '' : k === 'OPEN' ? ` ${d.pairs.filter((p: any) => !p.link).length}` : ` ${T.resolved[k] ?? 0}`}</button>)
          : (['CONCURRENT', 'SAME', 'PRIOR', 'REVIEWED'] as const).map(k => <button key={k} className={lane === k ? 'on' : ''} onClick={() => { setLane(k); setSel(new Set()); }}>{LANES[k].l} {d.pairs.filter((p: any) => p.lane === k && (pmFilter === 'MINE' ? (p.a.pm === d.me.pm || p.b.pm === d.me.pm) : !pmFilter || p.owner === pmFilter)).length}</button>)}
      </span>}>
      <div className="ovx-bar">
        {!explore && <span className="ovx-lane">{LANES[lane].d}</span>}
        <input type="search" placeholder="Search titles, IDs, shared terms…" value={q} onChange={e => setQ(e.target.value)} />
        <select value={progFilter.join('|')} onChange={e => setProgFilter(e.target.value ? e.target.value.split('|') : [])} aria-label="Program">
          <option value="">All programs</option>
          {progFilter.length === 2 && <option value={progFilter.join('|')}>{progFilter.join(' × ')}</option>}
          {d.byProgram.map((r: any) => <option key={r.code} value={r.code}>{r.code}{r.name ? ` · ${r.name}` : ''}</option>)}
        </select>
        {!explore && (isAdmin
          ? <select value={pmFilter} onChange={e => setPmFilter(e.target.value)} aria-label="PM"><option value="">Every PM</option>{d.byPm.map((r: any) => <option key={r.pm} value={r.pm}>{r.pm} ({r.open})</option>)}</select>
          : d.me.pm && <label className="chk"><input type="checkbox" checked={pmFilter === 'MINE'} onChange={e => setPmFilter(e.target.checked ? 'MINE' : '')} /> Only my projects</label>)}
        <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort">
          <option value="stake">Most at stake first</option><option value="score">Most similar first</option><option value="age">Open longest first</option>
        </select>
        <label className="chk"><input type="checkbox" checked={likely} onChange={e => setLikely(e.target.checked)} /> Likely only</label>
      </div>
      {canBatch && batchable.length > 0 && (
        <div className="ovx-batch">
          <label className="chk"><input type="checkbox" checked={sel.size > 0 && sel.size === batchable.length} onChange={e => setSel(e.target.checked ? new Set(batchable.map((p: any) => p.key)) : new Set())} /> Select all you can decide ({batchable.length})</label>
          {sel.size > 0 && <>
            <input placeholder="Why (required), e.g. re-entered in the FY27 data call" value={note} onChange={e => setNote(e.target.value)} />
            <button className="btn sm" disabled={note.trim().length < 3} onClick={() => runBatch('DUPLICATE')}>Confirm {sel.size} as duplicate records</button>
            <button className="btn sm ghost" disabled={note.trim().length < 3} onClick={() => runBatch('NOT_RELATED')}>Not the same</button>
          </>}
          {err && <span className="err sm">{err}</span>}
        </div>
      )}
      {rows.slice(0, limit).map((p: any) => <PairRow key={p.key} p={p} onOpen={() => onOpen(p)}
        sel={canBatch ? sel.has(p.key) : undefined} onSel={canBatch && p.canDecide ? (v => { const s = new Set(sel); v ? s.add(p.key) : s.delete(p.key); setSel(s); }) : undefined} />)}
      {!rows.length && <div className="note" style={{ padding: 16 }}>{pmFilter === 'MINE' ? 'Nothing to decide on your projects here.' : 'Nothing matches.'}</div>}
      {rows.length > limit && <div className="ovx-more"><button className="btn sm ghost" onClick={() => setLimit(limit + 40)}>Show 40 more of {rows.length - limit}</button></div>}
    </Card>
  );
}

function ByProgram({ d, progFilter, setProgFilter }: { d: any; progFilter: string[]; setProgFilter: (s: string[]) => void }) {
  const G = d.grid, max = Math.max(1, ...G.cells.flat());
  return (
    <div className="grid2" style={{ marginTop: 14 }}>
      <Card title={<>By program <Help title="By program">Open overlaps inside each program and with other programs, and the decisions already recorded. Planned overlaps are deliberate and kept. Click a row to filter the list below.</Help></>} pad={false}>
        <table className="gh-tbl ovx-prog">
          <thead><tr><th>PROGRAM</th><th title="Open, both projects in this program">WITHIN</th><th title="Open, with another program">ACROSS</th><th title="Parallel spend in concurrent efforts">AT RISK</th><th>PLANNED</th><th>RELATED</th><th>FOLLOW-ON</th><th>DUP.</th></tr></thead>
          <tbody>{d.byProgram.slice(0, 16).map((r: any) => (
            <tr key={r.code} className={progFilter.length === 1 && progFilter[0] === r.code ? 'on' : ''} onClick={() => setProgFilter(progFilter[0] === r.code && progFilter.length === 1 ? [] : [r.code])}>
              <td><b className="mono">{r.code}</b> <span className="sm muted">{r.name}</span></td><td className="mono">{r.within || ''}</td><td className="mono">{r.across || ''}</td>
              <td className="mono sm">{r.atRisk ? money(r.atRisk) : ''}</td><td className="mono" style={{ color: KIND_C.PLANNED }}>{r.PLANNED || ''}</td><td className="mono">{r.RELATED || ''}</td><td className="mono">{r.FOLLOW_ON || ''}</td><td className="mono">{r.DUPLICATE || ''}</td>
            </tr>))}</tbody>
        </table>
      </Card>
      <Card title={<>Where programs overlap <Help title="Where programs overlap">Open overlaps between the twelve programs with the most. The diagonal is overlap inside one program; everything else is overlap between programs, the kind nobody sees from inside either one. Click a cell to filter the list.</Help></>}>
        <div className="ovx-grid" style={{ gridTemplateColumns: `64px repeat(${G.programs.length}, 1fr)` }}>
          <span />{G.programs.map((c: string) => <span key={c} className="ovx-gh">{c}</span>)}
          {G.programs.map((r: string, i: number) => [<span key={r} className="ovx-gh row">{r}</span>,
            ...G.cells[i].map((n: number, j: number) => (
              <button key={r + j} className={'ovx-cell' + (i === j ? ' diag' : '') + (progFilter.length === 2 && progFilter.includes(r) && progFilter.includes(G.programs[j]) ? ' on' : '')}
                style={{ background: n ? `rgba(${i === j ? '201,169,97' : '155,27,46'},${0.12 + 0.75 * n / max})` : undefined, color: n / max > 0.55 ? '#fff' : undefined }}
                disabled={!n} title={n ? `${n} open overlap${n === 1 ? '' : 's'}: ${r}${i === j ? ' within' : ' × ' + G.programs[j]}` : ''}
                onClick={() => setProgFilter(i === j ? [r] : [r, G.programs[j]])}>{n || ''}</button>))])}
        </div>
        <div className="legend" style={{ marginTop: 8 }}><span><i style={{ background: 'rgba(201,169,97,.7)' }} />inside one program</span><span><i style={{ background: 'rgba(155,27,46,.7)' }} />between programs</span></div>
      </Card>
    </div>
  );
}

function Topics({ d }: { d: any }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title={<>Topics <Help title="Topics">Groups of projects connected by strong similarity, across current and past work. Use them to learn what R&D has already tried on a subject, what reached the field, what stopped and why, and who to talk to.</Help></>} right={<span>{d.topics.length} topics</span>}>
      <div className="ovx-topics">
        {d.topics.map((t: any) => (
          <div key={t.key} className={'ovx-topic' + (open === t.key ? ' open' : '')}>
            <button className="ovx-th" onClick={() => setOpen(open === t.key ? null : t.key)} aria-expanded={open === t.key}>
              <b>{t.label.join(' · ')}</b>
              <span className="sub">{t.n} projects · {t.live} in work · {t.fielded} fielded · {t.stopped} stopped{t.total ? ` · ${money(t.total)}` : ''}</span>
              <span className="ovx-tp">{t.programs.slice(0, 4).map((c: string) => <span key={c} className="mono">{c}</span>)}{t.planned > 0 && <span className="ovx-flag" style={{ color: KIND_C.PLANNED }}>{t.planned} planned</span>}{t.open > 0 && <span className="ovx-flag warn">{t.open} to decide</span>}</span>
            </button>
            {open === t.key && <div className="ovx-tl">{t.projects.map((x: any) => (
              <a key={x.esh_id} href={'#/p/' + x.esh_id}><b className="mono">{x.esh_id}</b> {x.title}<span className="sub"><PhaseChip p={x} /> <ProgramLink code={x.program_code} /> · FY{x.first_fy} · {x.outcome}{x.total ? ` · ${money(x.total)}` : ''}</span></a>
            ))}</div>}
          </div>
        ))}
      </div>
    </Card>
  );
}

function SearchCard() {
  const [draft, setDraft] = useState({ title: '', description: '' });
  const [check, setCheck] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (draft.title.trim().length < 3) return;
    setBusy(true);
    try { setCheck(await api('/overlaps/check', { method: 'POST', body: draft })); } finally { setBusy(false); }
  };
  const strong = check?.results.filter((r: any) => r.strong).length ?? 0;
  return (
    <Card title={<>Search the portfolio for overlap <HubProposal /></>} right={<span className="hint">current and past projects · runs on this machine</span>}>
      <div className="ov-check">
        <input placeholder="An idea, a topic or a working title, e.g. Predictive maintenance for forklifts at distribution centers" value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} onKeyDown={e => e.key === 'Enter' && run()} />
        <textarea rows={2} placeholder="What it would do (optional, improves the match)" value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} />
        <div><button className="btn" onClick={run} disabled={busy || draft.title.trim().length < 3}>{busy ? 'Searching…' : 'Search for overlap'}</button></div>
      </div>
      {check && (
        <div className="ov-results">
          <div className="sub" style={{ marginBottom: 8 }}>{strong
            ? <><b style={{ color: 'var(--red)' }}>{strong} likely overlap{strong === 1 ? '' : 's'}.</b> Read these first: build on them, join them, or be ready to say why yours is different.</>
            : check.results.length ? 'No likely duplicate. Related work worth knowing about:' : 'Nothing similar in the portfolio.'}</div>
          {check.results.map((r: any) => (
            <a key={r.esh_id} className={'ov-cand' + (r.strong ? ' strong' : '')} href={'#/p/' + r.esh_id}>
              <div className="row"><span><b className="mono">{r.esh_id}</b> {r.title}</span><SimTag sim={r.sim} score={r.score} /></div>
              <div className="sub"><PhaseChip p={r} /> <ProgramLink code={r.program_code} /> · FY{r.first_fy} · <b>{r.outcome}</b>{r.total ? ` · ${money(r.total)}` : ''}{r.pm ? ` · PM ${r.pm}` : ''}{r.sponsor ? ` · ${r.sponsor}` : ''}</div>
              <div className="sub"><Why why={r.why} same={r.sameName} /></div>
            </a>
          ))}
        </div>
      )}
      <div className="ovx-ai"><b>Future AI tool</b> Ask questions of the current and past pipeline in plain language, get a summary of what R&D has tried on a topic, and have the comparison and the “why ours is different” rationale drafted with citations. It needs hosting in an authorized DLA environment first. Today’s search matches concepts locally, and nothing leaves this machine.</div>
    </Card>
  );
}

export function Overlaps() {
  const meta = useMeta();
  const { data: d, error, reload } = useAsync(() => api('/overlaps'), [meta.me.id]);
  const p0 = qs();
  const decider = meta.me.role === 'ADMIN' || meta.me.role === 'PM';
  const [mode, setMode] = useState<'explore' | 'review'>(p0.get('mode') === 'explore' ? 'explore' : p0.get('mode') === 'review' || p0.get('review') ? 'review' : decider ? 'review' : 'explore');
  const [pmFilter, setPmFilter] = useState(p0.get('mine') || meta.me.role === 'PM' ? 'MINE' : '');
  const [progFilter, setProgFilter] = useState<string[]>([]);
  const [cmp, setCmp] = useState<[string, string] | null>(() => { const r = p0.get('review'); return r && r.includes(':') ? r.split(':') as [string, string] : null; });
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <Loading />;
  const T = d.totals;
  const mineOpen = d.me.pm ? d.pairs.filter((p: any) => !p.link && p.owner === d.me.pm).length : 0;
  const decided = Object.values(T.resolved as Record<string, number>).reduce((a, n) => a + n, 0);
  // the review headline follows the PM filter, so a PM sees their own numbers
  const scoped = d.pairs.filter((p: any) => pmFilter === 'MINE' ? (p.a.pm === d.me.pm || p.b.pm === d.me.pm) : !pmFilter || p.owner === pmFilter);
  const open = scoped.filter((p: any) => !p.link), lane = (l: string) => open.filter((p: any) => p.lane === l);
  const K = {
    concurrent: lane('CONCURRENT').length, concurrentStrong: lane('CONCURRENT').filter((p: any) => p.strong).length, atRisk: lane('CONCURRENT').reduce((a: number, p: any) => a + p.atRisk, 0),
    same: lane('SAME').length, doubleCount: lane('SAME').reduce((a: number, p: any) => a + p.doubleCount, 0),
    prior: lane('PRIOR').length, priorInvest: lane('PRIOR').reduce((a: number, p: any) => a + p.b.total, 0),
    blocked: new Set(open.flatMap((p: any) => p.blocks)).size, decided: pmFilter ? scoped.filter((p: any) => p.link).length : decided,
  };
  const scopeL = pmFilter === 'MINE' ? 'on your projects' : pmFilter ? `on ${pmFilter}'s projects` : 'across the portfolio';
  const toReview = (lane: string) => { setMode('review'); requestAnimationFrame(() => document.getElementById('ovx-queue')?.scrollIntoView({ behavior: 'smooth' })); void lane; };
  return (
    <div className="home">
      <div className="vhead"><div><h2 className="vt">Overlaps</h2>
        <div className="vsub">What R&D has already done, and where work overlaps. Some overlap is duplication to stop; some is deliberate and planned. Similarity is measured on titles and descriptions, including related terms (AR and HoloLens count as one topic).</div></div></div>

      <div className="ovx-modes" role="tablist" aria-label="Overlaps mode">
        <button role="tab" aria-selected={mode === 'explore'} className={mode === 'explore' ? 'on' : ''} onClick={() => setMode('explore')}>
          <b>Explore</b><span>Search the portfolio, see overlap by program and topic</span></button>
        <button role="tab" aria-selected={mode === 'review'} className={mode === 'review' ? 'on' : ''} onClick={() => setMode('review')}>
          <b>Review &amp; decide</b><span>{d.me.role === 'PM' ? `${mineOpen} decision${mineOpen === 1 ? '' : 's'} waiting on you` : d.me.role === 'ADMIN' ? `Every PM's open decisions · ${T.blocked} holding Gate 0` : 'See what each PM is deciding'}</span></button>
      </div>

      {mode === 'explore' && (<>
        <SearchCard />
        <div className="hk-grid fit">
          <div className="hk"><span className="hk-l">Planned overlaps</span><span className="hk-v" style={{ color: KIND_C.PLANNED }}>{T.resolved.PLANNED}</span><span className="hk-s">deliberate, kept by design</span></div>
          <div className="hk"><span className="hk-l">Follow-ons and related work</span><span className="hk-v">{T.resolved.FOLLOW_ON + T.resolved.RELATED}</span><span className="hk-s">{T.resolved.FOLLOW_ON} follow-ons · {T.resolved.RELATED} related</span></div>
          <div className="hk click" onClick={() => setProgFilter([])}><span className="hk-l">Across programs</span><span className="hk-v">{T.cross}</span><span className="hk-s">open overlaps between different programs</span></div>
          <div className="hk"><span className="hk-l">Topics</span><span className="hk-v">{d.topics.length}</span><span className="hk-s">groups of related current and past work</span></div>
        </div>
        <ByProgram d={d} progFilter={progFilter} setProgFilter={setProgFilter} />
        <Topics d={d} />
        <div id="ovx-queue"><Queue key="explore" d={d} explore pmFilter="" setPmFilter={() => {}} progFilter={progFilter} setProgFilter={setProgFilter} onOpen={p => setCmp([p.a.esh_id, p.b.esh_id])} reload={reload} /></div>
      </>)}

      {mode === 'review' && (<>
        <div className="ovx-scope">Open overlaps {scopeL}</div>
        <div className="hk-grid fit">
          <div className="hk click" onClick={() => toReview('CONCURRENT')}><span className="hk-l">Concurrent efforts</span><span className="hk-v" style={{ color: K.concurrentStrong ? 'var(--red)' : undefined }}>{K.concurrent}</span><span className="hk-s">{money(K.atRisk)} funded in the same years · {K.concurrentStrong} very similar or similar</span></div>
          <div className="hk"><span className="hk-l">Possibly the same record</span><span className="hk-v">{K.same}</span><span className="hk-s">{money(K.doubleCount)} may be counted twice</span></div>
          <div className="hk"><span className="hk-l">Build on prior work</span><span className="hk-v">{K.prior}</span><span className="hk-s">{money(K.priorInvest)} invested in the earlier work</span></div>
          <div className="hk"><span className="hk-l">Holding Gate 0</span><span className="hk-v" style={{ color: K.blocked ? 'var(--red)' : undefined }}>{K.blocked}</span><span className="hk-s">projects that can't meet "no disqualifying duplication" yet</span></div>
          <div className="hk"><span className="hk-l">Decided</span><span className="hk-v">{K.decided}</span><span className="hk-s">{T.hitRate.judged ? `Portfolio-wide, ${T.hitRate.real} of ${T.hitRate.judged} likely flags were real overlaps (${Math.round(100 * T.hitRate.real / T.hitRate.judged)}%)` : 'no decisions yet'}</span></div>
        </div>
        {d.me.role === 'ADMIN' && (
          <Card title={<>Open decisions by PM <Help title="Open decisions by PM">Each overlap is assigned to the PM of the newer active project (either PM may decide it). Use this to see whose queue is long and which ones hold a Gate 0. Click a PM to see their queue.</Help></>} pad={false} right={<span>{d.byPm.length} PMs</span>}>
            <table className="gh-tbl ovx-pm">
              <thead><tr><th>PM</th><th>OPEN</th><th>CONCURRENT</th><th>SAME RECORD</th><th>PRIOR WORK</th><th>LIKELY</th><th>HOLDS GATE 0</th><th>IN PARALLEL</th><th>OPEN SINCE</th></tr></thead>
              <tbody>{d.byPm.map((r: any) => (
                <tr key={r.pm} className={pmFilter === r.pm ? 'on' : ''} onClick={() => { setPmFilter(pmFilter === r.pm ? '' : r.pm); document.getElementById('ovx-queue')?.scrollIntoView({ behavior: 'smooth' }); }}>
                  <td><b>{r.pm}</b></td><td className="mono">{r.open}</td><td className="mono">{r.concurrent || ''}</td><td className="mono">{r.same || ''}</td><td className="mono">{r.prior || ''}</td>
                  <td className="mono">{r.strong || ''}</td><td className="mono" style={{ color: r.blocks ? 'var(--red)' : undefined, fontWeight: r.blocks ? 700 : undefined }}>{r.blocks || ''}</td>
                  <td className="mono sm">{r.atRisk ? money(r.atRisk) : ''}</td><td className="mono sm">{r.oldest < 9999 ? `FY${r.oldest}` : ''}</td>
                </tr>))}</tbody>
            </table>
          </Card>
        )}
        <div id="ovx-queue" style={{ marginTop: 14 }}><Queue key="review" d={d} explore={false} pmFilter={pmFilter} setPmFilter={setPmFilter} progFilter={progFilter} setProgFilter={setProgFilter} onOpen={p => setCmp([p.a.esh_id, p.b.esh_id])} reload={reload} /></div>
      </>)}

      <div className="fine dm" style={{ marginTop: 8 }}>Similarity is measured on project titles and descriptions. The portfolio, funding and the review decisions (links and dismissals) in this demo are synthetic.</div>
      {cmp && <Compare a={cmp[0]} b={cmp[1]} onClose={() => setCmp(null)} onDone={() => { setCmp(null); reload(); }} />}
    </div>
  );
}
