/* Next steps to clear a gate, and the PM's transition report.

   "Next steps" turns a project's open criteria at its current gate into an ordered to-do list: what closes each one,
   who closes it, who to contact (the project's own sponsor contact, or the focal point of the J-code that owns it),
   the evidence that closes it, and where in the Hub to act. Items others must close come first: they take longest.

   The PM's transition report rolls the same steps up across one PM's live projects, with each project's transition
   pathway, funding by source, contract end and the people to see. Both read the record; neither asks anyone to type. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PGlite } from '@electric-sql/pglite';
import { AS_OF } from './config.js';
import { designFor, laneOk } from './domain.js';
import { DOC_TYPES } from './esfContent.js';
import { HttpError } from './api.js';   // used only inside handlers, so the import cycle is safe

type Wrap = (fn: (req: FastifyRequest, u: any) => Promise<unknown>) => any;
type Who = 'PM' | 'SPONSOR' | 'J1' | 'J6' | 'J7' | 'J8' | 'J68' | 'APL' | 'OGC';
type Help = { closer: Who; ask?: Who[]; how: string; tab?: string; href?: (esh: string) => string; draft?: 'cm-impact' | 'cm-statement' | 'transition-plan' };

const MONTH = 30.44 * 864e5;
const iso = (v: any) => (v instanceof Date ? v.toISOString() : String(v ?? '')).slice(0, 10);

/** What closes each ESF criterion, who closes it, and who to ask. Keyed by gate.ord (the order in domain.CRITERIA). */
const HELP: Record<string, Help> = {
  '0.1': { closer: 'SPONSOR', how: 'The SES co-sponsor signs the Letter of Intent. Verbal support is not enough.' },
  '0.2': { closer: 'PM', ask: ['SPONSOR'], how: 'Write the problem statement with the sponsor and file it.', tab: 'documents' },
  '0.3': { closer: 'PM', ask: ['SPONSOR'], how: 'Declare the intended value path: Path A (working capital fund rate) or Path B (POM line).', tab: 'funding' },
  '0.4': { closer: 'PM', how: 'Give a rough-order-of-magnitude lifecycle cost on the value case.', tab: 'value' },
  '0.5': { closer: 'PM', ask: ['J68'], how: 'Resolve every likely overlap with earlier work: link it or dismiss it.', href: esh => `#/overlaps?mode=review&q=${esh}` },
  '0.6': { closer: 'J1', how: 'J1 screens the workforce the project will touch and agrees the staffing plan. The PM answers the change-impact screen first.', tab: 'people' },
  '1.1': { closer: 'APL', ask: ['J68'], how: 'JHU-APL’s independent TRA must be fully satisfactory on all five components. Book it early: it is the main Gate 1 evidence.' },
  '1.2': { closer: 'PM', ask: ['SPONSOR'], how: 'Show the value hypothesis holds on DLA data, with the sponsor’s operators.' },
  '1.3': { closer: 'PM', ask: ['SPONSOR'], how: 'Get the sponsor’s operational review of the CONOPS.' },
  '1.4': { closer: 'PM', how: 'File the final Scientific & Technical Report.', tab: 'documents' },
  '1.5': { closer: 'SPONSOR', how: 'The co-sponsor attends the Gate 1 review and reaffirms (or withdraws) the commitment.' },
  '2.1': { closer: 'PM', how: 'Complete the systems engineering reviews through the Product Readiness Review (SRR → PRR).', tab: 'documents' },
  '2.2': { closer: 'J8', how: 'J8 Finance certifies the ROI model in writing. The PM cannot self-certify, and it cannot be waived. Send J8 the model early.', tab: 'value' },
  '2.3': { closer: 'PM', ask: ['SPONSOR'], how: 'Declare the transition path with the sponsor: who receives it, and how it is funded.', tab: 'funding', draft: 'transition-plan' },
  '2.4': { closer: 'SPONSOR', how: 'The co-sponsor reaffirms in writing and names the financial path it will pursue.' },
  '2.5': { closer: 'PM', ask: ['J7', 'J8', 'J6'], how: 'Get contracting, finance, resource management and J6 on record. J6 owes an ATO plan; ATOs take 12 to 18 months.' },
  '2.6': { closer: 'J1', how: 'J1 runs the Change Management Impact Assessment: who is affected, by organization and job series, and when training must happen.', draft: 'cm-impact' },
  '3.1': { closer: 'SPONSOR', ask: ['J8'], how: 'An SES signs the funding commitment. It cannot be delegated or waived: no signature, no Gate 3.' },
  '3.2': { closer: 'PM', ask: ['SPONSOR'], how: 'Deploy at two or more sites with real users, with the sponsor’s operators.' },
  '3.3': { closer: 'J6', how: 'J6 approves the ATO plan (or grants the ATO).' },
  '3.4': { closer: 'J6', how: 'Connect to the J6 sandbox or production mirror before Gate 3 opens.' },
  '3.5': { closer: 'PM', ask: ['OGC', 'J7'], how: 'Document which Phase III work R&D bridge money may still pay for, with OGC and J7.' },
  '3.6': { closer: 'J1', how: 'J1 writes the change management statement for the Gate 3 decision brief.', draft: 'cm-statement' },
  '3.7': { closer: 'SPONSOR', how: 'The sponsor commits the transition pathway: a named receiving organization, funding line and (Path B) POM year.', tab: 'funding', draft: 'transition-plan' },
  '4.1': { closer: 'SPONSOR', how: 'The operational owner formally accepts the documentation, contracts and the cost of running it.' },
  '4.2': { closer: 'J7', how: 'J7 confirms contract closeout or novation. It cannot be waived.' },
  '4.3': { closer: 'J8', ask: ['SPONSOR'], how: 'J8 confirms the WCF rate is active or the POM line is executing.' },
  '4.4': { closer: 'PM', ask: ['SPONSOR'], how: 'Agree the performance review schedule with the operational owner.' },
  '4.5': { closer: 'PM', how: 'Document lessons learned in the portfolio knowledge base.', tab: 'documents' },
  '4.6': { closer: 'J1', how: 'J1 confirms affected staff are trained and roles updated.' },
  // Gate A (adopt lane, a Hub proposal): Gate 0 plus these, in one review within 30 days of intake
  '0.7': { closer: 'PM', ask: ['SPONSOR'], how: 'Document why this qualifies: the product and where it already runs, the DLA organization it scales from, or the signed urgent need and its date.', tab: 'documents' },
  '0.8': { closer: 'SPONSOR', how: 'The sponsor SES signs at entry. The adopt lane starts with the commitment the standard path builds over two gates.' },
  '0.9': { closer: 'J6', how: 'J6 runs the zero trust screen and agrees an authorization path, by reciprocity with an existing ATO where possible.' },
  '0.10': { closer: 'J7', ask: ['OGC'], how: 'J7 names the contracting route and checks for a conflict of interest where a vendor2019s own product would enter through SBIR or a similar route.' },
  '0.11': { closer: 'J8', how: 'J8 reviews a cost and benefit estimate. It is certified later, at Gate 3.', tab: 'value' },
  '0.12': { closer: 'PM', ask: ['SPONSOR'], how: 'Agree what the pilot must show and its time box (6 months or less), so the pilot ends in a decision, not a drift.', tab: 'overview' },
  '1.6': { closer: 'J6', how: 'J6 completes the zero trust screen before prototype money is spent (Rev2 of the governance straw man).' },
};
/** Criteria ("gate.ord") where an office is listed as "also ask": it advises, someone else closes. */
export const askedOf = (who: string) => Object.entries(HELP).filter(([, h]) => (h.ask as string[] | undefined)?.includes(who)).map(([k]) => k);
/** How an item is closed, in a sentence. */
export const howTo = (key: string) => HELP[key]?.how ?? '';
export const WHO_LABEL: Record<Who, string> = {
  PM: 'The PM', SPONSOR: 'The sponsor', J1: 'J1 Human Capital', J6: 'J6 (IT / ATO)', J7: 'J7 Contracting', J8: 'J8 Finance',
  J68: 'J68 portfolio office', APL: 'JHU-APL', OGC: 'Office of General Counsel',
};
/** The org that answers for each office, by name in the record. */
const OFFICE_ORG: Partial<Record<Who, string[]>> = {
  J1: ['DLA J1'], J6: ['DLA J6', 'J6 CIO'], J7: ['DLA J7'], J8: ['DLA J8'], J68: ['DLA J68 (R&D)'], APL: ['Johns Hopkins University'],
};

export type Contact = { name: string; title: string | null; office: string | null; org: string };

async function load(db: PGlite, where: string, params: unknown[]) {
  const q = (sql: string, p: unknown[] = []) => db.query<any>(sql, p).then(r => r.rows);
  const projects = await q(`
    SELECT p.id, p.esh_id, p.title, p.program_code, p.esf_phase, p.esf_status, p.esf_source, p.pop_end, p.pm_id, pe.name pm, p.pathway,
      (SELECT l.pilot_months FROM project_lane l WHERE l.project_id = p.id) pilot_months,
      (SELECT max(entered_at) FROM phase_record r WHERE r.project_id = p.id AND r.exited_at IS NULL) entered,
      (SELECT g.rationale FROM gate_decision g WHERE g.project_id = p.id AND g.outcome = 'HOLD' ORDER BY g.decided_at DESC LIMIT 1) hold_reason
    FROM project p LEFT JOIN person pe ON pe.id = p.pm_id WHERE ${where} ORDER BY p.esf_phase DESC, p.esh_id`, params);
  const ids = projects.map((p: any) => p.id);
  if (!ids.length) return { projects, defs: [], status: new Map(), docs: new Map(), contacts: new Map(), sponsors: new Map(), office: new Map(), slots: new Map(), boards: [], paths: new Map(), screens: new Set(), funding: new Map() };
  const [defs, status, docs, contacts, sponsors, office, slots, boards, paths, screens, funding] = await Promise.all([
    q(`SELECT id, gate, ord, text, non_waivable, owner, proposal, lane FROM criterion_def ORDER BY gate, ord`),
    q(`SELECT project_id, criterion_id, status FROM criterion_status WHERE project_id = ANY($1)`, [ids]),
    q(`SELECT project_id, criterion_id, count(*)::int n FROM document WHERE project_id = ANY($1) AND criterion_id IS NOT NULL GROUP BY project_id, criterion_id`, [ids]),
    q(`SELECT pc.project_id, pc.role, op.name, op.title, op.office, o.name org FROM project_contact pc JOIN org_person op ON op.id = pc.org_person_id JOIN org o ON o.id = op.org_id
       WHERE pc.project_id = ANY($1) ORDER BY CASE pc.role WHEN 'SPONSOR' THEN 0 WHEN 'CO_SPONSOR' THEN 1 WHEN 'TRANSITION_PARTNER' THEN 2 ELSE 3 END, op.focal_rank NULLS LAST`, [ids]),
    q(`SELECT po.project_id, o.id, o.name FROM project_org po JOIN org o ON o.id = po.org_id WHERE po.role = 'SPONSOR' AND po.project_id = ANY($1) ORDER BY o.name`, [ids]),
    q(`SELECT o.name org, op.name, op.title, op.office FROM org_person op JOIN org o ON o.id = op.org_id
       WHERE o.name = ANY($1) ORDER BY op.focal_rank NULLS LAST, op.id`, [Object.values(OFFICE_ORG).flat()]),
    q(`SELECT DISTINCT ON (i.project_id) i.project_id, b.board_date, b.title FROM gate_board_item i JOIN gate_board b ON b.id = i.board_id
       WHERE b.status = 'SCHEDULED' AND i.outcome IS NULL AND i.project_id = ANY($1) ORDER BY i.project_id, b.board_date`, [ids]),
    q(`SELECT b.board_date, b.title, array_agg(DISTINCT i.gate) gates FROM gate_board b LEFT JOIN gate_board_item i ON i.board_id = b.id
       WHERE b.status = 'SCHEDULED' AND b.board_date >= $1 GROUP BY b.id ORDER BY b.board_date`, [iso(AS_OF)]),
    q(`SELECT t.project_id, t.path, t.status, t.receiver_org_id, o.name receiver, t.funding_line, t.pom_fy FROM transition_pathway t LEFT JOIN org o ON o.id = t.receiver_org_id
       WHERE t.project_id = ANY($1) ORDER BY t.project_id, CASE t.status WHEN 'ACTIVE' THEN 0 WHEN 'COMMITTED' THEN 1 ELSE 2 END, t.id`, [ids]),
    q(`SELECT project_id FROM change_screen WHERE project_id = ANY($1)`, [ids]),
    q(`SELECT project_id, fy, source, amount::float amount FROM funding_line WHERE project_id = ANY($1)`, [ids]),
  ]);
  const group = <T,>(rows: any[], key: (r: any) => any) => { const m = new Map<any, T[]>(); for (const r of rows) (m.get(key(r)) ?? m.set(key(r), []).get(key(r))!).push(r); return m; };
  const officeBy = new Map<string, Contact>();
  for (const [who, names] of Object.entries(OFFICE_ORG)) {
    const hit = office.find((o: any) => names!.includes(o.org));
    if (hit) officeBy.set(who, { name: hit.name, title: hit.title, office: hit.office, org: hit.org });
  }
  const pathBy = new Map<number, any>();
  for (const t of paths) if (!pathBy.has(t.project_id)) pathBy.set(t.project_id, t);
  return {
    projects, defs,
    status: new Map<string, string>(status.map((s: any) => [`${s.project_id}:${s.criterion_id}`, s.status])),
    docs: new Map<string, number>(docs.map((d: any) => [`${d.project_id}:${d.criterion_id}`, d.n])),
    contacts: group<any>(contacts, r => r.project_id), sponsors: group<any>(sponsors, r => r.project_id),
    office: officeBy, slots: new Map<number, any>(slots.map((s: any) => [s.project_id, { title: s.title, date: iso(s.board_date) }])),
    boards: boards.map((b: any) => ({ title: b.title, date: iso(b.board_date), gates: b.gates ?? [] })),
    paths: pathBy, screens: new Set<number>(screens.map((s: any) => s.project_id)), funding: group<any>(funding, r => r.project_id),
  };
}

const docLabel = (gate: number, ord: number) => Object.values(DOC_TYPES).find((d: any) => (d.crit ?? []).some(([g, o]: [number, number]) => g === gate && o === ord))?.l ?? null;

function stepsOf(L: Awaited<ReturnType<typeof load>>, p: any) {
  const live = ['ACTIVE', 'HOLD'].includes(p.esf_status);
  const gate = Math.min(p.esf_phase ?? 0, 4);
  const entered = p.entered ? new Date(p.entered) : null;
  const months = entered ? Math.round(10 * (AS_OF.getTime() - entered.getTime()) / MONTH) / 10 : null;
  const adopt = p.pathway === 'ADOPT';
  const d0 = designFor(gate, p.pathway);
  const design = adopt && gate === 3 && p.pilot_months ? [Math.min(d0[0], p.pilot_months), p.pilot_months] : d0;   // the pilot's own time box
  const base = { esh_id: p.esh_id, title: p.title, program_code: p.program_code, pm: p.pm, phase: p.esf_phase, status: p.esf_status, gate, months,
    lane: adopt ? 'ADOPT' : 'STANDARD', gate_label: adopt && gate === 0 ? 'Gate A' : `Gate ${gate}`, pilot: adopt && gate === 3, design: [design[0], design[1]], late: months != null && months > design[1] };
  if (!live || p.esf_source !== 'CONFIRMED' || (p.esf_phase ?? 0) >= 5) return { ...base, applicable: false, reason: !live ? 'not live' : p.esf_source !== 'CONFIRMED' ? 'phase not confirmed' : 'at scale', steps: [], done: 0, total: 0 };
  const at = L.defs.filter((d: any) => d.gate === gate && laneOk(d, p));
  const closed = (d: any) => { const s = L.status.get(`${p.id}:${d.id}`); return s === 'MET' || (s === 'WAIVED' && !d.non_waivable); };
  const contacts = L.contacts.get(p.id) ?? [];
  const sponsorOrgs = (L.sponsors.get(p.id) ?? []).map((s: any) => s.name);
  const sponsorContact = (): Contact | null => { const c = contacts.find((c: any) => c.role === 'SPONSOR' || c.role === 'CO_SPONSOR'); return c ? { name: c.name, title: c.title, office: c.office, org: c.org } : null; };
  const contactOf = (w: Who): { who: Who; label: string; contact: Contact | null; org: string | null } => {
    if (w === 'SPONSOR') return { who: w, label: WHO_LABEL[w], contact: sponsorContact(), org: sponsorOrgs.join(' · ') || null };
    if (w === 'PM') return { who: w, label: WHO_LABEL[w], contact: p.pm ? { name: p.pm, title: 'Program manager', office: null, org: 'DLA J68 (R&D)' } : null, org: 'DLA J68 (R&D)' };
    return { who: w, label: WHO_LABEL[w], contact: L.office.get(w) ?? null, org: OFFICE_ORG[w]?.[0] ?? null };
  };
  const t = L.paths.get(p.id) ?? null;
  const steps = at.filter((d: any) => !closed(d)).map((d: any) => {
    const h = HELP[`${gate}.${d.ord}`] ?? { closer: (d.owner === 'J1' ? 'J1' : d.owner === 'SPONSOR' ? 'SPONSOR' : 'PM') as Who, how: d.text };
    const askList = [h.closer, ...(h.ask ?? [])].filter((w, i, a) => a.indexOf(w) === i && w !== 'PM');
    let how = h.how;
    // the step's state, where the record can say more than the rule
    if (gate === 0 && d.ord === 6 && !L.screens.has(p.id)) how = 'The PM answers the change-impact screen first; then J1 takes its early look and agrees the staffing plan.';
    if ((gate === 2 && d.ord === 3) || (gate === 3 && d.ord === 7)) {
      const miss = t ? [!t.receiver_org_id && 'receiving organization', !t.funding_line && 'funding line', t.path === 'B_POM' && !t.pom_fy && 'POM year'].filter(Boolean) : [];
      if (!t) how += ' No pathway is declared yet.';
      else if (t.status === 'DECLARED') how += ` Path ${t.path === 'A_WCF' ? 'A' : 'B'} is declared, not yet committed.`;
      else if (miss.length) how += ` Committed, still missing: ${miss.join(', ')}.`;
    }
    const filed = L.docs.get(`${p.id}:${d.id}`) ?? 0;
    return {
      id: d.id, ord: d.ord, text: d.text, hard: !!d.non_waivable, proposal: !!d.proposal, owner: d.owner,
      closer: contactOf(h.closer), ask: askList.filter(w => w !== h.closer).map(contactOf),
      how, evidence: docLabel(gate, d.ord), filed, draft: h.draft ?? null,
      href: h.href ? h.href(p.esh_id) : `#/p/${p.esh_id}/${h.tab ?? 'gate'}`,
      status: L.status.get(`${p.id}:${d.id}`) ?? 'PENDING',
      others: h.closer !== 'PM',
    };
  }).sort((a: any, b: any) => Number(b.others) - Number(a.others) || Number(b.hard) - Number(a.hard) || a.ord - b.ord);
  const slot = L.slots.get(p.id) ?? null;
  const nextBoard = L.boards.find((b: any) => b.gates.includes(gate)) ?? null;
  return { ...base, applicable: true, done: at.length - steps.length, total: at.length, ready: steps.length === 0 && p.esf_status === 'ACTIVE', hold_reason: p.hold_reason, board: slot, nextBoard, steps };
}

/** Next steps for one project (by ESH id), or for every live project of one PM and/or inside a set of project ids
 *  (a seat's scope). With neither pmId nor ids, every live project. */
export async function nextSteps(db: PGlite, f: { esh?: string; pmId?: number | null; ids?: number[] | null }) {
  if (f.esh) { const L = await load(db, 'p.esh_id = $1', [f.esh]); return { L, rows: L.projects.map((p: any) => stepsOf(L, p)) }; }
  const where = [`p.esf_status IN ('ACTIVE','HOLD')`], params: unknown[] = [];
  if (f.pmId != null) { params.push(f.pmId); where.push(`p.pm_id = $${params.length}`); }
  if (f.ids) { params.push(f.ids); where.push(`p.id = ANY($${params.length}::int[])`); }
  const L = await load(db, where.join(' AND '), params);
  return { L, rows: L.projects.map((p: any) => stepsOf(L, p)) };
}

/** The seat the request comes from, narrowed to its projects (null = the whole portfolio). Provided by api.ts. */
type ScopeOf = (me: any) => Promise<{ ids: Set<number> | null; label: string; kind: string }>;

export function registerNextSteps(app: FastifyInstance, db: PGlite, deps: { wrap: Wrap; scopeOf: ScopeOf }) {
  app.get('/api/projects/:esh/next-steps', deps.wrap(async req => {
    const { rows } = await nextSteps(db, { esh: (req.params as any).esh });
    if (!rows.length) throw new HttpError(404, `No project ${(req.params as any).esh}`);
    return { asOf: iso(AS_OF), ...rows[0] };
  }));

  /* ── open gate items across the live portfolio, by the office that closes them (in ESF order, with denominators) ── */
  app.get('/api/open-items', deps.wrap(async () => {
    const L = await load(db, `p.esf_status IN ('ACTIVE','HOLD') AND p.esf_source = 'CONFIRMED' AND p.esf_phase < 5`, []);
    const rows = L.projects.map((p: any) => stepsOf(L, p)).filter((r: any) => r.applicable);
    const ORDER: Who[] = ['PM', 'SPONSOR', 'J1', 'J8', 'J6', 'J7', 'APL', 'OGC', 'J68'];
    const by = ORDER.map(w => {
      const items = rows.flatMap((r: any) => r.steps.filter((s: any) => s.closer.who === w).map((s: any) => ({ ...s, esh_id: r.esh_id, gate: r.gate })));
      const projects = new Set(items.map((s: any) => s.esh_id)).size;
      const blocking = rows.filter((r: any) => r.steps.length > 0 && r.steps.every((s: any) => s.closer.who === w)).length;
      return { who: w, label: WHO_LABEL[w], open: items.length, projects, blocking, hard: items.filter((s: any) => s.hard).length };
    }).filter(x => x.open > 0);
    return { asOf: iso(AS_OF), live: rows.length, open: rows.reduce((a: number, r: any) => a + r.steps.length, 0), ready: rows.filter((r: any) => r.ready).length, by };
  }));

  /* ── the PM's transition report: every live project, where it is, who takes it, what money it needs, who to see ── */
  app.get('/api/pm-report', deps.wrap(async (req, me) => {
    // Whose report: a PM sees their own projects; any other seat sees the live projects in its scope (an MSC its own
    // projects, a J-code office the projects on its priorities); enterprise seats see the whole live portfolio.
    // Everyone but a PM can narrow it to one program manager.
    const isPm = me.role === 'PM' && me.person_id != null;
    const sc = isPm ? null : await deps.scopeOf(me);
    const ids = sc?.ids ? [...sc.ids] : null;
    const pms = (await db.query<any>(`SELECT pe.id, pe.name, count(*)::int n FROM project p JOIN person pe ON pe.id = p.pm_id
      WHERE p.esf_status IN ('ACTIVE','HOLD') AND ($1::int[] IS NULL OR p.id = ANY($1::int[])) GROUP BY pe.id ORDER BY pe.name`, [ids])).rows;
    const asked = Number((req.query as any).pm) || null;
    const pmId = isPm ? me.person_id : asked && pms.some((x: any) => x.id === asked) ? asked : null;
    const { L, rows } = await nextSteps(db, { pmId, ids });
    const pm = pmId == null ? null : pms.find((x: any) => x.id === pmId) ?? { id: pmId, name: (await db.query<any>('SELECT name FROM person WHERE id = $1', [pmId])).rows[0]?.name ?? '—' };
    const subject = pm ? { kind: 'PM', label: pm.name } : { kind: sc?.kind ?? 'ENTERPRISE', label: sc?.label ?? 'Whole J68 portfolio' };
    const fy = AS_OF.getUTCMonth() >= 9 ? AS_OF.getUTCFullYear() + 1 : AS_OF.getUTCFullYear();
    const nextPom = (() => { const y = AS_OF.getUTCMonth() >= 6 ? AS_OF.getUTCFullYear() + 1 : AS_OF.getUTCFullYear(); return new Date(Date.UTC(y, 6, 1)); })();
    const daysToPom = Math.round((nextPom.getTime() - AS_OF.getTime()) / 864e5);
    const in180 = new Date(AS_OF.getTime() + 180 * 864e5);
    const projects = rows.map((r: any) => {
      const p = L.projects.find((x: any) => x.esh_id === r.esh_id)!;
      const t = L.paths.get(p.id) ?? null;
      const readiness = !t ? 'NONE' : t.status === 'ACTIVE' ? 'ACTIVE' : t.status === 'DECLARED' ? 'DECLARED'
        : t.receiver_org_id && t.funding_line && (t.path === 'A_WCF' || t.pom_fy) ? 'COMMITTED' : 'INCOMPLETE';
      const fl = L.funding.get(p.id) ?? [];
      const sum = (rows: any[]) => rows.reduce((a, x) => a + x.amount, 0);
      const isJ68 = (x: any) => /J68|R&D/i.test(x.source);
      const thisFy = fl.filter((x: any) => x.fy === fy), nextFy = fl.filter((x: any) => x.fy === fy + 1);
      const sponsors = (L.sponsors.get(p.id) ?? []).map((s: any) => s.name);
      const people = (L.contacts.get(p.id) ?? []).filter((c: any) => ['SPONSOR', 'CO_SPONSOR', 'TRANSITION_PARTNER'].includes(c.role)).slice(0, 3)
        .map((c: any) => ({ role: c.role, name: c.name, title: c.title, org: c.org }));
      const popEnd = p.pop_end ? iso(p.pop_end) : null;
      const committed = readiness === 'COMMITTED' || readiness === 'ACTIVE';
      // the money question for this project, in one line
      const flags: { t: string; tone: 'warn' | 'info' }[] = [];
      if ((p.esf_phase ?? 0) >= 3 && sum(thisFy) > 0 && sum(thisFy.filter((x: any) => !isJ68(x))) === 0) flags.push({ t: 'Phase III or later funded only by J68 R&D: the sponsor’s co-funding is not on record', tone: 'warn' });
      if ((p.esf_phase ?? 0) >= 2 && t?.path === 'B_POM' && !t.pom_fy) flags.push({ t: `Path B with no POM year; the POM window opens in ${daysToPom} days`, tone: 'warn' });
      if ((p.esf_phase ?? 0) >= 2 && !t) flags.push({ t: 'No transition pathway declared', tone: 'warn' });
      const popTxt = popEnd ? new Date(popEnd + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
      if (popEnd && new Date(popEnd) <= in180 && !committed) flags.push({ t: new Date(popEnd) < AS_OF ? `Contract ended ${popTxt} with no committed transition` : `Contract ends ${popTxt} with no committed transition`, tone: 'warn' });
      if (!sum(nextFy) && (p.esf_phase ?? 0) < 4) flags.push({ t: `No FY${String(fy + 1).slice(2)} funding on record`, tone: 'info' });
      return {
        ...r, sponsors, people, pop_end: popEnd, readiness,
        // whether this seat may file the drafted roadmap on the project (the PM of the project, or the J68 admin)
        canEdit: me.role === 'ADMIN' || (me.role === 'PM' && me.person_id != null && me.person_id === p.pm_id),
        pathway: t ? { path: t.path, status: t.status, receiver: t.receiver, funding_line: t.funding_line, pom_fy: t.pom_fy } : null,
        funding: { fy, thisJ68: sum(thisFy.filter(isJ68)), thisSponsor: sum(thisFy.filter((x: any) => !isJ68(x))), nextJ68: sum(nextFy.filter(isJ68)), nextSponsor: sum(nextFy.filter((x: any) => !isJ68(x))) },
        flags,
      };
    });
    const totals = {
      projects: projects.length, ready: projects.filter((x: any) => x.ready).length, late: projects.filter((x: any) => x.late).length,
      waitingOnOthers: projects.reduce((a: number, x: any) => a + x.steps.filter((s: any) => s.others).length, 0),
      committed: projects.filter((x: any) => ['COMMITTED', 'ACTIVE'].includes(x.readiness)).length,
      needPath: projects.filter((x: any) => (x.phase ?? 0) >= 2 && !['COMMITTED', 'ACTIVE'].includes(x.readiness)).length,
      flagged: projects.filter((x: any) => x.flags.some((f: any) => f.tone === 'warn')).length,
      daysToPom, pomDate: iso(nextPom), fy,
    };
    return { asOf: iso(AS_OF), pms, pm, subject, scope: sc ? { kind: sc.kind, label: sc.label } : null, projects, totals, canPick: !isPm };
  }));
}
