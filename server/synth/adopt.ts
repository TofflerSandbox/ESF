/* Synthetic adopt-lane projects (the expedited pathway in the governance straw man, a Hub proposal).

   Re-casts a handful of already-seeded projects onto the adopt lane, one per state the straw man describes:
   two at Gate A (one ready, one held on J6), three in a pilot (on track, near Gate 3, past its time box),
   two through Gate 3 in well under a year, one returned to the standard path, one stopped after its pilot.
   Also records two outside (Service) customers. Every row is flagged synthetic; nothing here is a finding.
   Runs last in `npm run synth`, after boards and snapshots exist. */
import type { Transaction } from '@electric-sql/pglite';
import { CRITERIA, ADOPT_BASIS, type AdoptBasis } from '../domain.js';
import { FORUM, FORUM_SEAT } from '../config.js';
import { add, iso, rngFor } from './util.js';

const ADMIN = 'J68 Portfolio Admin';
const J68 = 'J68 Director';
const MONTH = 30.44;
type St = 'GA_READY' | 'GA_J6' | 'PILOT' | 'PILOT_NEAR' | 'PILOT_OVER' | 'PAST' | 'PAST2' | 'RETURNED' | 'STOPPED';
/** Each state: the phases the generated project should already be near (so its funding and pathways stay plausible), and a basis. */
const PLAN: { st: St; from: number[]; basis: AdoptBasis }[] = [
  { st: 'PAST', from: [4], basis: 'PROVEN_PRODUCT' },
  { st: 'PAST2', from: [4, 3], basis: 'SCALE_OUT' },
  { st: 'PILOT_NEAR', from: [3], basis: 'PROVEN_PRODUCT' },
  { st: 'PILOT', from: [3, 2], basis: 'SCALE_OUT' },
  { st: 'PILOT_OVER', from: [3, 2], basis: 'PROVEN_PRODUCT' },
  { st: 'GA_READY', from: [0, 1], basis: 'PROVEN_PRODUCT' },
  { st: 'GA_J6', from: [0, 1], basis: 'URGENT_NEED' },
  { st: 'RETURNED', from: [1, 2], basis: 'PROVEN_PRODUCT' },
  { st: 'STOPPED', from: [2, 3], basis: 'PROVEN_PRODUCT' },
];
/** Titles that read like configuring something that exists, not inventing it. */
const PRODUCTISH = /\b(cots|commercial|software|tool|platform|dashboard|automation|rpa|license|app|portal|analytics|visibility|tracking|management system|cloud|saas|ai|chatbot|scanner|sensor|printer|kiosk)\b/i;

export async function removeAdopt(tx: Transaction) {
  await tx.exec(`UPDATE project SET pathway = 'STANDARD' WHERE id IN (SELECT project_id FROM project_lane WHERE synthetic);
    DELETE FROM project_lane WHERE synthetic; DELETE FROM project_customer WHERE synthetic;`);
}

export async function seedAdopt(tx: Transaction, seed: number, asOf: Date) {
  const q = async (sql: string, p: unknown[] = []) => (await tx.query<any>(sql, p)).rows;
  const critId = new Map((await q('SELECT id, gate, ord FROM criterion_def')).map((c: any) => [`${c.gate}:${c.ord}`, c.id] as [string, number]));
  const taken = new Set((await q('SELECT esh_id FROM demo_scenario')).map((s: any) => s.esh_id));
  const pool = (await q(`SELECT p.id, p.esh_id, p.title, p.esf_phase, p.esf_status, pe.name pm,
      (SELECT o.name FROM project_org po JOIN org o ON o.id = po.org_id WHERE po.project_id = p.id AND po.role = 'SPONSOR' ORDER BY (o.name ILIKE '%J68%'), o.name LIMIT 1) sponsor
    FROM project p LEFT JOIN person pe ON pe.id = p.pm_id
    WHERE p.esf_synthetic AND p.esf_status IN ('ACTIVE','HOLD') AND p.pathway = 'STANDARD'
      AND NOT EXISTS (SELECT 1 FROM project_link k WHERE (k.a_id = p.id OR k.b_id = p.id))
    ORDER BY p.esh_id`)).filter((p: any) => !taken.has(p.esh_id) && p.sponsor && !/J68/i.test(p.sponsor));
  const scaled = (await q(`SELECT o.name FROM project p JOIN project_org po ON po.project_id = p.id AND po.role = 'SPONSOR' JOIN org o ON o.id = po.org_id
    WHERE p.esf_status = 'AT_SCALE' GROUP BY o.name ORDER BY count(*) DESC LIMIT 6`)).map((r: any) => r.name);
  const boards = await q(`SELECT b.id, b.title, b.board_date, b.authority FROM gate_board b WHERE b.status = 'SCHEDULED' AND b.board_date >= $1 ORDER BY b.board_date`, [iso(asOf)]);
  const j68Board = boards.find((b: any) => !b.authority.startsWith('Gate Authority')) ?? null;

  const used = new Set<number>();
  const out: { esh: string; st: St }[] = [];
  for (const plan of PLAN) {
    const r = rngFor(seed, 'adopt:' + plan.st);
    // nothing that reads as research belongs on a lane for work that needs no invention
    const fits = (p: any) => !used.has(p.id) && plan.from.includes(p.esf_phase) && !/\b(study|research|feasibility|phase i)\b/i.test(p.title);
    const cands = pool.filter(p => fits(p) && (plan.basis !== 'PROVEN_PRODUCT' || PRODUCTISH.test(p.title)));
    const p = cands.length ? r.pick(cands) : r.pick(pool.filter(fits).length ? pool.filter(fits) : pool.filter(x => !used.has(x.id)));
    if (!p) continue;
    used.add(p.id);
    await recast(p, plan.st, plan.basis, r);
    out.push({ esh: p.esh_id, st: plan.st });
  }

  /* two outside (Service) customers: one adopt-lane urgent need, one standard project in Phase II */
  const urgent = out.find(o => o.st === 'GA_J6');
  if (urgent) await tx.query(`INSERT INTO project_customer (project_id, customer, demand_on, order_on, instrument, synthetic)
    SELECT id, 'U.S. Army requirement owner (Service customer)', $2, NULL, NULL, true FROM project WHERE esh_id = $1`, [urgent.esh, iso(add(asOf, -28))]);
  const std = (await q(`SELECT p.id FROM project p WHERE p.esf_synthetic AND p.esf_phase = 2 AND p.esf_status = 'ACTIVE' AND p.pathway = 'STANDARD'
    AND p.esh_id <> ALL($1) ORDER BY p.esh_id LIMIT 1 OFFSET 3`, [[...taken]]))[0];
  if (std) await tx.query(`INSERT INTO project_customer (project_id, customer, demand_on, order_on, instrument, synthetic) VALUES ($1,$2,$3,NULL,NULL,true)`,
    [std.id, 'U.S. Navy requirement owner (Service customer)', iso(add(asOf, -260))]);

  const past = out.find(o => o.st === 'PAST');
  if (past) await tx.query(`INSERT INTO demo_scenario (ord, esh_id, title, story, look_for, track) VALUES (21, $1, $2, $3, $4, 'ESF') ON CONFLICT (ord) DO NOTHING`, [past.esh,
    'Adopt lane: a proven product to Gate 3 in months, not years',
    'A product already running elsewhere entered the adopt lane (a Hub proposal from the governance straw man). Gates 0 and 1 were one review, Gate A; the sponsor SES signed at entry; J6, J7, J8 and J1 checks were not skipped. A 6-month pilot replaced Phases I–III, and the normal Gate 3 followed. All of it is synthetic.',
    'The adopt-lane badge on the record, Gate A in the history, the skipped phases in Present mode, and the lane comparison on the Gates page.']);
  console.log(`Adopt lane: ${out.length} projects (${out.map(o => `${o.esh} ${o.st}`).join(', ')}); outside customers: ${(urgent ? 1 : 0) + (std ? 1 : 0)}.`);

  /* ── rewrite one project's lifecycle onto the lane ── */
  async function recast(p: any, st: St, basis: AdoptBasis, r: ReturnType<typeof rngFor>) {
    const pm = p.pm ?? ADMIN;
    const sponsor = p.sponsor as string;
    const months = (m: number) => add(asOf, -Math.round(m * MONTH));
    // the timeline, in months before "today": entered Stage 0, Gate A, and (where reached) Gate 3 or the exit
    const T = {
      GA_READY: { s0: 0.7 }, GA_J6: { s0: 0.9 },
      PILOT: { s0: 4, ga: 3.1 }, PILOT_NEAR: { s0: 6.6, ga: 5.6 }, PILOT_OVER: { s0: 11.2, ga: 10.1 },
      PAST: { s0: 14, ga: 13.1, g3: 6.2 }, PAST2: { s0: 19, ga: 18, g3: 9.6 },
      RETURNED: { s0: 12, ga: 11, back: 2.4 }, STOPPED: { s0: 10.5, ga: 9.6, stop: 1.6 },
    }[st] as { s0: number; ga?: number; g3?: number; back?: number; stop?: number };
    const s0 = months(T.s0), ga = T.ga != null ? months(T.ga) : null, g3 = T.g3 != null ? months(T.g3) : null;
    const back = T.back != null ? months(T.back) : null, stop = T.stop != null ? months(T.stop) : null;
    const pilotMonths = st === 'PILOT_OVER' || st === 'PILOT_NEAR' ? 6 : r.pick([4, 5, 6]);
    const phase = st.startsWith('GA') ? 0 : st.startsWith('PILOT') || st === 'STOPPED' ? 3 : st === 'RETURNED' ? 1 : 4;
    const status = st === 'STOPPED' ? 'SUNSET' : 'ACTIVE';
    const pathway = st === 'RETURNED' ? 'STANDARD' : 'ADOPT';

    await tx.query('DELETE FROM gate_board_item WHERE project_id=$1', [p.id]);
    await tx.query('DELETE FROM value_snapshot WHERE project_id=$1', [p.id]);
    await tx.query('DELETE FROM gate_decision WHERE project_id=$1 AND synthetic', [p.id]);
    await tx.query('DELETE FROM criterion_status WHERE project_id=$1 AND synthetic', [p.id]);
    await tx.query('DELETE FROM phase_record WHERE project_id=$1 AND synthetic', [p.id]);
    await tx.query(`DELETE FROM audit_event WHERE synthetic AND entity = 'project' AND entity_id = $1 AND action IN ('GATE_DECISION','CRITERION')`, [p.esh_id]);
    await tx.query('UPDATE project SET esf_phase=$2, esf_status=$3, pathway=$4 WHERE id=$1', [p.id, phase, status, pathway]);

    /* phases */
    const ph: [number, Date, Date | null][] = [[0, s0, ga]];
    if (ga) ph.push([3, ga, g3 ?? back ?? stop ?? null]);
    if (g3) ph.push([4, g3, null]);
    if (back) ph.push([1, back, null]);
    for (const [k, from, to] of ph)
      await tx.query('INSERT INTO phase_record (project_id, phase, entered_at, exited_at, synthetic) VALUES ($1,$2,$3,$4,true)', [p.id, k, iso(from), to ? iso(to) : null]);

    /* the lane request */
    const note = basis === 'PROVEN_PRODUCT' ? r.pick(['In production use at another DoD agency; configured, not developed', 'Commercial product already fielded across a federal agency', 'Government-off-the-shelf tool already authorized elsewhere in DoD'])
      : basis === 'SCALE_OUT' ? `Already at scale at ${scaled.find(s => s !== sponsor) ?? 'another DLA organization'}; extending it to ${sponsor}`
      : 'Operational need documented and signed by the sponsoring SES';
    const measures = r.pick(['Cycle time down 30% at the pilot site, with operators using it daily by month 3',
      'Error rate under 2% on live transactions; 80% of pilot users active at month 4',
      'Manual touches cut by half on the pilot workload; no new cyber findings']);
    await tx.query(`INSERT INTO project_lane (project_id, basis, basis_note, pilot_months, measures, need_by, requested_by, requested_at, returned_at, returned_note, synthetic)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true)`,
      [p.id, basis, note, pilotMonths, st === 'GA_J6' ? null : measures, basis === 'URGENT_NEED' ? iso(add(asOf, 150)) : null, pm, iso(add(s0, 2)),
        back ? iso(back) : null, back ? 'The pilot missed its measures at the pilot site; re-entering at Phase I with the pilot evidence on the record.' : null]);

    /* criteria: Gate 0 and the Gate A rows, then Gate 3 for projects past the pilot */
    const crit = async (gate: number, ord: number, status: string, at: Date, evidence: string, by: string) => {
      const id = critId.get(`${gate}:${ord}`); if (!id) return;
      await tx.query(`INSERT INTO criterion_status (project_id, criterion_id, status, evidence, updated_by, updated_at, synthetic) VALUES ($1,$2,$3,$4,$5,$6,true)
        ON CONFLICT (project_id, criterion_id) DO UPDATE SET status = EXCLUDED.status, evidence = EXCLUDED.evidence, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at, synthetic = true`,
        [p.id, id, status, evidence, by, at.toISOString()]);
    };
    const gaEnd = ga ?? asOf;
    const span = (gaEnd.getTime() - s0.getTime()) / 864e5;
    const at = (f: number) => add(s0, Math.max(1, Math.round(span * f)));
    const g0Evidence: Record<number, [string, string]> = {
      1: [`LOI signed by ${sponsor} SES`, `${sponsor} — sponsor`], 2: ['Problem statement filed with the sponsor', pm], 3: ['Value path declared on the value case', pm],
      4: ['ROM lifecycle cost on the value case (license and integration)', pm], 5: ['Overlap check: no disqualifying duplication', pm],
      6: ['Change-impact screen answered; staffing plan agreed', 'J1 Human Capital Transformation'],
      7: [`${ADOPT_BASIS[basis]}: ${note}`, pm], 8: [`${sponsor} SES signed at entry`, `${sponsor} — sponsor`],
      9: ['Zero trust screen passed; authorization by reciprocity with the existing ATO', 'DLA J6'], 10: ['Contracting route named; no conflict of interest found', 'DLA J7'],
      11: ['Cost and benefit estimate reviewed', 'DLA J8'], 12: [`Pilot measures and a ${pilotMonths}-month time box agreed with the sponsor`, pm],
    };
    for (const [i, c] of CRITERIA[0].entries()) {
      const ord = i + 1;
      const [ev, by] = g0Evidence[ord] ?? [c.t, pm];
      if (st === 'GA_J6' && ord === 9) continue;   // J6 still working the authorization path
      if (st === 'GA_J6' && ord === 12) continue;  // measures wait on the authorization scope
      await crit(0, ord, 'MET', at(0.25 + 0.7 * (ord / 12)), ev, by);
    }
    if (['PILOT_NEAR', 'PAST', 'PAST2', 'PILOT', 'PILOT_OVER', 'STOPPED'].includes(st) && ga) {
      const g3At = g3 ?? asOf;
      const pspan = (g3At.getTime() - ga.getTime()) / 864e5;
      const at3 = (f: number) => add(ga, Math.max(1, Math.round(pspan * f)));
      const done3: number[] = st === 'PAST' || st === 'PAST2' || st === 'PILOT_NEAR' ? [1, 2, 3, 4, 5, 6, 7] : st === 'PILOT' ? [3, 4] : st === 'PILOT_OVER' ? [3, 4, 5] : [3];
      const ev3: Record<number, [string, string]> = {
        1: [`Funding commitment signed by the ${sponsor} SES`, `${sponsor} — sponsor`], 2: ['Pilot site plus a second site with real users', pm], 3: ['ATO by reciprocity confirmed', 'DLA J6'],
        4: ['Connected to the J6 sandbox', 'DLA J6'], 5: ['No R&D bridge needed: licenses on sponsor O&M (to confirm with OGC)', pm],
        6: [`Change management statement drafted for the ${FORUM} brief`, 'J1 Human Capital Transformation'], 7: [`Pathway committed: ${sponsor}, sponsor funding line, POM year set`, `${sponsor} — sponsor`],
      };
      for (const ord of done3) await crit(3, ord, 'MET', at3(0.3 + 0.08 * ord), ev3[ord][0], ev3[ord][1]);
    }

    /* gate decisions */
    const dec = async (gate: number, outcome: string, date: Date, authority: string, rationale: string, extra: { exit_reason?: string; technical_result?: string } = {}) => {
      const id = (await tx.query<any>(`INSERT INTO gate_decision (project_id, gate, outcome, decided_at, authority, rationale, recorded_by, created_at, exit_reason, technical_result, lane, synthetic)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ADOPT',true) RETURNING id`, [p.id, gate, outcome, iso(date), authority, rationale, ADMIN, date.toISOString(), extra.exit_reason ?? null, extra.technical_result ?? null])).rows[0].id;
      await tx.query(`INSERT INTO value_snapshot (project_id, gate, decision_id, outcome, taken_at, annual_value, path, metric, j8_certified, synthetic)
        SELECT $1, $2, $3, $4, $5, v.annual_value, v.path, v.metric, v.j8_certified AND $2 >= 3, true FROM value_case v WHERE v.project_id = $1 ORDER BY v.is_primary DESC LIMIT 1`, [p.id, gate, id, outcome, iso(date)]);
      await tx.query(`INSERT INTO audit_event (at, actor, entity, entity_id, action, before, after, synthetic) VALUES ($1,$2,'project',$3,'GATE_DECISION',NULL,$4,true)`,
        [date.toISOString(), authority === FORUM_SEAT ? FORUM_SEAT : ADMIN, p.esh_id, JSON.stringify({ gate, lane: 'ADOPT', outcome, rationale })]);
    };
    await tx.query(`INSERT INTO audit_event (at, actor, entity, entity_id, action, before, after, synthetic) VALUES ($1,$2,'project',$3,'ADOPT_LANE',NULL,$4,true)`,
      [add(s0, 2).toISOString(), pm, p.esh_id, JSON.stringify({ basis, pilot_months: pilotMonths })]);
    if (ga) await dec(0, 'PASS', ga, J68, `Gate A (adopt lane): ${ADOPT_BASIS[basis].toLowerCase()}; sponsor SES signed at entry; J6 authorization by reciprocity; pilot of ${pilotMonths} months against agreed measures.`);
    if (g3) await dec(3, 'PASS', g3, FORUM_SEAT, `Pilot met its measures. ${sponsor} SES signed the funding commitment; decided by paper between meetings.`);
    if (back) await dec(3, 'REROUTE', back, J68, 'The pilot missed its measures; returns to the standard path at Phase I with the pilot evidence on the record.');
    if (stop) await dec(3, 'SUNSET', stop, J68, 'The pilot showed the product does not fit DLA’s workflow; stopped after the pilot, as the lane intends.', { exit_reason: 'VALUE', technical_result: 'PARTIAL' });

    /* dockets: a ready Gate A on the next J68 board; a pilot near Gate 3 on the senior forum's */
    if (st === 'GA_READY' && j68Board) await tx.query(`INSERT INTO gate_board_item (board_id, project_id, gate, ord) VALUES ($1,$2,0,
      (SELECT coalesce(max(ord), 0) + 1 FROM gate_board_item WHERE board_id = $1)) ON CONFLICT DO NOTHING`, [j68Board.id, p.id]);
    const forumBoard = boards.find((b: any) => b.authority === FORUM_SEAT);
    if (st === 'PILOT_NEAR' && forumBoard) await tx.query(`INSERT INTO gate_board_item (board_id, project_id, gate, ord, note) VALUES ($1,$2,3,
      (SELECT coalesce(max(ord), 0) + 1 FROM gate_board_item WHERE board_id = $1), 'Adopt lane: may be decided by paper before the meeting') ON CONFLICT DO NOTHING`, [forumBoard.id, p.id]);
  }
}
