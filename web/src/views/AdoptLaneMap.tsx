import { useState } from 'react';
import { api } from '../api';
import { useMeta } from '../App';
import { Card, PH_COL, Syn, d10, go, useAsync } from '../ui';
import { HubProposal } from './Ownership';

/* ── the adopt lane (a Hub proposal from the governance straw man), step by step, on the process map ── */
type LaneStep = {
  /** which adopt-lane projects sit at this step (from /api/adopt-lane `step`) */
  at?: 'STAGE0' | 'GATE_A' | 'PILOT' | 'GATE_3' | 'PAST'; atL?: string;
  l: string; n: string; c: string; gate?: boolean; skip?: boolean;
  title: string; sub: string; what: string[]; who: [string, string][]; watch?: string[];
  crit?: 'A' | 3; link?: { l: string; href: string };
};
type Crit = { id: number; gate: number; text: string; non_waivable: boolean; lane?: string };

const LANE_STEPS = (forum: string): LaneStep[] => [
  { at: 'STAGE0', atL: 'Working toward Gate A', l: 'Stage 0', n: 'Intake', c: PH_COL[0], title: 'Stage 0 · Intake and the request',
    sub: 'An idea enters the Hub as usual. If it needs no invention, only proving at DLA, the PM asks for the adopt lane on the project record.',
    what: ['The PM requests the lane on the project’s Overview tab: why it qualifies, the pilot time box (6 months or less), and what the pilot must show.',
      'It qualifies when a sponsor SES is ready to sign at entry and one of these is true: a proven product already in production use elsewhere; a scale-out of a capability already at scale in DLA; or an urgent need documented and signed by the sponsoring SES, with a date.',
      'The overlap check still runs: a request for something DLA already has becomes a scale-out, not a new project.'],
    who: [['PM', 'Requests the lane and documents the basis'], ['Sponsor SES', 'Confirms the need and readiness to sign'], ['J1', 'Takes its early look from the change-impact screen']],
    link: { l: 'Open the Stage 0 dashboard', href: '#/phase/0' } },
  { at: 'GATE_A', atL: 'Every criterion closed: ready for a Gate A decision', l: 'Gate A', n: 'Gates 0 and 1 in one review, within 30 days', c: '#F9B018', gate: true, crit: 'A', title: 'Gate A · Proven elsewhere, signed for, and authorizable?',
    sub: 'Gates 0 and 1 in one review, held within 30 days of intake. It asks what Gate 1 would have proven, in a form a proven product can show quickly.',
    what: ['Every Gate 0 criterion still applies, plus six that only adopt-lane projects carry (listed below). Four of them can never be waived.',
      'Passing Gate A records the decision once, on the project, and opens the pilot in Phase III. Phases I and II are skipped.',
      'If it does not qualify, the gate authority returns it to the standard path at Gate 0. The criteria already closed stay closed.'],
    who: [['Decides', 'J68 Director with the sponsor SES signature'], ['J6', 'Zero trust screen and an authorization path, by reciprocity where possible'],
      ['J7', 'Contracting route and conflict-of-interest check'], ['J8', 'Reviews a cost and benefit estimate (certified later, at Gate 3)'], ['J1', 'Workforce screening and staffing plan']],
    link: { l: 'See projects at Gate 0 and Gate A', href: '#/gates/0' } },
  { l: 'Phase I', n: 'Skipped', c: PH_COL[1], skip: true, title: 'Phase I · Feasibility, skipped',
    sub: 'Feasibility asks whether something can be built. A proven product or a scale-out has already answered that elsewhere.',
    what: ['What Phase I would have shown is asked at Gate A instead: the product runs in production somewhere, the value case is estimated, and J6 has an authorization path.',
      'The JHU-APL technology readiness assessment and the S&T report are not required. That is the trade the lane makes, and why it is only for work that needs no invention.'],
    who: [['Gate A', 'Carries the evidence Phase I would have produced']],
    watch: ['If the pilot shows the product needs real development, the project returns to the standard path at Phase I, where this work happens properly.'] },
  { l: 'Phase II', n: 'Skipped', c: PH_COL[2], skip: true, title: 'Phase II · Prototype, skipped',
    sub: 'There is nothing to prototype: the product exists. Its fit at DLA is tested in the pilot instead.',
    what: ['The Gate 2 checks move: J8’s ROI certification and the sponsor’s written commitment happen at Gate 3; J6 and J7 are settled at Gate A.',
      'No R&D prototype money is spent. Whether R&D funds can pay for a commercial pilot at all is a question for OGC and J8 (ESF decision #5).'],
    who: [['Gate A and Gate 3', 'Carry the checks Gate 2 would have made']] },
  { at: 'PILOT', atL: 'In pilot', l: 'Phase III', n: 'Pilot: up to 6 months, one site, real users', c: PH_COL[3], title: 'Phase III · The pilot',
    sub: 'A time-boxed pilot at one site, with real users and DLA data, against the measures agreed at Gate A.',
    what: ['The time box is set at Gate A, 6 months or less. The Hub shows months in pilot against it.',
      'During the pilot the project works the Gate 3 criteria: a second site, the ATO confirmed, sandbox connectivity, the change management statement and the committed pathway.',
      'The pilot ends in a decision, not a drift: Gate 3, a return to the standard path, or a stop.'],
    who: [['PM', 'Runs the pilot and reports against the measures'], ['Sponsor', 'Provides the site and the operators'], ['J6', 'Confirms the authorization'], ['J1', 'Drafts the change management statement']],
    watch: [`A pilot past 1.5 times its time box goes before the ${forum.toLowerCase()}.`, 'A pilot that misses its measures returns to the standard path at Phase I, with its evidence on the record, or stops.'],
    link: { l: 'Open the Phase III dashboard', href: '#/phase/3' } },
  { at: 'GATE_3', atL: 'Pilot done, every criterion closed: ready for a Gate 3 decision', l: 'Gate 3', n: 'Unchanged: sponsor SES signs the funding commitment', c: PH_COL[3], gate: true, crit: 3, title: 'Gate 3 · Unchanged',
    sub: 'The same Gate 3 as the standard path: an SES signs to fund deployment, and it is ready to run on DLA systems.',
    what: ['Every Gate 3 criterion applies, including the sponsor’s signed funding commitment and the committed transition pathway (receiving organization, funding line, POM year).',
      `Under Option B the ${forum.toLowerCase()} decides Gate 3, and may decide an adopt-lane project by paper between meetings so it is not held for a quarterly board.`],
    who: [['Decides', `${forum} (sponsor SES signs)`], ['Sponsor SES', 'Signs the funding commitment and commits the pathway'], ['J8', 'Certifies the value case']],
    link: { l: 'See projects at Gate 3', href: '#/gates/3' } },
  { at: 'PAST', atL: 'Through Gate 3 on the adopt lane', l: 'Phase IV · Stage 5', n: 'Transition and scale, unchanged', c: PH_COL[5], title: 'Phase IV and Stage 5 · Unchanged',
    sub: 'From here the adopt lane and the standard path are the same: transition to the operational owner, Gate 4, then at scale.',
    what: ['Gate 4: the owner accepts it, funding is running and J68 money is closed out.', 'At scale, realization reviews at 6, 12 and 24 months compare delivered value with the value frozen at Gate 4.'],
    who: [['Operational owner', 'Accepts, runs and pays for it'], ['J7', 'Contract closeout or novation'], ['J1', 'Confirms workforce absorption']],
    link: { l: 'Open the Phase IV dashboard', href: '#/phase/4' } },
];

export function AdoptLaneMap() {
  const meta = useMeta();
  const steps = LANE_STEPS(meta.forum);
  const [k, setK] = useState(1);
  const st = steps[k];
  const { data: lane } = useAsync<any>(() => api('/adopt-lane'), []);
  const projects: any[] = lane?.projects ?? [];
  const here = st.at ? projects.filter(p => p.step === st.at) : [];
  const nAt = (x: LaneStep) => (x.at ? projects.filter(p => p.step === x.at).length : null);
  const all = meta.criteria as Crit[];
  const g0 = all.filter(c => c.gate === 0 && c.lane !== 'ADOPT');
  const gA = all.filter(c => c.gate === 0 && c.lane === 'ADOPT');
  const g3 = all.filter(c => c.gate === 3);
  const crit = (c: Crit, added = false) =>
    <li key={c.id}>{c.text}{c.non_waivable && <b title="Cannot be waived"> ◆</b>}{added && <span className="lane-tag">adopt lane</span>}</li>;
  const move = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') setK(Math.min(steps.length - 1, k + 1));
    if (e.key === 'ArrowLeft') setK(Math.max(0, k - 1));
  };
  return (
    <Card title={<>The adopt lane: an expedited pathway <HubProposal /></>} right={<button className="btn sm ghost" onClick={() => go('#/board?path=adopt')}>Adopt lane in the Pipeline →</button>}>
      <div className="pm-sub">For work that does not need inventing, only proving at DLA. It changes the path, not the commitments that cannot be waived. From the governance straw man; not yet ESF policy. Select a step.</div>
      <div className="lane-path" role="tablist" aria-label="Adopt lane steps" onKeyDown={move}>
        {steps.map((x, i) => (
          <button key={i} role="tab" aria-selected={k === i} className={'lp-s' + (x.skip ? ' skip' : '') + (x.gate ? ' gate' : '') + (k === i ? ' on' : '')}
            style={{ ['--c' as any]: x.c }} onClick={() => setK(i)}>
            <b>{x.l}</b><span>{x.n}</span>
            {nAt(x) != null && <em className={'lp-n' + (nAt(x) ? '' : ' zero')} title="Adopt-lane projects at this step">{nAt(x)} project{nAt(x) === 1 ? '' : 's'}</em>}
          </button>
        ))}
      </div>
      <div className="lane-detail" role="tabpanel" style={{ ['--c' as any]: st.c }}>
        <div className="lane-dh">
          <h4>{st.title}</h4>
          {st.link && <button className="btn sm" onClick={() => go(st.link!.href)}>{st.link.l} →</button>}
        </div>
        <div className="pm-sub">{st.sub}</div>
        {st.at && lane && <div className="lane-here row">
          <span>{st.atL}: <b>{here.length} project{here.length === 1 ? '' : 's'}</b>{lane.synthetic && <span className="pill-prop" title="Generated for the demo; not findings">synthetic</span>}</span>
          <button className="link" onClick={() => go('#/board?path=adopt')}>See them in the Pipeline →</button>
        </div>}
        <div className="pm-cols">
          <div className="pm-sec"><div className="lbl">{st.skip ? 'Why it is skipped' : 'What happens'}</div>
            {st.what.map((t, i) => <div key={i} className="pm-item"><span className="mk" aria-hidden="true">•</span><span>{t}</span></div>)}
            {st.watch?.map((t, i) => <div key={'w' + i} className="pm-item warn"><span className="mk" aria-hidden="true">!</span><span>{t}</span></div>)}
          </div>
          <div className="pm-sec"><div className="lbl">Who does what</div>
            {st.who.map(([r, t]) => <div key={r} className="pm-item"><span className="mk" aria-hidden="true">•</span><span><b>{r}:</b> {t}</span></div>)}
          </div>
        </div>
        {st.crit === 'A' && <div className="pm-hub">
          <div className="lbl">How the Hub enforces Gate A</div>
          <div className="sub">Gate 0’s criteria plus the six adopt-lane criteria; ◆ items can never be waived.</div>
          <ol className="lane-ol">{g0.map(c => crit(c))}{gA.map(c => crit(c, true))}</ol>
        </div>}
        {st.crit === 3 && <div className="pm-hub">
          <div className="lbl">How the Hub enforces Gate 3</div>
          <div className="sub">The same criteria as the standard path; ◆ items can never be waived.</div>
          <ol className="lane-ol">{g3.map(c => crit(c))}</ol>
        </div>}
        <div className="pm-nav">
          <button className="link" disabled={k === 0} onClick={() => setK(k - 1)}>← {k > 0 ? steps[k - 1].l : ''}</button>
          <button className="link" disabled={k === steps.length - 1} onClick={() => setK(k + 1)}>{k < steps.length - 1 ? steps[k + 1].l : ''} →</button>
        </div>
      </div>
    </Card>
  );
}

/** Adopt-lane projects at one step: what it is, why it qualifies, who sponsors it, and how far along it is. Click a row to open the project. */
export function LaneTable({ rows, basis, pilot = false }: { rows: any[]; basis: Record<string, string>; pilot?: boolean }) {
  return (
    <table className="list flat rows lane-tbl">
      <thead><tr><th>Project</th><th>Why it qualifies</th><th>Sponsor</th><th className="num">{pilot ? 'Months / time box' : 'Status'}</th></tr></thead>
      <tbody>{rows.map(p => (
        <tr key={p.esh_id} onClick={() => go(`#/p/${p.esh_id}/${p.step === 'PAST' || p.step === 'LEFT' ? 'history' : 'gate'}`)}>
          <td className="ttl">{p.title} <Syn on={p.synthetic} /><div className="sub mono">{p.esh_id}{p.program_code ? ` · ${p.program_code}` : ''}</div></td>
          <td className="sm">{basis[p.basis] ?? p.basis}{p.basis_note && <div className="sub">{p.basis_note}</div>}</td>
          <td className="sm">{p.sponsor ?? '—'}</td>
          <td className="num sm">{pilot
            ? <span style={{ color: p.overrun ? 'var(--red)' : undefined, fontWeight: p.overrun ? 700 : undefined }}>{p.months ?? '—'} / {p.pilot_months}{p.overrun ? ' · past 1.5×' : ''}</span>
            : p.step === 'LEFT' ? (p.returned_at ? `Returned ${d10(p.returned_at)}` : p.status === 'SUNSET' ? 'Stopped after pilot' : p.status)
            : p.step === 'PAST' ? (p.status === 'AT_SCALE' ? 'At scale' : 'Phase IV') : p.ready ? 'Ready' : `${p.open} open`}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}
