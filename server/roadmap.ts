import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PGlite } from '@electric-sql/pglite';
import { AS_OF } from './config.js';
import { GATES, PHASES } from './domain.js';

/**
 * Transition roadmap, drafted from the record: every milestone between today and 24 months after handoff, on one timeline,
 * each with an owner and a source. Past steps come from the phase and gate history; the current gate's tasks from the next
 * steps (the open criteria and who closes them); later gates are estimated from the phase durations the ESF plans; funding,
 * workforce and value milestones from the pathway, the workforce impact records and the realization reviews.
 * Estimated dates say so. Like every draft, it is a starting point for the PM: it commits nothing.
 */
type Wrap = (fn: (req: FastifyRequest, u: any) => Promise<unknown>) => any;
type Section = { key: string; h: string; body: string; sources: string[]; status: 'filled' | 'partial' | 'gap' | 'owner' };
export type Milestone = { date: string | null; label: string; lane: 'gates' | 'tasks' | 'funding' | 'workforce' | 'value'; owner: string; status: 'done' | 'open' | 'late' | 'planned'; est: boolean; source: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const toD = (v: any) => (v ? new Date(String(v instanceof Date ? v.toISOString() : v).slice(0, 10) + 'T00:00:00Z') : null);
const addM = (d: Date, m: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + Math.round(m), d.getUTCDate()));
const fd = (d: Date | string | null) => { const x = typeof d === 'string' ? toD(d) : d; return x ? x.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : 'date not set'; };
const fyOf = (d: Date) => (d.getUTCMonth() >= 9 ? d.getUTCFullYear() + 1 : d.getUTCFullYear());

export function registerRoadmap(app: FastifyInstance, db: PGlite, deps: { wrap: Wrap }) {
  const q = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as any[];

  app.get('/api/projects/:esh/drafts/transition-roadmap', deps.wrap(async (req, me) => {
    const esh = (req.params as any).esh;
    const get = async (url: string) => { const r = await app.inject({ method: 'GET', url, headers: { 'x-esh-user': String(me.id) } }); if (r.statusCode !== 200) throw Object.assign(new Error('Project not found'), { statusCode: r.statusCode }); return r.json(); };
    const [r, ns] = await Promise.all([get(`/api/projects/${encodeURIComponent(esh)}`), get(`/api/projects/${encodeURIComponent(esh)}/next-steps`)]);
    const p = r.project;
    const [wf, reviews] = await Promise.all([
      q(`SELECT org, series_title, headcount, training_pct, training_timing, union_notice, go_live, synthetic FROM workforce_impact WHERE project_id = $1 ORDER BY go_live NULLS LAST, headcount DESC`, [p.id]),
      q(`SELECT months, due_on, held_on, status FROM realization_review WHERE project_id = $1 ORDER BY months`, [p.id]),
    ]);

    const today = new Date(AS_OF);
    const M: Milestone[] = [];
    const gaps: string[] = [];
    const exited = p.esf_status === 'SUNSET' || p.esf_status === 'DESCOPED';
    const atScale = p.esf_status === 'AT_SCALE';
    const ph = atScale ? 5 : p.esf_phase ?? 0;
    const adopt = p.pathway === 'ADOPT';
    const lane = r.lane;
    const gateName = (g: number) => (adopt && g === 0 ? 'Gate A' : `Gate ${g}`);
    const who = (l?: string) => (l ?? 'PM').replace(/^The /, '');
    const auth = (g: number) => (adopt && g === 0 ? 'J68 Director + sponsor SES' : GATES[g]?.authority ?? 'Gate authority');

    /* 1 · history: phases entered and gates decided */
    for (const x of r.phases) M.push({ date: iso(toD(x.entered_at)!), label: `Entered ${PHASES[x.phase]?.short ?? 'phase ' + x.phase}`, lane: 'gates', owner: 'J68', status: 'done', est: false, source: 'Phase history' });
    for (const g of r.gates) M.push({ date: iso(toD(g.decided_at)!), label: `${g.lane === 'ADOPT' && g.gate === 0 ? 'Gate A' : `Gate ${g.gate}`}: ${String(g.outcome).toLowerCase()}`, lane: 'gates', owner: g.authority, status: 'done', est: false, source: 'Gate decisions' });

    /* 2 · the current gate: its date, and the tasks that must close first */
    const live = (p.esf_status === 'ACTIVE' || p.esf_status === 'HOLD') && ns.applicable;
    const entered = toD(r.phases.filter((x: any) => x.phase === ph).map((x: any) => x.entered_at).pop());
    let gateDate: Date | null = null, gateWhy = '';
    const gate = Math.min(ph, 4);
    if (live && ph <= 4) {
      const design = adopt && ph === 3 && lane ? [lane.pilot_months, lane.pilot_months] : ns.design ?? PHASES[ph].design;
      const planned = entered ? addM(entered, design[1]) : null;
      if (ns.board) { gateDate = toD(ns.board.date); gateWhy = `docketed for the ${ns.board.title}`; }
      else if (planned && planned >= today) { gateDate = planned; gateWhy = `end of the ${design[0]}–${design[1]} months planned for ${PHASES[ph].short}`; }
      else if (ns.nextBoard && (ns.nextBoard.gates ?? []).includes(gate)) {
        // running long: aim at the next board that hears this gate, but only once the open items can realistically close
        gateDate = toD(ns.nextBoard.date); gateWhy = `the next board that hears ${gateName(gate)} (${ns.nextBoard.title})`;
        if (!ns.ready && gateDate! < addM(today, 1)) { gateDate = addM(today, 3); gateWhy = 'about three months from today, to close the open items; the phase is already past its planned time'; }
      } else { gateDate = addM(today, 3); gateWhy = 'about three months from today; the phase is already past its planned time'; }
      M.push({ date: iso(gateDate!), label: `${gateName(gate)} decision${ns.ready ? ' (ready)' : ''}`, lane: 'gates', owner: auth(gate), status: 'planned', est: !ns.board, source: ns.board ? 'Board docket' : 'Planned phase durations' });
      if (planned && planned < today) M.push({ date: iso(planned), label: `${PHASES[ph].short} planned to end`, lane: 'gates', owner: 'J68', status: 'late', est: false, source: 'Phase entry + planned duration' });
      // tasks due about two weeks before the board, so evidence is filed in time
      const due = new Date(Math.max(today.getTime(), gateDate!.getTime() - 14 * 864e5));
      for (const s of ns.steps ?? []) M.push({ date: iso(due), label: s.text, lane: 'tasks', owner: who(s.closer?.label), status: 'open', est: true, source: `${gateName(gate)} scorecard` });
    }

    /* 3 · later gates, estimated from the ESF's planned phase durations (adopt lane: Phases I and II skipped, Phase III is the pilot) */
    let d = gateDate;
    const later: { g: number; at: Date; open: number; hard: string[] }[] = [];
    if (live && d) for (let g = gate + 1; g <= 4; g++) {
      if (adopt && (g === 1 || g === 2)) continue;
      const months = adopt && g === 3 && lane ? lane.pilot_months : PHASES[g].design[1];
      d = addM(d, months);
      const crit = r.criteria.filter((c: any) => c.gate === g && c.status === 'PENDING');
      const hard = crit.filter((c: any) => c.non_waivable).map((c: any) => c.text);
      later.push({ g, at: d, open: crit.length, hard });
      M.push({ date: iso(d), label: `${gateName(g)} decision`, lane: 'gates', owner: auth(g), status: 'planned', est: true, source: 'Planned phase durations' });
    }
    const handoff = live ? (later.find(x => x.g === 4)?.at ?? (gate === 4 ? gateDate : null)) : null;

    /* 4 · funding and transition */
    const t = r.paths.find((x: any) => x.status === 'ACTIVE') ?? r.paths.find((x: any) => x.status === 'COMMITTED') ?? r.paths[0] ?? null;
    const g3 = gate === 3 ? gateDate : later.find(x => x.g === 3)?.at ?? null;
    const g2 = gate === 2 ? gateDate : later.find(x => x.g === 2)?.at ?? null;
    const stepDeclares = (ns.steps ?? []).some((s: any) => /transition path/i.test(s.text));
    if (!t && live && ph <= 3) {
      if (!stepDeclares) M.push({ date: iso(g2 && ph <= 2 ? new Date(g2.getTime() - 14 * 864e5) : today), label: 'Declare the transition path (A: WCF rate, or B: POM line)', lane: 'funding', owner: 'PM with the sponsor', status: ph >= 2 ? 'late' : 'open', est: true, source: 'Transition pathway' });
      gaps.push('No transition path is declared, so the funding milestones are placeholders.');
    }
    if (t) {
      if (t.status === 'DECLARED') M.push({ date: g3 ? iso(new Date(g3.getTime() - 14 * 864e5)) : null, label: `Sponsor commits ${t.path === 'A_WCF' ? 'Path A (WCF rate)' : 'Path B (POM line)'}: receiver, funding line${t.path === 'B_POM' ? ', POM year' : ''}`, lane: 'funding', owner: 'Sponsor SES', status: ph >= 3 ? 'late' : 'open', est: true, source: 'Transition pathway' });
      else M.push({ date: t.committed_at ? iso(toD(t.committed_at)!) : null, label: `Pathway committed${t.receiver ? ` to ${t.receiver}` : ''}`, lane: 'funding', owner: 'Sponsor SES', status: 'done', est: false, source: 'Transition pathway' });
      if (!t.receiver_org_id) gaps.push('No receiving organization is named on the pathway.');
    }
    if (live && ph <= 3 && (!t || t.path === 'B_POM')) {
      const pom = new Date(Date.UTC(today.getUTCMonth() >= 6 ? today.getUTCFullYear() + 1 : today.getUTCFullYear(), 6, 1));
      M.push({ date: iso(pom), label: `POM window opens${t?.pom_fy ? ` (line planned for FY${String(t.pom_fy).slice(2)})` : ''}`, lane: 'funding', owner: 'Sponsor + J8', status: 'planned', est: false, source: 'Budget calendar' });
      if (t?.path === 'B_POM' && !t.pom_fy) gaps.push('Path B is declared, but no POM year is set.');
    }
    const popEnd = toD(p.pop_end);
    if (popEnd) {
      const ended = popEnd < today;
      M.push({ date: iso(popEnd), label: ended ? 'Contract period of performance ended' : 'Contract period of performance ends', lane: 'funding', owner: 'PM + J7', status: ended && live ? 'late' : ended ? 'done' : 'planned', est: false, source: 'Data call: PoP end' });
      if (ended && live) gaps.push(`The contract period of performance ended ${fd(popEnd)}, but the project is still active: confirm the vehicle for the remaining work.`);
    }
    if (lane?.need_by) M.push({ date: iso(toD(lane.need_by)!), label: 'Urgent need must be met (adopt lane)', lane: 'funding', owner: 'Sponsor SES', status: 'planned', est: false, source: 'Adopt-lane request' });

    /* 5 · workforce */
    const goLives = new Map<string, any[]>();
    for (const w of wf) { const k = w.go_live ? iso(toD(w.go_live)!) : ''; goLives.set(k, [...(goLives.get(k) ?? []), w]); }
    for (const [k, ws] of goLives) {
      const n = ws.reduce((a: number, w: any) => a + w.headcount, 0), orgs = [...new Set(ws.map((w: any) => w.org))].join(', ');
      const ppl = n < 10 ? 'fewer than 10' : n.toLocaleString('en-US');
      if (!k) { gaps.push(`No go-live date is recorded for ${ppl} affected people.`); continue; }
      const gl = toD(k)!;
      const pct = Math.round(ws.reduce((a: number, w: any) => a + w.training_pct * w.headcount, 0) / Math.max(1, n));
      M.push({ date: k, label: `Go-live: ${ppl} people in ${orgs}`, lane: 'workforce', owner: 'Receiving organization', status: gl < today ? 'done' : 'planned', est: false, source: 'Workforce impact' });
      const before = ws.filter((w: any) => w.training_timing !== 'AFTER_GO_LIVE');
      if (before.length) M.push({ date: iso(new Date(gl.getTime() - 14 * 864e5)), label: `Training complete before go-live (${pct}% trained so far)`, lane: 'workforce', owner: 'Receiving organization + J1', status: pct >= 100 ? 'done' : gl < today ? 'late' : 'open', est: true, source: 'Workforce impact: training' });
      if (ws.some((w: any) => w.union_notice === 'PENDING')) M.push({ date: iso(addM(gl, -2)), label: 'Bargaining-unit notice sent', lane: 'workforce', owner: 'J1 Labor Relations', status: 'open', est: true, source: 'Workforce impact: union notice' });
    }
    const firstGoLive = [...goLives.keys()].filter(Boolean).sort()[0];
    if (firstGoLive && g3 && ph < 3 && toD(firstGoLive)! < g3)
      gaps.push(`Go-live is recorded for ${fd(firstGoLive)}, before the estimated Gate 3 decision (${fd(g3)}), where an SES commits the funding to deploy: one of the two dates needs to move.`);
    if (r.workforce?.screen?.j1_read === 'ENGAGE' && live) M.push({ date: iso(today), label: 'J1 engages early on the workforce change', lane: 'workforce', owner: 'J1', status: 'open', est: true, source: 'J1 early look' });
    if (!wf.length && r.workforce?.screen?.works_differently === 'YES') gaps.push('The change-impact screen says people will work differently, but no workforce impact is recorded.');

    /* 6 · value after handoff */
    if (reviews.length) for (const v of reviews) M.push({ date: iso(toD(v.held_on ?? v.due_on)!), label: `${v.months}-month realization review`, lane: 'value', owner: 'Operator + J8', status: v.status === 'HELD' ? 'done' : toD(v.due_on)! < today ? 'late' : 'planned', est: false, source: 'Realization reviews' });
    else if (handoff) {
      M.push({ date: iso(handoff), label: 'Benefit baseline set; monthly benefit reports begin', lane: 'value', owner: 'Operator', status: 'planned', est: true, source: 'Value case' });
      for (const m of [6, 12, 24]) M.push({ date: iso(addM(handoff, m)), label: `${m}-month realization review`, lane: 'value', owner: 'Operator + J8', status: 'planned', est: true, source: 'ESF realization reviews' });
    }
    if (!r.values?.length) gaps.push('No value case is recorded, so there is nothing to baseline at handoff.');

    M.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
    const fut = M.filter(m => m.status !== 'done');
    const in90 = fut.filter(m => m.date && toD(m.date)! >= today && toD(m.date)! <= addM(today, 3));
    const overdue = fut.filter(m => m.status === 'late' && m.date && toD(m.date)! < today);
    const line = (m: Milestone) => `• ${m.date ? fd(m.date) : 'Date not set'}${m.est ? ' (est.)' : ''}: ${m.label}. Owner: ${m.owner}.${m.status === 'late' ? ' LATE.' : ''}`;

    /* sections */
    const sections: Section[] = [];
    const owners = [...new Set((ns.steps ?? []).map((s: any) => who(s.closer?.label)))];
    sections.push({ key: 'summary', h: '1. Where it stands', status: live ? 'filled' : 'partial', sources: ['Phase and gate history', 'Next steps', 'Planned phase durations'],
      body: exited ? `${p.title} (${p.esh_id}) left the framework (${p.esf_status === 'SUNSET' ? 'sunset' : 'descoped'}). There is no transition ahead; the timeline shows its history.`
        : atScale ? `${p.title} (${p.esh_id}) is at scale. What remains is tracking the value it delivers.`
        : [`${p.title} (${p.esh_id}) is in ${PHASES[ph].short}${entered ? `, entered ${fd(entered)}` : ''}${ns.late ? `, ${Math.round(ns.months)} months in against ${ns.design?.[0]}–${ns.design?.[1]} planned` : ''}${adopt ? ', on the adopt lane' : ''}.`,
          live && gateDate ? `Next: ${gateName(gate)} by ${fd(gateDate)} (${gateWhy}). ${ns.ready ? 'Every criterion is closed.' : `${ns.steps?.length ?? 0} item${ns.steps?.length === 1 ? '' : 's'} to close first${owners.length ? `, owned by ${owners.join(', ')}` : ''}.`}` : null,
          handoff ? `If each later phase runs its planned length, handoff to the operating organization (Gate 4) is about ${fd(handoff)}${t?.receiver ? `, to ${t.receiver}` : ''}.` : null,
        ].filter(Boolean).join('\n') });
    if (live) sections.push({ key: 'next90', h: '2. The next 90 days', status: in90.length ? 'filled' : 'partial', sources: ['All milestones below'],
      body: [overdue.length ? 'Already overdue:' : null, ...overdue.map(line), overdue.length ? 'Due in the next 90 days:' : null,
        ...(in90.length ? in90.map(line) : ['Nothing is dated in the next 90 days.'])].filter(Boolean).join('\n') });
    if (live && (ns.steps?.length || ns.ready)) sections.push({ key: 'clear', h: `3. Clearing ${gateName(gate)}`, status: 'filled', sources: [`${gateName(gate)} scorecard`, 'Next steps'],
      body: ns.ready ? `Every ${gateName(gate)} criterion is closed. ${ns.board ? `It is docketed for the ${ns.board.title} on ${fd(ns.board.date)}.` : 'J68 puts it on the next board docket.'}`
        : [`Close these about two weeks before the board, so the evidence is filed in time. Items owned by others come first because they take longest.`,
          ...(ns.steps ?? []).map((s: any) => `• ${s.text}${s.hard ? ' (cannot be waived)' : ''}. Owner: ${who(s.closer?.label)}. ${s.how ?? ''}`.trim())].join('\n') });
    if (later.length) sections.push({ key: 'path', h: `${live ? 4 : 2}. The path to handoff`, status: 'filled', sources: ['Planned phase durations', 'Gate criteria'],
      body: [`Estimated from the months the ESF plans for each phase${adopt ? ' (adopt lane: Phases I and II skipped, Phase III is the pilot)' : ''}. Each date moves if the gate before it does.`,
        ...later.map(x => `• ${gateName(x.g)} by about ${fd(x.at)}, decided by ${auth(x.g)}. ${x.open} criteri${x.open === 1 ? 'on' : 'a'} to close${x.hard.length ? `, including ${x.hard.join('; ')} (cannot be waived)` : ''}.`)].join('\n') });
    const sec = (key: string, h: string, laneK: Milestone['lane'], sources: string[], empty: string) => {
      const ms = M.filter(m => m.lane === laneK);
      sections.push({ key, h, status: ms.length ? 'filled' : 'gap', sources, body: ms.length ? ms.map(line).join('\n') : empty });
    };
    const n0 = sections.length;
    sec('funding', `${n0 + 1}. Funding and transition`, 'funding', ['Transition pathway', 'Budget calendar', 'Contract period of performance'], '[Declare the transition path and the funding line after transition.]');
    sec('workforce', `${n0 + 2}. Workforce`, 'workforce', ['Workforce impact', 'Change-impact screen'], 'No workforce milestones are recorded. If people will work differently, record who and when on the People tab.');
    sec('value', `${n0 + 3}. Value after handoff`, 'value', ['Value case', 'Realization reviews'], '[After Gate 4 the operator reports benefit monthly, with realization reviews at 6, 12 and 24 months.]');
    sections.push({ key: 'assume', h: `${n0 + 4}. How the dates were set`, status: 'filled', sources: [],
      body: ['Dates marked (est.) are planning estimates, not commitments: later gates assume each phase runs the longest time the ESF plans for it, counted from the gate before.',
        'Tasks are due two weeks before the board so evidence is filed in time. Training finishes two weeks before go-live. Bargaining-unit notice goes two months before go-live.',
        'Undated or missing items are listed at the top of the draft as gaps in the record.'].join('\n') });
    sections.push({ key: 'confirm', h: `${n0 + 5}. PM and sponsor confirmation`, status: 'owner', sources: [],
      body: '[PM: confirm or adjust the dates. Sponsor: confirm the pathway dates and the receiving organization. Name, position and date.]' });

    return {
      kind: 'TRANSITION_ROADMAP', title: `Transition roadmap: ${p.title}`, esh_id: p.esh_id, assembledAt: new Date().toISOString(),
      note: 'Assembled from the project record. Estimated dates are marked; the PM confirms them. It commits nothing by itself.',
      ownerLabel: 'For the PM and sponsor', sections, gaps, timeline: M, asOf: iso(today), fy: fyOf(today),
    };
  }));
}
