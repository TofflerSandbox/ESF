import { PGlite } from '@electric-sql/pglite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { config, ROOT, FORUM_SEAT } from '../config.js';
import { CRITERIA } from '../domain.js';

let db: PGlite | null = null;

/** Open (and migrate) the embedded Postgres database. One process at a time may hold it. */
export async function getDb(): Promise<PGlite> {
  if (db) return db;
  const dir = resolve(ROOT, config.dataDir);
  mkdirSync(dirname(dir), { recursive: true });
  db = new PGlite(dir);
  await db.exec(readFileSync(resolve(ROOT, 'server/db/schema.sql'), 'utf8'));
  await syncReference(db);
  return db;
}

/** Keep gate criteria and built-in users in step with domain.ts (adds J1's criteria to an existing database). */
export async function syncReference(q: { query: PGlite['query'] }) {
  for (const [g, list] of Object.entries(CRITERIA))
    for (const [i, c] of list.entries())
      await q.query(`INSERT INTO criterion_def (gate, ord, text, non_waivable, owner, proposal, lane) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (gate, ord) DO UPDATE SET text = EXCLUDED.text, non_waivable = EXCLUDED.non_waivable, owner = EXCLUDED.owner, proposal = EXCLUDED.proposal, lane = EXCLUDED.lane`,
        [+g, i + 1, c.t, !!c.hard, c.owner ?? 'J68', !!c.proposal, c.lane ?? 'ALL']);
  const hasUsers = (await q.query<{ n: number }>('SELECT count(*)::int n FROM app_user')).rows[0].n > 0;
  if (!hasUsers) return;
  // the gate authority's seat carries the senior forum's configured name; older records follow a rename
  const old = (await q.query<{ name: string }>(`SELECT name FROM app_user WHERE role = 'AUTHORITY' AND name LIKE 'Gate Authority (%)' AND name <> $1`, [FORUM_SEAT])).rows;
  for (const { name } of old) {
    await q.query('UPDATE app_user SET name = $2 WHERE name = $1', [name, FORUM_SEAT]);
    await q.query('UPDATE gate_decision SET authority = $2 WHERE authority = $1', [name, FORUM_SEAT]);
    await q.query('UPDATE gate_board SET authority = $2 WHERE authority = $1', [name, FORUM_SEAT]);
  }
  await q.query(`INSERT INTO app_user (name, role) VALUES ('J1 Human Capital Transformation','J1') ON CONFLICT (name) DO NOTHING`);
  await q.query(`INSERT INTO app_user (name, role) VALUES ('J6 IT and ATO','J6'), ('J7 Contracting','J7'), ('J8 Finance','J8'), ('Office of General Counsel','OGC') ON CONFLICT (name) DO NOTHING`);
  // One sponsor seat per DLA field activity or J-code that sponsors three or more projects. A position, not a person.
  await q.query(`INSERT INTO app_user (name, role, org_id)
    SELECT o.name || ' — sponsor', 'SPONSOR', o.id FROM org o
    WHERE o.kind IN ('DLA_MSC','DLA_JCODE') AND o.name NOT ILIKE '%J68%'
      AND (SELECT count(*) FROM project_org po WHERE po.org_id = o.id AND po.role = 'SPONSOR') >= 3
    ON CONFLICT (name) DO NOTHING`);
  await q.query(`DELETE FROM app_user WHERE role = 'SPONSOR' AND name ILIKE '%J68%'`);   // J68 acts through the admin seat
}

export async function closeDb() {
  if (db) { await db.close(); db = null; }
}

/** Append-only audit record. Call inside the same transaction as the change. */
export async function audit(
  q: { query: PGlite['query'] },
  actor: string, entity: string, entityId: string, action: string,
  before: unknown, after: unknown,
) {
  await q.query(
    'INSERT INTO audit_event (actor, entity, entity_id, action, before, after) VALUES ($1,$2,$3,$4,$5,$6)',
    [actor, entity, entityId, action, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after)],
  );
}
