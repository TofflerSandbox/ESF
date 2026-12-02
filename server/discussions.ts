import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PGlite } from '@electric-sql/pglite';
import { z } from 'zod';
import { audit } from './db/db.js';
import { AS_OF, FORUM } from './config.js';
import { gatesData } from './analysis.js';

type Wrap = (fn: (req: FastifyRequest, u: any) => Promise<unknown>) => any;
type Deps = { wrap: Wrap; requireRole: (u: any, ...roles: any[]) => void; HttpError: any };

/** A fact behind a discussion: a number, and what it is out of, so nothing reads without its denominator. */
type Fact = { v: string; l: string };
type Proj = { esh_id: string; title: string; note: string };
/**
 * One portfolio-wide question that needs senior leaders in the room. Computed from the same data as the Hub's own pages,
 * so the figures match them. `urgency`: now = a date or a legal exposure forces it; soon = before the next forum; watch = a trend.
 */
export type Discussion = {
  key: string; theme: string; question: string; why: string; ask: string[]; who: string[];
  facts: Fact[]; projects: Proj[]; more: number; driver: string | null; urgency: 'now' | 'soon' | 'watch';
  href: string; hrefL: string; esf?: number; proposal?: boolean; synthetic: boolean;
  /** the headline share, drawn as a meter: n of `of` */
  meter?: { n: number; of: number; l: string };
  /** the date or window that forces the discussion, for the timeline */
  when?: { start: string; end?: string; l: string };
  /** projects behind the topic by ESF phase: index 0-5 = Stage 0 to Stage 5, 6 = stopped or left */
  byPhase: number[];
  /** set when byPhase counts something other than the listed projects */
  byPhaseOverride?: number[];
};

export const DISC_STATUS = { RAISE: 'Needs discussion', SCHEDULED: 'On an agenda', DISCUSSED: 'Discussed, follow-up open', SETTLED: 'Settled' } as const;

const iso = (v: any) => (v instanceof Date ? v.toISOString() : String(v ?? '')).slice(0, 10);
const money = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`);
const fd = (s: string) => new Date(s.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const pl = (n: number, w: string, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;
const top = <T,>(xs: T[], n = 6) => xs.slice(0, n);

/**
 * Senior leader discussions across the portfolio: the questions the data raises that no single PM, program or gate can settle.
 * Each topic appears only while the data still raises it; leaders' notes on it are kept by topic key.
 */
export function registerDiscussions(app: FastifyInstance, db: PGlite, deps: Deps) {
  const q = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as any[];
  const get = async (url: string, me: any) => {
    const r = await app.inject({ method: 'GET', url, headers: { 'x-esh-user': String(me.id) } });
    if (r.statusCode >= 400) throw new Error(`${url}: ${r.statusCode}`);
    return r.json() as any;
  };

  app.get('/api/discussions', deps.wrap(async (_req, me) => {
    const [fund, tr, gates, ov, ent, sat, ex, home] = await Promise.all(
      ['/api/funding', '/api/transition', '/api/gates', '/api/overlaps', '/api/enterprise', '/api/saturation', '/api/exits', '/api/home'].map(u => get(u, me)));
    const today = iso(AS_OF);
    const out: Discussion[] = [];
    const ids = new Map<string, string[]>();
    const add = (d: Omit<Discussion, 'more' | 'projects' | 'byPhase'> & { all: Proj[] }) => {
      const { all, ...rest } = d;
      ids.set(d.key, [...new Set(all.map(x => x.esh_id))]);
      out.push({ ...rest, byPhase: [], projects: top(all), more: Math.max(0, all.length - 6) });
    };

    /* 1. fiscal law: R&D money where it may not belong */
    const risks: any[] = fund.risks ?? [];
    if (risks.length) {
      const KIND: Record<string, string> = { ADA: 'R&D money past the Gate 4 handoff', OPS_ON_RDTE: 'operations paid only from R&D', RDTE_AFTER_TRANSITION: 'new R&D money after transition', NO_POM_COMMIT: 'deploying with no committed funding' };
      const crit = risks.filter(r => r.severity === 'Critical').length;
      add({ key: 'fiscal-exposure', theme: 'Money', question: 'Who pays for capabilities that R&D money should no longer fund?',
        why: 'R&D (RDT&E) money can pay to develop and test, not to run a fielded capability. These projects show a color-of-money exposure that the program cannot fix on its own: a sponsor has to pick up the bill, or the work has to stop.',
        ask: ['Confirm which sponsor funds each capability from here, and from what appropriation.', 'Decide whether any bridge is allowed, and for how long (ESF decision #5 sets the Phase III bridge rules).', 'Get OGC’s read on any Anti-Deficiency Act exposure before the next obligation.'],
        who: ['J8 (comptroller)', 'OGC', 'Sponsoring SES for each project', 'J68 Director'],
        facts: [{ v: String(risks.length), l: `projects flagged in the fiscal-law register` }, { v: String(crit), l: `of ${risks.length} rated critical` }],
        all: risks.map(r => ({ esh_id: r.esh_id, title: r.title, note: `${KIND[r.kind] ?? r.kind} · ${r.severity}` })),
        meter: { n: crit, of: risks.length, l: 'rated critical' },
        driver: 'Before the next obligation on these lines', urgency: crit ? 'now' : 'soon', href: '#/funding', hrefL: 'Fiscal-law risk register', esf: 5, synthetic: true });
    }

    /* 2. transition: Phase III work without a committed receiving owner, before the POM window */
    const p3 = (tr.rows as any[]).filter(r => r.phase === 3 && ['ACTIVE', 'HOLD'].includes(r.status));
    const gap = p3.filter(r => !['COMMITTED', 'ACTIVE'].includes(r.readiness));
    if (gap.length) {
      const days = fund.pom?.days, open = fund.pom?.open;
      add({ key: 'transition-owners', theme: 'Transition', question: 'Which organizations will own and pay for the work now in limited deployment?',
        why: 'A project that reaches Gate 3 without a receiving organization, a funding line and a POM year cannot transition. Those commitments sit with sponsors across DLA, not with J68, and the POM window sets the deadline.',
        ask: ['For each project, name the receiving organization and the funding line, or agree to stop it at Gate 3.', 'Agree which of these go into the coming POM submission.', 'Settle who sets a new WCF rate where one is needed (ESF decision #4).'],
        who: ['Sponsoring SESs', 'J8', 'Receiving MSCs and directorates', FORUM],
        facts: [{ v: String(gap.length), l: `of ${p3.length} Phase III projects without a committed pathway` },
          { v: String(gap.filter(r => r.readiness === 'DECLARED' || r.readiness === 'NONE').length), l: 'with no receiving organization named yet' },
          ...(days != null ? [{ v: String(days), l: `days until the POM window opens (${fd(open)})` }] : [])],
        all: gap.map(r => ({ esh_id: r.esh_id, title: r.title, note: r.missing?.length ? `missing: ${r.missing.join(', ')}` : r.readiness === 'DECLARED' ? 'pathway declared, not committed' : 'no pathway' })),
        meter: { n: gap.length, of: p3.length, l: 'Phase III projects without a committed pathway' },
        when: open ? { start: open, end: fund.pom?.close ?? undefined, l: 'POM window' } : undefined,
        driver: open ? `POM window opens ${fd(open)}` : null, urgency: days != null && days < 270 ? 'now' : 'soon', href: '#/funding', hrefL: 'Funding and transition', esf: 4, synthetic: true });
    }

    /* 3. decisions ready for the senior forum */
    const g3 = (gates.gates as any[]).filter(g => g.gate >= 3);
    const ready = g3.reduce((s, g) => s + g.ready, 0), unsched = g3.reduce((s, g) => s + (g.readyUnscheduled ?? 0), 0);
    if (ready) {
      const nb = g3.find(g => g.nextBoard)?.nextBoard;
      const G = await gatesData(db);
      const readyP = G.gates.filter((g: any) => g.gate >= 3).flatMap((g: any) => g.projects.filter((p: any) => p.ready).map((p: any) => ({ ...p, gate: g.gate })))
        .sort((a: any, b: any) => Number(!!a.board) - Number(!!b.board));
      add({ key: 'forum-ready', theme: 'Decisions', question: `Are the projects ready for Gate 3 and Gate 4 getting a decision from the ${FORUM.toLowerCase()}?`,
        why: `Every criterion is closed on these projects; what is left is a decision only the ${FORUM.toLowerCase()} can make. Each month they wait is a month of R&D money spent on work that is otherwise ready to hand over.`,
        ask: ['Decide them at the next forum, or by paper between meetings where the record is complete.', `Agree a standing rule for how long a ready project may wait for the ${FORUM.toLowerCase()}.`],
        who: [FORUM, 'Sponsoring SESs', 'J68 Director'],
        facts: [{ v: String(ready), l: `projects ready for Gate 3 or Gate 4` }, { v: String(unsched), l: `of ${ready} not yet on a board docket` },
          ...g3.filter(g => g.late).map(g => ({ v: String(g.late), l: `working toward Gate ${g.gate} past their phase design time` }))],
        all: readyP.map((p: any) => ({ esh_id: p.esh_id, title: p.title, note: `Gate ${p.gate === 0 && p.lane === 'ADOPT' ? 'A' : p.gate} · ${p.board ? `on the ${fd(iso(p.board.date ?? p.board.board_date))} docket` : 'not on a docket'}` })),
        meter: { n: unsched, of: ready, l: 'ready projects not yet on a board docket' },
        when: nb ? { start: iso(nb.board_date), l: 'Next senior forum' } : undefined,
        driver: nb ? `Next forum: ${fd(nb.board_date)} (${pl(nb.items, 'item')} on the docket)` : null,
        urgency: unsched ? 'now' : 'soon', href: '#/boards', hrefL: 'Gate boards', esf: 1, synthetic: true });
    }

    /* 4. the same work funded twice */
    const t = ov.totals ?? {};
    const live = (ov.pairs as any[]).filter(p => p.strong && p.live === 'LIVE' && !p.link);
    if (t.concurrentStrong || live.length) {
      add({ key: 'overlap', theme: 'Portfolio', question: 'Should DLA keep funding live projects that look like the same work?',
        why: 'The overlap check finds pairs of live projects with the same or very similar scope, many of them in different programs. Programs cannot merge or stop each other’s work; that takes a portfolio-level call.',
        ask: ['For each strong pair: consolidate, confirm they are distinct, or sequence one after the other.', 'Agree who decides when the two projects sit under different programs or sponsors.'],
        who: ['J68 Director', 'Program leads for the programs involved', 'Sponsoring SESs where two sponsors fund similar work'],
        facts: [{ v: String(live.length), l: `strong overlaps involving live projects, not yet reviewed` }, { v: String(live.filter(p => p.a.program_code !== p.b.program_code).length), l: `of ${live.length} cross program lines` },
          ...(t.atRisk ? [{ v: money(t.atRisk), l: 'at risk in overlapping live work (as on the Overlaps page)' }] : [])],
        all: live.map(p => ({ esh_id: p.a.esh_id, title: p.a.title, note: `overlaps ${p.b.esh_id}${p.a.program_code !== p.b.program_code ? ` (${p.b.program_code})` : ''}` })),
        meter: { n: live.filter(p => p.a.program_code !== p.b.program_code).length, of: live.length, l: 'cross program lines' },
        driver: null, urgency: 'soon', href: '#/overlaps', hrefL: 'Overlaps', esf: 6, synthetic: false });
    }

    /* 5. fielded value that is not arriving */
    const fielded: any[] = ent.rows ?? [];
    const off = fielded.filter(r => ['BEHIND', 'AT_RISK', 'SILENT'].includes(r.status));
    if (off.length) {
      const n = (s: string) => fielded.filter(r => r.status === s).length;
      add({ key: 'value-gap', theme: 'Value', question: 'What should happen to fielded capabilities that are not delivering the value promised?',
        why: 'Once a capability is at scale its operational owner runs it and reports what it returns. Where it falls behind, goes quiet or is at risk, the choices (fix, rebaseline or retire) belong to the owner’s leadership, not to R&D.',
        ask: ['Agree corrective action, a new baseline or retirement for each one at risk.', 'Ask the owners that are not reporting to resume, or agree to stop tracking.', 'Settle which metrics leaders will use to judge the framework itself (ESF decision #11).'],
        who: ['Operational owners’ SES', 'J8', 'J68 Director'],
        facts: [{ v: String(n('AT_RISK')), l: `of ${fielded.length} fielded capabilities at risk` }, { v: String(n('BEHIND')), l: 'behind plan' }, { v: String(n('SILENT')), l: 'not reporting' }],
        all: off.sort((a, b) => ['AT_RISK', 'BEHIND', 'SILENT'].indexOf(a.status) - ['AT_RISK', 'BEHIND', 'SILENT'].indexOf(b.status))
          .map(r => ({ esh_id: r.esh_id, title: r.title, note: `${r.status === 'AT_RISK' ? 'At risk' : r.status === 'BEHIND' ? 'Behind plan' : 'Not reporting'} · run by ${r.operator?.name ?? 'no owner named'}` })),
        meter: { n: off.length, of: fielded.length, l: 'fielded capabilities behind, at risk or silent' },
        driver: null, urgency: n('AT_RISK') ? 'soon' : 'watch', href: '#/realization', hrefL: 'Realization reviews', esf: 11, synthetic: true });
    }

    /* 6. too much change landing on one workforce at once */
    const upcoming = (sat.quarters as any[]).filter(x => !x.past);
    const SAT_MIN = 5;   // go-lives in one organization in one quarter; the Change saturation page calls a load of 5 or more high
    const loads: { org: string; q: string; n: number; people: number; ids: Proj[] }[] = [];
    for (const qt of upcoming) {
      const by = new Map<string, any[]>();
      for (const it of sat.items as any[]) if (it.go_live >= qt.start && it.go_live <= qt.end) by.set(it.org, [...(by.get(it.org) ?? []), it]);
      for (const [org, xs] of by) if (xs.length >= SAT_MIN) loads.push({ org, q: qt.key, n: xs.length, people: xs.reduce((s, x) => s + (x.headcount ?? 0), 0),
        ids: xs.map(x => ({ esh_id: x.esh_id, title: x.title, note: `${org} · go-live ${fd(x.go_live)} · ${x.headcount ?? '?'} people` })) });
    }
    if (loads.length) {
      loads.sort((a, b) => b.n - a.n || b.people - a.people);
      add({ key: 'saturation', theme: 'Workforce', question: 'Should go-lives be sequenced where several changes reach the same workforce in one quarter?',
        why: 'Each project plans its own go-live. Where five or more land on one organization in the same quarter, the same people absorb all of them. Only the organization’s leadership and J1 can trade one date against another.',
        ask: ['For each crowded quarter, agree an order of go-lives, or confirm the organization can absorb them together.', 'Agree whether a go-live needs J1’s sign-off when a quarter is already crowded.'],
        who: ['Commanders and directors of the organizations involved', 'J1', 'Sponsoring SESs'],
        facts: [{ v: String(loads.length), l: `organization-quarters with ${SAT_MIN} or more go-lives, across the next ${upcoming.length} quarters` },
          { v: String(loads[0].n), l: `go-lives in the busiest (${loads[0].org}, ${loads[0].q})` }, { v: String(sat.unassessed ?? 0), l: 'changes not yet assessed for workforce impact' }],
        all: loads.flatMap(l => l.ids.map(x => ({ ...x, note: `${l.org}, ${l.q} (${l.n} go-lives) · ${x.note.split(' · ').slice(1).join(' · ')}` }))), when: (() => { const b = upcoming.find(x => x.key === loads[0].q); return b ? { start: b.start, end: b.end, l: `Busiest quarter (${loads[0].org})` } : undefined; })(),
        driver: `Next quarter: ${upcoming[0]?.key ?? ''}`, urgency: 'soon', href: '#/saturation', hrefL: 'Change saturation', synthetic: true });
    }

    /* 7. work running long */
    const funnel: any[] = home.funnel ?? [];
    const over = funnel.filter(f => f.design).reduce((s, f) => s + f.over, 0), liveN = funnel.filter(f => f.design).reduce((s, f) => s + f.n, 0);
    const hold = funnel.reduce((s, f) => s + (f.hold ?? 0), 0);
    if (over) {
      const long = await q(`SELECT p.esh_id, p.title, p.esf_phase, p.esf_status, (($1::date - max(r.entered_at)::date) / 30.44)::numeric(6,1) months
        FROM project p JOIN phase_record r ON r.project_id = p.id AND r.exited_at IS NULL
        WHERE p.esf_status IN ('ACTIVE','HOLD') AND p.esf_phase < 5 GROUP BY p.id ORDER BY months DESC LIMIT 12`, [today]);
      add({ key: 'running-long', theme: 'Portfolio', question: 'Which long-running projects should continue, be rescoped or stop?',
        why: 'Each phase has a design time. Projects well past it, or on hold, tie up money and people. A PM rarely recommends stopping their own project; leaders have to ask the question.',
        ask: ['Review the longest-running projects with their sponsors: continue with a date, rescope, or stop with the knowledge captured.', 'Agree a rule for when a project past its design time comes back to leaders automatically.'],
        who: ['J68 Director', 'Sponsoring SESs', 'Program leads'],
        facts: [{ v: String(over), l: `of ${liveN} live projects past their phase design time` }, { v: String(hold), l: 'on hold' }],
        all: long.map((r: any) => ({ esh_id: r.esh_id, title: r.title, note: `${['Stage 0', 'Phase I', 'Phase II', 'Phase III', 'Phase IV'][r.esf_phase]} · ${r.months} months in phase${r.esf_status === 'HOLD' ? ' · on hold' : ''}` })),
        meter: { n: over, of: liveN, l: 'live projects past their phase design time' },
        byPhaseOverride: [...[0, 1, 2, 3, 4].map(ph => funnel.find(f => f.phase === ph)?.over ?? 0), 0, 0],
        driver: null, urgency: 'watch', href: '#/gates', hrefL: 'Gates', esf: 6, synthetic: true });
    }

    /* 8. adopt-lane pilots past their time box (a Hub proposal) */
    const lane = gates.lane;
    const overrun = (lane?.projects ?? []).filter((p: any) => p.overrun);
    if (overrun.length) {
      add({ key: 'pilot-overrun', theme: 'Decisions', question: 'Should adopt-lane pilots that are past their time box continue?',
        why: `Under the governance straw man, a pilot past 1.5 times its time box goes before the ${FORUM.toLowerCase()}. The expedited path only works if a pilot ends in a decision.`,
        ask: ['For each one: extend with a new date, return it to the standard path, or stop it.'],
        who: [FORUM, 'Sponsoring SES', 'J68 Director'],
        facts: [{ v: String(overrun.length), l: `of ${lane.pilot} pilots past 1.5× their time box` }],
        all: overrun.map((p: any) => ({ esh_id: p.esh_id, title: p.title, note: `${p.months} months against a ${p.pilot_months}-month time box` })),
        meter: { n: overrun.length, of: lane.pilot, l: 'pilots past 1.5× their time box' },
        driver: null, urgency: 'soon', href: '#/board?path=adopt', hrefL: 'Adopt lane in the Pipeline', proposal: true, synthetic: true });
    }

    /* 9. stopped work whose knowledge has no home */
    const k = ex.kpis ?? {};
    if (k.orphaned) {
      add({ key: 'orphaned-exits', theme: 'Value', question: 'Who keeps what DLA learned from projects that stopped?',
        why: 'A project that stops still produced results. When no organization takes them, the next team starts from zero, and the same idea can come back and be paid for again.',
        ask: ['Name an owner for the results of each stopped project with no home, or agree they can be archived.', 'Agree that a managed exit names a knowledge owner as a condition of closing.'],
        who: ['J68 Director', 'Sponsoring SESs', 'Program leads'],
        facts: [{ v: String(k.orphaned), l: `of ${k.exits} managed exits with no one holding the results` }, ...(k.orphanedCost ? [{ v: money(k.orphanedCost), l: 'invested in them' }] : [])],
        meter: { n: k.orphaned, of: k.exits, l: 'managed exits with no one holding the results' },
        byPhaseOverride: [0, 0, 0, 0, 0, 0, k.orphaned],
        all: [], driver: null, urgency: 'watch', href: '#/exits', hrefL: 'Managed exits', synthetic: false });
    }

    const allIds = [...new Set([...ids.values()].flat())];
    const ph = new Map<string, number>((await q(`SELECT esh_id, esf_phase, esf_status FROM project WHERE esh_id = ANY($1)`, [allIds]))
      .map((r: any) => [r.esh_id, ['SUNSET', 'DESCOPED'].includes(r.esf_status) ? 6 : r.esf_status === 'AT_SCALE' ? 5 : r.esf_phase]));
    for (const d of out) {
      d.byPhase = d.byPhaseOverride ?? [0, 1, 2, 3, 4, 5, 6].map(i => (ids.get(d.key) ?? []).filter(x => ph.get(x) === i).length);
      delete d.byPhaseOverride;
    }
    // senior-forum dates ahead, for the timeline
    const forums = (gates.boards as any[]).filter(b => /forum/i.test(b.authority ?? '') || (b.gates ?? []).some((g: number) => g >= 3))
      .map(b => ({ date: iso(b.board_date), title: b.title })).filter(b => b.date >= today);
    const st = await q('SELECT * FROM discussion_state');
    const U = { now: 0, soon: 1, watch: 2 } as const;
    const rows = out.map(d => ({ ...d, state: st.find((s: any) => s.key === d.key) ?? { status: 'RAISE' } }))
      .sort((a, b) => Number(a.state.status === 'SETTLED') - Number(b.state.status === 'SETTLED') || U[a.urgency] - U[b.urgency]);
    return { asOf: today, rows, forums, status: DISC_STATUS, canEdit: me.role === 'ADMIN' || me.role === 'AUTHORITY' };
  }));

  const Upd = z.object({ status: z.enum(Object.keys(DISC_STATUS) as [string, ...string[]]), forum_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    note: z.string().max(4000).nullable().optional() }).strict();
  app.put('/api/discussions/:key', deps.wrap(async (req, me) => {
    deps.requireRole(me, 'ADMIN', 'AUTHORITY');
    const b = Upd.parse(req.body), key = String((req.params as any).key);
    if (!/^[a-z0-9-]{2,40}$/.test(key)) throw new deps.HttpError(404, 'No such discussion');
    const before = (await q('SELECT * FROM discussion_state WHERE key=$1', [key]))[0] ?? null;
    await db.query(`INSERT INTO discussion_state (key, status, forum_date, note, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5,now())
      ON CONFLICT (key) DO UPDATE SET status=EXCLUDED.status, forum_date=EXCLUDED.forum_date, note=EXCLUDED.note, updated_by=EXCLUDED.updated_by, updated_at=now()`,
      [key, b.status, b.forum_date ?? null, b.note ?? null, me.name]);
    await audit(db, me.name, 'discussion', key, 'SENIOR_DISCUSSION', before, b);
    return { ok: true };
  }));
}
