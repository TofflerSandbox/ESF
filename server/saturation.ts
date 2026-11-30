/* Change saturation (J1 / HCT): where in the workforce changes pile up, by organization and fiscal quarter.
   The server returns each workforce impact (project × organization × occupational series) with its go-live date;
   the page places each one on the quarters it is in flight (preparing before go-live, absorbing after) and scores
   the load per organization, so the window and the measures can be changed without another request. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PGlite } from '@electric-sql/pglite';
import { AS_OF } from './config.js';

type Wrap = (fn: (req: FastifyRequest, u: any) => Promise<unknown>) => any;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const MSCS = ['DLA Aviation', 'DLA Disposition Services', 'DLA Distribution', 'DLA Energy', 'DLA Land & Maritime', 'DLA Troop Support'];

/** Fiscal quarter of a date (the federal FY starts 1 October). */
const fq = (d: Date) => { const fy = d.getUTCFullYear() + (d.getUTCMonth() >= 9 ? 1 : 0); return { fy, q: Math.floor(((d.getUTCMonth() + 3) % 12) / 3) + 1 }; };
/** First day of fiscal quarter n, where n = fy * 4 + (q - 1). */
const qStart = (n: number) => { const fy = Math.floor(n / 4), q = n % 4; return new Date(Date.UTC(fy - 1, 9 + 3 * q, 1)); };

export function registerSaturation(app: FastifyInstance, db: PGlite, deps: { wrap: Wrap }) {
  const q = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as any[];

  app.get('/api/saturation', deps.wrap(async () => {
    const now = fq(AS_OF), n0 = now.fy * 4 + (now.q - 1);
    // two quarters back (changes still being absorbed) to six ahead
    const quarters = [];
    for (let n = n0 - 2; n <= n0 + 6; n++) {
      const s = qStart(n), e = new Date(qStart(n + 1).getTime() - 864e5);
      quarters.push({ key: `FY${String(Math.floor(n / 4)).slice(-2)} Q${(n % 4) + 1}`, start: iso(s), end: iso(e), current: n === n0, past: n < n0 });
    }
    const from = quarters[0].start, to = quarters[quarters.length - 1].end;
    const [items, unassessed] = await Promise.all([
      // live and recently scaled work only; anything whose in-flight window could touch the grid (go-live up to a year either side)
      q(`SELECT p.esh_id, p.title, p.esf_phase, p.esf_status, w.org, w.series, w.series_title, w.headcount, w.change_type,
           w.go_live, w.training_pct, w.training_timing, w.union_notice, w.synthetic
         FROM workforce_impact w JOIN project p ON p.id = w.project_id
         WHERE p.esf_status IN ('ACTIVE','HOLD','AT_SCALE') AND w.go_live IS NOT NULL
           AND w.go_live >= $1::date - 365 AND w.go_live <= $2::date + 120
         ORDER BY w.org, w.go_live, p.esh_id`, [from, to]),
      // intake screens that say people will (or may) work differently but have no impact assessment yet: not on the grid
      q(`SELECT count(*)::int n FROM change_screen s JOIN project p ON p.id = s.project_id
         WHERE p.esf_status IN ('ACTIVE','HOLD') AND s.works_differently <> 'NO'
           AND NOT EXISTS (SELECT 1 FROM workforce_impact w WHERE w.project_id = p.id)`).then(r => r[0].n),
    ]);
    return {
      asOf: iso(AS_OF), quarters,
      items: items.map(i => ({ ...i, go_live: iso(new Date(i.go_live)) })),
      // an enterprise-wide change reaches every Major Subordinate Command
      mscs: MSCS,
      unassessed,
    };
  }));
}
