/* Enterprise Problem Statements (EPS).

   DLA's 16 enterprise problem statements, their 63 sub-problems and ~170 use cases, each use case with the MSCs and J-codes
   that raised it. The taxonomy is customer data: it is read from eps.local.json (git-ignored) and the Hub works without it.

   Every project is matched to the use cases its text addresses, with the same similarity machinery as the overlap check.
   Matches are suggestions until the project's PM (or the J68 admin) confirms or rejects them; only those decisions are stored.
   Because each use case records who raised it, a project's use cases say which other MSCs it could serve, and why. */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { z } from 'zod';
import { ROOT } from './config.js';
import { audit } from './db/db.js';
import { explain, vectorize, words } from './overlap.js';

type Q = PGlite | Transaction;
type Use = { id: string; ref: string; text: string; source: string; raisedBy: string[] };
type Sub = { id: string; title: string; desc: string; uses: Use[] };
type Statement = { id: string; title: string; statement: string; subs: Sub[] };
type Taxonomy = { source: string; statements: Statement[] };
type Flat = { use: Use; sub: Sub; eps: Statement };

/** A suggestion needs this much similarity to show; the best one per project is kept a little lower so most projects get one. */
const MIN = 0.16, MIN_BEST = 0.12, PER_PROJECT = 4;
const LIVE = ['ACTIVE', 'HOLD'];
/** Raisers that are not one organization: shown, but not offered as "could also serve". */
const BROAD = new Set(['DLA Enterprise', 'All MSCs', 'Military Services (all)']);

const path = resolve(ROOT, 'eps.local.json');
const tax: Taxonomy | null = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
const flat: Flat[] = tax ? tax.statements.flatMap(eps => eps.subs.flatMap(sub => sub.uses.map(use => ({ use, sub, eps })))) : [];
const byUseId = new Map(flat.map((f, i) => [f.use.id, i]));
export const epsLoaded = () => !!tax;

/** Does a use case raised by `raiser` concern `org`? Same name, or one is a division of the other (Troop Support and Troop Support — C&T). */
export const concerns = (raiser: string, org: string) => raiser === org || org.startsWith(raiser + ' — ') || raiser.startsWith(org + ' — ');

type Doc = { id: number; esh_id: string; title: string; description: string; esf_phase: number | null; esf_status: string | null };
type Hit = { u: number; s: number; why: string[]; status: 'SUGGESTED' | 'CONFIRMED' };
let cache: { key: string; docs: Doc[]; byProject: Map<number, Hit[]>; byUse: Map<number, { pid: number; s: number; status: string }[]> } | null = null;

async function index(q: Q) {
  const key = (await q.query<any>(`SELECT (SELECT count(*) FROM project)::int n, (SELECT coalesce(sum(length(title) + length(coalesce(description, ''))), 0) FROM project)::int len,
      (SELECT max(updated_at)::text FROM project) u, (SELECT count(*) FROM project_use)::int d, (SELECT max(decided_at)::text FROM project_use) du`)).rows[0];
  const k = `${key.n}:${key.len}:${key.u}:${key.d}:${key.du}`;
  if (cache?.key === k) return cache;
  const docs: Doc[] = (await q.query<any>(`SELECT id, esh_id, title, coalesce(description, '') description, esf_phase, esf_status FROM project ORDER BY id`)).rows;
  const display = new Map<string, string>();
  const ptf = docs.map(d => vectorize(d, display));
  const utf = flat.map(f => vectorize({ title: f.use.text, description: `${f.sub.title}. ${f.sub.desc}` }, display));
  // one vocabulary over projects and use cases, so a word common in either is discounted
  const df = new Map<string, number>();
  for (const tf of [...ptf, ...utf]) for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const N = ptf.length + utf.length;
  const vec = (tf: Map<string, number>) => {
    const v = new Map<string, number>();
    for (const [t, c] of tf) { const d = df.get(t)!; if (d > N * 0.25) continue; v.set(t, (1 + Math.log(c)) * Math.log(1 + N / d)); }
    const len = Math.sqrt([...v.values()].reduce((a, x) => a + x * x, 0)) || 1;
    for (const [t, x] of v) v.set(t, x / len);
    return v;
  };
  const pv = ptf.map(vec), uv = utf.map(vec);
  const ptok = docs.map(d => words(d.title + ' ' + d.description)), utok = flat.map(f => words(f.use.text + ' ' + f.sub.title));
  const post = new Map<string, number[]>();
  uv.forEach((v, j) => { for (const t of v.keys()) (post.get(t) ?? post.set(t, []).get(t)!).push(j); });

  const decided = new Map<number, Map<number, string>>();
  for (const r of (await q.query<any>(`SELECT project_id, use_id, status FROM project_use`)).rows) {
    const j = byUseId.get(r.use_id); if (j == null) continue;
    (decided.get(r.project_id) ?? decided.set(r.project_id, new Map()).get(r.project_id)!).set(j, r.status);
  }
  const byProject = new Map<number, Hit[]>(), byUse = new Map<number, { pid: number; s: number; status: string }[]>();
  pv.forEach((v, i) => {
    const acc = new Map<number, number>();
    for (const [t, x] of v) for (const j of post.get(t) ?? []) acc.set(j, (acc.get(j) ?? 0) + x * uv[j].get(t)!);
    const dec = decided.get(docs[i].id) ?? new Map();
    const ranked = [...acc.entries()].filter(([j]) => dec.get(j) !== 'REJECTED').sort((a, b) => b[1] - a[1]);
    const keep = ranked.filter(([, s], n) => s >= MIN || (n === 0 && s >= MIN_BEST)).slice(0, PER_PROJECT);
    const hits: Hit[] = keep.map(([j, s]) => ({ u: j, s, why: explain(ptok[i], utok[j], v, uv[j], display), status: dec.get(j) === 'CONFIRMED' ? 'CONFIRMED' : 'SUGGESTED' }));
    for (const [j, st] of dec) if (st === 'CONFIRMED' && !hits.some(h => h.u === j)) hits.push({ u: j, s: acc.get(j) ?? 0, why: [], status: 'CONFIRMED' });
    hits.sort((a, b) => (a.status === b.status ? b.s - a.s : a.status === 'CONFIRMED' ? -1 : 1));
    byProject.set(docs[i].id, hits);
    for (const h of hits) (byUse.get(h.u) ?? byUse.set(h.u, []).get(h.u)!).push({ pid: docs[i].id, s: h.s, status: h.status });
  });
  cache = { key: k, docs, byProject, byUse };
  return cache;
}

const useOut = (j: number) => { const f = flat[j]; return { id: f.use.id, ref: f.use.ref, text: f.use.text, raisedBy: f.use.raisedBy, source: f.use.source,
  sub: { id: f.sub.id, title: f.sub.title }, eps: { id: f.eps.id, title: f.eps.title } }; };
const isLive = (d: Doc) => LIVE.includes(d.esf_status ?? '');
const stateOf = (d: Doc) => (isLive(d) ? 'LIVE' : d.esf_status === 'AT_SCALE' ? 'AT_SCALE' : 'CLOSED');
type Status = 'ADDRESSED' | 'PAST' | 'GAP';
/** A use case is addressed when a live or fielded project works on it, "past" when only finished or exited projects did, a gap otherwise. */
function statusOf(I: { docs: Doc[]; byUse: Map<number, { pid: number }[]> }, j: number, byId: Map<number, Doc>): Status {
  const st = (I.byUse.get(j) ?? []).map(a => stateOf(byId.get(a.pid)!));
  return st.some(x => x !== 'CLOSED') ? 'ADDRESSED' : st.length ? 'PAST' : 'GAP';
}
const MSCS = ['DLA Aviation', 'DLA Land & Maritime', 'DLA Troop Support', 'DLA Distribution', 'DLA Disposition Services', 'DLA Energy'];
/** The column an organization falls under in the problem × organization matrix (divisions roll up to their MSC). */
const colOf = (o: string) => o.split(' — ')[0];
const groupOf = (o: string) => (MSCS.includes(colOf(o)) ? 'MSC' : /^DLA J\d/.test(o) ? 'J-code' : 'Other');
const count = (xs: Status[]) => ({ addressed: xs.filter(x => x === 'ADDRESSED').length, past: xs.filter(x => x === 'PAST').length, gap: xs.filter(x => x === 'GAP').length });

/** A project's problem-statement alignment and the organizations it could also serve, with the use cases that say so. */
export async function epsFor(q: Q, projectId: number) {
  if (!tax) return { loaded: false, tags: [], appliesTo: [] };
  const I = await index(q);
  const tags = (I.byProject.get(projectId) ?? []).map(h => ({ ...useOut(h.u), score: Math.round(h.s * 100) / 100, why: h.why, status: h.status }));
  const linked = (await q.query<any>(`SELECT DISTINCT o.name FROM project_org po JOIN org o ON o.id = po.org_id WHERE po.project_id = $1`, [projectId])).rows.map((r: any) => r.name);
  const orgs = new Map<string, { org: string; uses: { id: string; ref: string; text: string; status: string }[] }>();
  for (const t of tags) for (const o of t.raisedBy) {
    if (BROAD.has(o) || o === 'DLA J68' || linked.some((l: string) => concerns(o, l))) continue;
    (orgs.get(o) ?? orgs.set(o, { org: o, uses: [] }).get(o)!).uses.push({ id: t.id, ref: t.ref, text: t.text, status: t.status });
  }
  return { loaded: true, tags, appliesTo: [...orgs.values()].sort((a, b) => b.uses.length - a.uses.length || a.org.localeCompare(b.org)), linked };
}

/** Projects that address use cases an organization raised: the cross-MSC view, and the reasons behind "projects you may want to know about". */
export async function acrossFor(q: Q, org: string) {
  const I = await index(q);
  const rows = new Map<number, { uses: Set<number>; best: number; confirmed: boolean }>();
  flat.forEach((f, j) => {
    if (!f.use.raisedBy.some(r => concerns(r, org))) return;
    for (const a of I.byUse.get(j) ?? []) {
      const r = rows.get(a.pid) ?? rows.set(a.pid, { uses: new Set(), best: 0, confirmed: false }).get(a.pid)!;
      r.uses.add(j); r.best = Math.max(r.best, a.s); if (a.status === 'CONFIRMED') r.confirmed = true;
    }
  });
  const ids = [...rows.keys()];
  const meta = new Map((await q.query<any>(`SELECT p.id, p.program_code, pe.name pm,
      (SELECT string_agg(DISTINCT o.name, ' · ') FROM project_org po JOIN org o ON o.id = po.org_id WHERE po.project_id = p.id AND po.role IN ('SPONSOR','CO_SPONSOR')) sponsors,
      (SELECT array_agg(DISTINCT o.name) FROM project_org po JOIN org o ON o.id = po.org_id WHERE po.project_id = p.id) orgs
    FROM project p LEFT JOIN person pe ON pe.id = p.pm_id WHERE p.id = ANY($1)`, [ids])).rows.map((r: any) => [r.id, r]));
  const byId = new Map(I.docs.map(d => [d.id, d]));
  const items = ids.map(pid => {
    const d = byId.get(pid)!, r = rows.get(pid)!, m = meta.get(pid) ?? {};
    const linked = (m.orgs ?? []).some((o: string) => concerns(o, org));
    const uses = [...r.uses].map(useOut);
    return { esh_id: d.esh_id, title: d.title, esf_phase: d.esf_phase, esf_status: d.esf_status, state: stateOf(d), program_code: m.program_code ?? null,
      pm: m.pm ?? null, sponsors: m.sponsors ?? null, linked, confirmed: r.confirmed, score: Math.round(r.best * 100) / 100, uses,
      eps: [...new Set(uses.map(u => u.eps.id))] };
  }).sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || b.score - a.score);
  return items;
}

/** Live projects whose use cases were raised by two or more MSCs: work with reach beyond one supply chain. */
async function multiMsc(q: Q) {
  const I = await index(q);
  let n = 0, live = 0;
  for (const d of I.docs) {
    if (!isLive(d)) continue; live++;
    const msc = new Set<string>();
    for (const h of I.byProject.get(d.id) ?? []) for (const o of flat[h.u].use.raisedBy) if (!BROAD.has(o) && !/^DLA J\d/.test(o)) msc.add(o.split(' — ')[0]);
    if (msc.size >= 2) n++;
  }
  return { n, live };
}

type Deps = { wrap: (fn: (req: FastifyRequest, u: any) => Promise<unknown>) => any; canEdit: (u: any, p: any) => boolean;
  projectByEsh: (q: Q, esh: string) => Promise<Record<string, any>>; HttpError: new (s: number, m: string) => Error };

/** The organization a seat speaks for, as named in the taxonomy. */
export async function seatOrg(q: Q, me: any): Promise<string | null> {
  if (me.role === 'SPONSOR' && me.org_id) return (await q.query<any>(`SELECT name FROM org WHERE id = $1`, [me.org_id])).rows[0]?.name ?? null;
  if (['J1', 'J6', 'J7', 'J8'].includes(me.role)) return `DLA ${me.role}`;
  return null;
}

export function registerEps(app: FastifyInstance, db: PGlite, h: Deps) {
  const notLoaded = { loaded: false, note: 'The Enterprise Problem Statements are not loaded. Add eps.local.json (DLA-provided) to the Hub folder and restart.' };

  app.get('/api/eps', h.wrap(async () => {
    if (!tax) return notLoaded;
    const I = await index(db);
    const byId = new Map(I.docs.map(d => [d.id, d]));
    const liveOf = (j: number) => (I.byUse.get(j) ?? []).filter(a => isLive(byId.get(a.pid)!));
    const status = flat.map((_, j) => statusOf(I, j, byId));
    const cols = new Map<string, { key: string; label: string; group: string; n: number }>();
    for (const f of flat) for (const o of f.use.raisedBy) { const k = colOf(o); const c = cols.get(k) ?? cols.set(k, { key: k, label: k.replace(/^DLA /, ''), group: groupOf(o), n: 0 }).get(k)!; c.n++; }
    const G = ['MSC', 'J-code', 'Other'];
    const columns = [...cols.values()].sort((a, b) => G.indexOf(a.group) - G.indexOf(b.group) || (a.group === 'MSC' ? MSCS.indexOf(a.key) - MSCS.indexOf(b.key) : a.group === 'J-code' ? Number(a.key.slice(5)) - Number(b.key.slice(5)) : b.n - a.n));
    const statements = tax.statements.map(eps => {
      const js = flat.map((f, j) => (f.eps === eps ? j : -1)).filter(j => j >= 0);
      const cells: Record<string, { n: number; gap: number }> = {};
      for (const j of js) for (const k of new Set(flat[j].use.raisedBy.map(colOf))) { const c = cells[k] ??= { n: 0, gap: 0 }; c.n++; if (status[j] === 'GAP') c.gap++; }
      const live = new Set(js.flatMap(j => liveOf(j).map(a => a.pid)));
      const raisers = new Map<string, number>();
      for (const j of js) for (const o of flat[j].use.raisedBy) raisers.set(o, (raisers.get(o) ?? 0) + 1);
      return { id: eps.id, title: eps.title, statement: eps.statement, subs: eps.subs.length, uses: js.length, live: live.size,
        gaps: js.filter(j => status[j] === 'GAP').length, thin: js.filter(j => liveOf(j).length === 1).length,
        status: count(js.map(j => status[j])), cells,
        dots: js.map(j => ({ id: flat[j].use.id, ref: flat[j].use.ref, sub: flat[j].sub.id, text: flat[j].use.text, status: status[j] })),
        raisedBy: [...raisers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([o, n]) => ({ org: o, n })) };
    });
    const tagged = I.docs.filter(d => isLive(d) && (I.byProject.get(d.id) ?? []).length).length;
    return { loaded: true, source: tax.source, statements, columns, status: count(status), totals: { statements: statements.length, subs: flat.reduce((s, f) => s.add(f.sub.id), new Set<string>()).size, uses: flat.length,
      gaps: statements.reduce((a, s) => a + s.gaps, 0), tagged, live: I.docs.filter(isLive).length,
      confirmed: (await db.query<any>(`SELECT count(DISTINCT project_id)::int n FROM project_use WHERE status = 'CONFIRMED'`)).rows[0].n }, multi: await multiMsc(db) };
  }));

  app.get('/api/eps/:id', h.wrap(async req => {
    if (!tax) return notLoaded;
    const eps = tax.statements.find(s => s.id === (req.params as any).id);
    if (!eps) throw new h.HttpError(404, 'No such problem statement');
    const I = await index(db);
    const byId = new Map(I.docs.map(d => [d.id, d]));
    const all = tax.statements.map(e => { const js = flat.map((f, j) => (f.eps === e ? j : -1)).filter(j => j >= 0); return { id: e.id, title: e.title, status: count(js.map(j => statusOf(I, j, byId))) }; });
    const subs = eps.subs.map(sub => ({ id: sub.id, title: sub.title, desc: sub.desc, uses: sub.uses.map(use => {
      const j = byUseId.get(use.id)!;
      const projects = (I.byUse.get(j) ?? []).map(a => { const d = byId.get(a.pid)!; return { esh_id: d.esh_id, title: d.title, esf_phase: d.esf_phase, esf_status: d.esf_status, state: stateOf(d), status: a.status, score: Math.round(a.s * 100) / 100 }; })
        .sort((a, b) => Number(b.state === 'LIVE') - Number(a.state === 'LIVE') || Number(b.status === 'CONFIRMED') - Number(a.status === 'CONFIRMED') || b.score - a.score);
      return { id: use.id, ref: use.ref, text: use.text, raisedBy: use.raisedBy, source: use.source, projects, live: projects.filter(p => p.state === 'LIVE').length, status: statusOf(I, j, byId) };
    }) }));
    return { loaded: true, id: eps.id, title: eps.title, statement: eps.statement, subs, all, prev: Number(eps.id) > 1 ? String(Number(eps.id) - 1) : null, next: Number(eps.id) < tax.statements.length ? String(Number(eps.id) + 1) : null };
  }));

  app.get('/api/projects/:esh/eps', h.wrap(async (req, me) => {
    const p = await h.projectByEsh(db, (req.params as any).esh);
    return { ...(await epsFor(db, p.id)), canDecide: h.canEdit(me, p) };
  }));

  const Decide = z.object({ use: z.string().regex(/^\d+\.\d+\.\d+$/), decision: z.enum(['CONFIRMED', 'REJECTED', 'CLEAR']) }).strict();
  app.post('/api/projects/:esh/eps', h.wrap(async (req, me) => {
    if (!tax) throw new h.HttpError(409, notLoaded.note);
    const b = Decide.parse(req.body);
    if (!byUseId.has(b.use)) throw new h.HttpError(400, 'No such use case');
    return db.transaction(async tx => {
      const p = await h.projectByEsh(tx, (req.params as any).esh);
      if (!h.canEdit(me, p)) throw new h.HttpError(403, `Only the PM of ${p.esh_id} or the J68 admin can confirm its problem-statement alignment`);
      const prior = (await tx.query<any>(`SELECT status FROM project_use WHERE project_id = $1 AND use_id = $2`, [p.id, b.use])).rows[0];
      if (b.decision === 'CLEAR') await tx.query(`DELETE FROM project_use WHERE project_id = $1 AND use_id = $2`, [p.id, b.use]);
      else await tx.query(`INSERT INTO project_use (project_id, use_id, status, decided_by) VALUES ($1,$2,$3,$4)
        ON CONFLICT (project_id, use_id) DO UPDATE SET status = EXCLUDED.status, decided_by = EXCLUDED.decided_by, decided_at = now()`, [p.id, b.use, b.decision, me.name]);
      await audit(tx, me.name, 'project', p.esh_id, 'EPS_' + b.decision, prior ? { use: b.use, status: prior.status } : null, b.decision === 'CLEAR' ? null : { use: b.use, status: b.decision });
      return { ok: true };
    });
  }));

  /** Projects that address problems an organization raised, split by whether the organization is already part of them. */
  app.get('/api/across', h.wrap(async (req, me) => {
    if (!tax) return notLoaded;
    const asked = (req.query as any).org as string | undefined;
    const raisers = new Map<string, number>();
    for (const f of flat) for (const o of f.use.raisedBy) if (!BROAD.has(o) && o !== 'DLA J68') raisers.set(o, (raisers.get(o) ?? 0) + 1);
    const orgs = [...raisers.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([org, n]) => ({ org, n, group: groupOf(org) }));
    const mine = await seatOrg(db, me);
    const org = asked && raisers.has(asked) ? asked : mine && orgs.some(o => concerns(o.org, mine)) ? mine : null;
    if (!org) return { loaded: true, orgs, org: null, mine, multi: await multiMsc(db) };
    const items = await acrossFor(db, org);
    const raised = flat.filter(f => f.use.raisedBy.some(r => concerns(r, org))).length;
    const I = await index(db), byId = new Map(I.docs.map(d => [d.id, d]));
    const raisedUses = flat.map((f, j) => (f.use.raisedBy.some(r => concerns(r, org)) ? { ...useOut(j), status: statusOf(I, j, byId), projects: (I.byUse.get(j) ?? []).length } : null)).filter(Boolean);
    return { loaded: true, orgs, org, mine, items, raisedUses, multi: await multiMsc(db),
      stats: { raised, all: items.length, notLinked: items.filter(i => !i.linked).length, liveNotLinked: items.filter(i => !i.linked && i.state === 'LIVE').length,
        closed: items.filter(i => i.state !== 'LIVE').length } };
  }));
}
