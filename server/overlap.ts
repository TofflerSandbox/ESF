/* Duplication and lineage.

   A similarity index over every project (title weighted twice, description, and the concept features from the portfolio
   search: "augmented reality" and "HoloLens" count as the same topic). Each project's nearest neighbours are flagged as
   possible overlaps until someone links them (follow-on, duplicate, related) or dismisses them (not related).
   The Hub checks the ESF's Gate 0 criterion "No disqualifying duplication": it can be met only when every strong overlap
   is resolved, so a new start is checked against what the portfolio has already done. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { z } from 'zod';
import { audit } from './db/db.js';
import { CONCEPTS, GENERIC, STOP, norm, stem } from './assist.js';
import { EXIT_REASONS, titleStem } from './domain.js';

type Q = PGlite | Transaction;
export const STRONG = 0.42;       // a likely overlap: must be resolved before Gate 0
export const POSSIBLE = 0.28;     // worth a look
export const OVERLAP_CRIT = { gate: 0, ord: 5 };
export const LINK_KIND: Record<string, { l: string; d: string }> = {
  FOLLOW_ON: { l: 'Follow-on', d: 'Continues the earlier effort' },
  DUPLICATE: { l: 'Duplicate record', d: 'The same effort recorded twice' },
  RELATED: { l: 'Related', d: 'Overlapping work; distinct efforts that should know about each other' },
  PLANNED: { l: 'Planned overlap', d: 'Deliberate: parallel or complementary efforts by design (e.g. competing prototypes)' },
  NOT_RELATED: { l: 'Not related', d: 'Reviewed: similar wording, different work' },
};
export const LINK_KINDS = ['FOLLOW_ON', 'DUPLICATE', 'RELATED', 'PLANNED', 'NOT_RELATED'] as const;

/* Words that match across many project texts without saying anything about the work. Kept out of the "why" shown to reviewers. */
const SOFT = new Set(('services service innovation innovations innovative quantified quantitatively quantify dimensional infer improved improve improving improvement '
  + 'based using development develop developing advanced new novel system systems technology technologies solution solutions capability capabilities approach '
  + 'process processes increase increased reduce reduced ability support provide provides phase analysis evaluation evaluate study effort current ensure enable '
  + 'expansion transition innovations demonstrate demonstration performance efficient efficiency enhanced enhance high low cost costs data '
  + 'upon builds build building ongoing engaging engage product products research center productivity produce produced various within across multiple existing '
  + 'model models method methods tool tools design designs program programs effort efforts initiative').split(' '));
const plain = (w: string) => w.length > 3 && !/ly$/.test(w) && !SOFT.has(w);
const phraseWord = (w: string) => w.length > 2 && !/ly$/.test(w) && !SOFT.has(w);

type Doc = { id: number; esh_id: string; title: string; description: string; program_code: string | null; esf_phase: number | null; esf_status: string | null; first_fy: number | null; stem: string };
type Vec = Map<string, number>;
let cache: { key: string; docs: Doc[]; vecs: Vec[]; toks: string[][]; display: Map<string, string>; nn: Map<number, { j: number; s: number; why: string[]; sameName: boolean }[]> } | null = null;

/** Why two texts match, in words a reviewer can check: shared phrases first, then shared topics, then distinctive shared words. */
export function explain(ta: string[], tb: string[], va: Vec, vb: Vec, display: Map<string, string>) {
  const bi = (t: string[]) => { const s = new Set<string>(); for (let k = 0; k + 1 < t.length; k++) if (phraseWord(t[k]) && phraseWord(t[k + 1]) && t[k] !== t[k + 1]) s.add(t[k] + ' ' + t[k + 1]); return s; };
  const bb = bi(tb), phrases = [...bi(ta)].filter(p => bb.has(p)).slice(0, 3);
  const inPhrase = new Set(phrases.flatMap(p => p.split(' ')));
  const shared = [...va.keys()].filter(t => vb.has(t)).sort((x, y) => va.get(y)! * vb.get(y)! - va.get(x)! * vb.get(x)!);
  const topics = shared.filter(t => t.startsWith('§')).map(t => display.get(t) ?? t.slice(1));
  const words = shared.filter(t => !t.startsWith('§')).map(t => display.get(t) ?? t).filter(w => plain(w) && !inPhrase.has(w));
  return [...phrases, ...topics, ...words].slice(0, 5);
}

export const words = (s: string) => (s.toLowerCase().replace(/[’']/g, '').match(/[a-z][a-z0-9]+/g) ?? []).filter(w => w.length > 2 && !STOP.has(w));
const CONCEPT_NAMES = new Set(CONCEPTS.map(c => c.name));
const conceptTriggers = CONCEPTS.map(c => ({ name: c.name, trig: c.triggers.map(norm) }));

export function vectorize(text: { title: string; description: string }, display: Map<string, string>) {
  const tf = new Map<string, number>();
  const add = (k: string, w: number) => tf.set(k, (tf.get(k) ?? 0) + w);
  for (const [s, w] of [[text.title, 2], [text.description, 1]] as const)
    for (const raw of words(s)) { const k = stem(raw); if (GENERIC.has(k) || GENERIC.has(raw)) continue; add(k, w); if (!display.has(k)) display.set(k, raw); }
  const n = norm(text.title + ' ' + text.description);
  for (const c of conceptTriggers) if (c.trig.some(t => n.includes(t))) { add('§' + c.name, 2); display.set('§' + c.name, c.name); }
  return tf;
}

/** Build (or reuse) the index; rebuilt whenever any project's text changes. */
async function index(q: Q) {
  const key = (await q.query<any>(`SELECT count(*)::int n, coalesce(sum(length(title) + length(coalesce(description, ''))), 0)::int len, max(updated_at)::text u FROM project`)).rows[0];
  const k = `${key.n}:${key.len}:${key.u}`;
  if (cache?.key === k) return cache;
  const docs: Doc[] = (await q.query<any>(`SELECT id, esh_id, title, coalesce(description, '') description, program_code, esf_phase, esf_status, first_fy FROM project ORDER BY id`)).rows
    .map((d: any) => ({ ...d, stem: titleStem(d.title) }));
  const display = new Map<string, string>();
  const tfs = docs.map(d => vectorize(d, display));
  const toks = docs.map(d => words(d.title + ' ' + d.description));
  const df = new Map<string, number>();
  for (const tf of tfs) for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const N = docs.length;
  const vecs = tfs.map(tf => {
    const v: Vec = new Map();
    for (const [t, c] of tf) { const d = df.get(t)!; if (d > N * 0.25) continue; v.set(t, (1 + Math.log(c)) * Math.log(1 + N / d)); }
    const len = Math.sqrt([...v.values()].reduce((a, x) => a + x * x, 0)) || 1;
    for (const [t, x] of v) v.set(t, x / len);
    return v;
  });
  // inverted index → cosine for every pair that shares a term
  const post = new Map<string, number[]>();
  vecs.forEach((v, i) => { for (const t of v.keys()) (post.get(t) ?? post.set(t, []).get(t)!).push(i); });
  const nn = new Map<number, { j: number; s: number; why: string[]; sameName: boolean }[]>();
  vecs.forEach((v, i) => {
    const acc = new Map<number, number>();
    for (const [t, x] of v) for (const j of post.get(t)!) if (j !== i) acc.set(j, (acc.get(j) ?? 0) + x * vecs[j].get(t)!);
    const sameStem = docs[i].stem.split(' ').length >= 2;
    const list = [...acc.entries()].map(([j, s]) => {
      const same = sameStem && docs[j].stem === docs[i].stem;
      return { j, s: same ? Math.max(s, 0.75) : s, sameName: same };
    }).filter(x => x.s >= 0.18).sort((a, b) => b.s - a.s).slice(0, 12)
      .map(x => ({ ...x, why: explain(toks[i], toks[x.j], v, vecs[x.j], display) }));
    nn.set(i, list);
  });
  cache = { key: k, docs, vecs, toks, display, nn };
  return cache;
}

const LIVE = ['ACTIVE', 'HOLD'];
async function linksOf(q: Q, ids?: number[]) {
  const rows = (await q.query<any>(`SELECT l.*, a.esh_id a_esh, b.esh_id b_esh FROM project_link l JOIN project a ON a.id = l.a_id JOIN project b ON b.id = l.b_id
    ${ids ? 'WHERE l.a_id = ANY($1) OR l.b_id = ANY($1)' : ''}`, ids ? [ids] : [])).rows;
  const pair = new Map<string, any>();
  for (const l of rows) pair.set(`${Math.min(l.a_id, l.b_id)}:${Math.max(l.a_id, l.b_id)}`, l);
  return { rows, pair, get: (x: number, y: number) => pair.get(`${Math.min(x, y)}:${Math.max(x, y)}`) };
}

/** A project's likely overlaps and whether each has been resolved. */
export async function overlapsFor(q: Q, projectId: number) {
  const I = await index(q);
  const i = I.docs.findIndex(d => d.id === projectId);
  if (i < 0) return { candidates: [], unresolvedStrong: [] as any[] };
  const L = await linksOf(q, [projectId]);
  const candidates = (I.nn.get(i) ?? []).filter(n => n.s >= POSSIBLE || n.sameName).map(n => {
    const o = I.docs[n.j], link = L.get(projectId, o.id);
    return { id: o.id, esh_id: o.esh_id, title: o.title, program_code: o.program_code, esf_phase: o.esf_phase, esf_status: o.esf_status, first_fy: o.first_fy,
      score: Math.round(n.s * 100) / 100, strong: n.s >= STRONG, sameName: n.sameName, why: n.why, link: link ? { id: link.id, kind: link.kind } : null };
  });
  return { candidates, unresolvedStrong: candidates.filter(c => c.strong && !c.link) };
}

/** Projects a seat may want to know about: live or at-scale projects it is not linked to that either work on its own priorities
    or read like its own projects (the same similarity index as the overlap check, at the "worth a look" threshold).
    Each comes with the reasons, the seat's project it resembles, and who to contact (sponsors and PM). */
export async function relatedTo(q: Q, scopeIds: Set<number>, priorityIds: number[], limit = 12, keepSameEffort = false) {
  const I = await index(q);
  type Hit = { id: number; prios: Set<string>; best: { s: number; seed: Doc; why: string[]; same: boolean } | null };
  const hits = new Map<number, Hit>();
  const hit = (id: number) => hits.get(id) ?? hits.set(id, { id, prios: new Set(), best: null }).get(id)!;
  const ok = (d: Doc) => !scopeIds.has(d.id) && ['ACTIVE', 'HOLD', 'AT_SCALE'].includes(d.esf_status ?? '');

  // The same effort under another record (a later phase, a copy) is not news to a PM or an office: it is their own lineage.
  // To a sponsoring organization it is: the same work run for another supply chain is one it could join, so sponsors keep it, labelled.
  // A pair judged not related is dropped for everyone.
  const L = await linksOf(q, [...scopeIds]);
  const sameEffort = (x: number, y: number, sameName: boolean) => sameName || ['FOLLOW_ON', 'DUPLICATE'].includes(L.get(x, y)?.kind);
  I.docs.forEach((d, i) => {
    if (!scopeIds.has(d.id)) return;
    for (const n of I.nn.get(i) ?? []) {
      const o = I.docs[n.j];
      const same = sameEffort(d.id, o.id, n.sameName);
      if (n.s < POSSIBLE || !ok(o) || L.get(d.id, o.id)?.kind === 'NOT_RELATED' || (same && !keepSameEffort)) continue;
      const h = hit(o.id);
      if (!h.best || n.s > h.best.s) h.best = { s: n.s, seed: d, why: n.why, same };
    }
  });
  if (priorityIds.length) {
    const rows = (await q.query<any>(`SELECT pp.project_id, pri.label FROM project_priority pp JOIN priority pri ON pri.id = pp.priority_id WHERE pp.priority_id = ANY($1)`, [priorityIds])).rows;
    const byId = new Map(I.docs.map(d => [d.id, d]));
    for (const r of rows) { const d = byId.get(r.project_id); if (d && ok(d)) hit(d.id).prios.add(r.label); }
  }
  const rank = (h: Hit) => (h.prios.size ? 1 : 0) + (h.best ? h.best.s : 0);
  const top = [...hits.values()].sort((a, b) => rank(b) - rank(a)).slice(0, limit);
  if (!top.length) return { items: [], total: 0 };
  const ids = top.map(h => h.id);
  const who = new Map((await q.query<any>(`SELECT p.id, pe.name pm,
      (SELECT string_agg(o.name, ' · ' ORDER BY o.name) FROM project_org po JOIN org o ON o.id = po.org_id WHERE po.project_id = p.id AND po.role IN ('SPONSOR','CO_SPONSOR')) sponsors
    FROM project p LEFT JOIN person pe ON pe.id = p.pm_id WHERE p.id = ANY($1)`, [ids])).rows.map((r: any) => [r.id, r]));
  const byId = new Map(I.docs.map(d => [d.id, d]));
  const items = top.map(h => {
    const d = byId.get(h.id)!, w = who.get(h.id) ?? {};
    return { esh_id: d.esh_id, title: d.title, esf_phase: d.esf_phase, esf_status: d.esf_status, pm: w.pm ?? null, sponsors: w.sponsors ?? null,
      priorities: [...h.prios], like: h.best ? { esh_id: h.best.seed.esh_id, title: h.best.seed.title, score: Math.round(h.best.s * 100) / 100, why: h.best.why, same: h.best.same } : null };
  });
  return { items, total: hits.size };
}

/** Every pair at or above a score, once each (for seeding and reports). */
export async function pairsAbove(q: Q, min: number) {
  const I = await index(q);
  const seen = new Set<string>(), out: { a: Doc; b: Doc; s: number; sameName: boolean }[] = [];
  I.nn.forEach((list, i) => list.forEach(n => {
    if (n.s < min) return;
    const k = `${Math.min(I.docs[i].id, I.docs[n.j].id)}:${Math.max(I.docs[i].id, I.docs[n.j].id)}`;
    if (seen.has(k)) return; seen.add(k);
    out.push({ a: I.docs[i], b: I.docs[n.j], s: n.s, sameName: n.sameName });
  }));
  return out.sort((x, y) => y.s - x.s);
}

/** The follow-on chain through a project, earliest first. */
async function lineage(q: Q, projectId: number) {
  const fl = (await q.query<any>(`SELECT l.a_id, l.b_id FROM project_link l WHERE l.kind = 'FOLLOW_ON'`)).rows;
  const prev = new Map(fl.map((l: any) => [l.b_id, l.a_id])), next = new Map(fl.map((l: any) => [l.a_id, l.b_id]));
  const chain = [projectId];
  for (let x = projectId, k = 0; prev.has(x) && k < 8; k++) { x = prev.get(x)!; chain.unshift(x); }
  for (let x = projectId, k = 0; next.has(x) && k < 8; k++) { x = next.get(x)!; chain.push(x); }
  if (chain.length < 2) return [];
  const rows = (await q.query<any>(`SELECT id, esh_id, title, esf_phase, esf_status, first_fy FROM project WHERE id = ANY($1)`, [chain])).rows;
  return chain.map(id => rows.find((r: any) => r.id === id));
}

type Deps = { wrap: (fn: (req: FastifyRequest, u: any) => Promise<unknown>) => any; canEdit: (u: any, p: any) => boolean; projectByEsh: (q: Q, esh: string) => Promise<Record<string, any>>; HttpError: new (s: number, m: string) => Error };

export function registerOverlap(app: FastifyInstance, db: PGlite, h: Deps) {
  const canLink = (me: any, a: any, b: any) => me.role === 'ADMIN' || h.canEdit(me, a) || h.canEdit(me, b);

  app.get('/api/projects/:esh/overlaps', h.wrap(async (req, me) => {
    const p = await h.projectByEsh(db, (req.params as any).esh);
    const o = await overlapsFor(db, p.id);
    const L = await linksOf(db, [p.id]);
    const others = (await db.query<any>(`SELECT id, esh_id, title, esf_phase, esf_status, program_code FROM project WHERE id = ANY($1)`, [L.rows.map((l: any) => (l.a_id === p.id ? l.b_id : l.a_id))])).rows;
    const links = L.rows.map((l: any) => {
      const otherId = l.a_id === p.id ? l.b_id : l.a_id, other = others.find((x: any) => x.id === otherId);
      const role = l.kind === 'FOLLOW_ON' ? (l.a_id === p.id ? 'continued by' : 'continues') : LINK_KIND[l.kind].l.toLowerCase();
      const at = l.created_at instanceof Date ? l.created_at.toISOString().slice(0, 10) : String(l.created_at).slice(0, 10);
      return { id: l.id, kind: l.kind, role, note: l.note, created_by: l.created_by, created_at: at, synthetic: l.synthetic, other };
    });
    return { ...o, links, lineage: await lineage(db, p.id), kinds: LINK_KIND, strong: STRONG, canLink: me.role === 'ADMIN' || h.canEdit(me, p) };
  }));

  const Link = z.object({ other: z.string().regex(/^ESH-\d{4}$/), kind: z.enum(LINK_KINDS),
    direction: z.enum(['THIS_CONTINUES', 'THIS_IS_CONTINUED']).optional(), note: z.string().max(1000).nullable().optional() }).strict();
  type LinkBody = z.infer<typeof Link>;
  /** Record one decision on a pair. The PM of either project decides; the J68 admin can decide any pair. */
  async function linkPair(tx: Transaction, me: any, p: any, o: any, b: Omit<LinkBody, 'other'>) {
    if (p.id === o.id) throw new h.HttpError(400, 'A project cannot be linked to itself');
    if (!canLink(me, p, o)) throw new h.HttpError(403, `Only the PM of ${p.esh_id} or ${o.esh_id}, or the J68 admin, can decide this overlap`);
    if (b.kind === 'FOLLOW_ON' && !b.direction) throw new h.HttpError(400, 'Say which project continues which');
    if (['NOT_RELATED', 'DUPLICATE', 'PLANNED'].includes(b.kind) && !b.note?.trim()) throw new h.HttpError(400, `Say why: a ${LINK_KIND[b.kind].l.toLowerCase()} decision needs a reason on record`);
    const [a, bb] = b.kind === 'FOLLOW_ON' ? (b.direction === 'THIS_CONTINUES' ? [o.id, p.id] : [p.id, o.id]) : [Math.min(p.id, o.id), Math.max(p.id, o.id)];
    const prior = (await tx.query<any>(`SELECT * FROM project_link WHERE LEAST(a_id,b_id) = $1 AND GREATEST(a_id,b_id) = $2`, [Math.min(p.id, o.id), Math.max(p.id, o.id)])).rows[0];
    if (prior) await tx.query(`DELETE FROM project_link WHERE id = $1`, [prior.id]);
    await tx.query(`INSERT INTO project_link (a_id, b_id, kind, note, created_by) VALUES ($1,$2,$3,$4,$5)`, [a, bb, b.kind, b.note?.trim() || null, me.name]);
    for (const x of [p, o]) await audit(tx, me.name, 'project', x.esh_id, 'LINK', prior ? { kind: prior.kind } : null, { kind: b.kind, with: x === p ? o.esh_id : p.esh_id, note: b.note ?? null });
  }
  app.post('/api/projects/:esh/links', h.wrap(async (req, me) => {
    const b = Link.parse(req.body);
    return db.transaction(async tx => {
      await linkPair(tx, me, await h.projectByEsh(tx, (req.params as any).esh), await h.projectByEsh(tx, b.other), b);
      return { ok: true };
    });
  }));
  /** One decision applied to several pairs at once (e.g. confirming duplicate records). All or nothing. */
  const Batch = z.object({ pairs: z.array(z.tuple([z.string().regex(/^ESH-\d{4}$/), z.string().regex(/^ESH-\d{4}$/)])).min(1).max(100),
    kind: z.enum(['DUPLICATE', 'RELATED', 'PLANNED', 'NOT_RELATED']), note: z.string().max(1000) }).strict();
  app.post('/api/overlaps/batch', h.wrap(async (req, me) => {
    const b = Batch.parse(req.body);
    return db.transaction(async tx => {
      for (const [x, y] of b.pairs) await linkPair(tx, me, await h.projectByEsh(tx, x), await h.projectByEsh(tx, y), { kind: b.kind, note: b.note });
      return { ok: true, n: b.pairs.length };
    });
  }));
  app.delete('/api/links/:id', h.wrap(async (req, me) => {
    return db.transaction(async tx => {
      const l = (await tx.query<any>(`SELECT l.*, a.esh_id a_esh, b.esh_id b_esh FROM project_link l JOIN project a ON a.id = l.a_id JOIN project b ON b.id = l.b_id WHERE l.id = $1`, [Number((req.params as any).id)])).rows[0];
      if (!l) throw new h.HttpError(404, 'No such link');
      const a = await h.projectByEsh(tx, l.a_esh), b = await h.projectByEsh(tx, l.b_esh);
      if (!canLink(me, a, b)) throw new h.HttpError(403, 'Only the PM of either project, or the admin, can remove this link');
      await tx.query(`DELETE FROM project_link WHERE id = $1`, [l.id]);
      for (const x of [a, b]) await audit(tx, me.name, 'project', x.esh_id, 'UNLINK', { kind: l.kind }, null);
      return { ok: true };
    });
  }));

  /** Facts about every project that a reviewer needs to weigh an overlap: who runs it, who sponsors it, what it costs, how it ended. */
  async function facts(q: Q) {
    const rows = (await q.query<any>(`SELECT p.id, p.esh_id, p.title, p.program_code, p.esf_phase, p.esf_status, p.esf_source, p.first_fy, p.last_fy, pe.name pm,
        (SELECT json_object_agg(fy, amt) FROM (SELECT fy, sum(amount)::float amt FROM funding_line f WHERE f.project_id = p.id GROUP BY fy) x) fund,
        (SELECT string_agg(o.name, ' · ' ORDER BY o.name) FROM project_org po JOIN org o ON o.id = po.org_id WHERE po.project_id = p.id AND po.role = 'SPONSOR') sponsor,
        (SELECT g.exit_reason FROM gate_decision g WHERE g.project_id = p.id AND g.exit_reason IS NOT NULL ORDER BY g.decided_at DESC LIMIT 1) exit_reason
      FROM project p LEFT JOIN person pe ON pe.id = p.pm_id`)).rows;
    const by = new Map<number, any>();
    for (const r of rows) {
      const fund: Record<string, number> = r.fund ?? {};
      by.set(r.id, { ...r, fund, total: Object.values(fund).reduce((a, x) => a + x, 0), outcome: outcomeOf(r) });
    }
    return by;
  }
  const outcomeOf = (r: any) => r.esf_status === 'AT_SCALE' ? 'Fielded, at scale'
    : r.esf_status === 'SUNSET' ? `Stopped${r.exit_reason ? ': ' + ((EXIT_REASONS as any)[r.exit_reason] ?? r.exit_reason) : ''}`
    : r.esf_status === 'DESCOPED' ? `Descoped${r.exit_reason ? ': ' + ((EXIT_REASONS as any)[r.exit_reason] ?? r.exit_reason) : ''}`
    : r.esf_status === 'HOLD' ? 'On hold' : 'In work';
  const brief = (f: any) => ({ esh_id: f.esh_id, title: f.title, program_code: f.program_code, esf_phase: f.esf_phase, esf_status: f.esf_status, esf_source: f.esf_source,
    first_fy: f.first_fy, last_fy: f.last_fy, pm: f.pm, sponsor: f.sponsor, total: Math.round(f.total), outcome: f.outcome });
  const myPm = async (me: any) => me.person_id ? (await db.query<any>('SELECT name FROM person WHERE id = $1', [me.person_id])).rows[0]?.name ?? null : null;

  /* ── the portfolio view: every overlap that touches live work, sorted into lanes, with what is at stake and who decides ── */
  app.get('/api/overlaps', h.wrap(async (_req, me) => {
    const I = await index(db);
    const L = await linksOf(db);
    const F = await facts(db);
    const progName = new Map((await db.query<any>('SELECT code, name FROM program')).rows.map((r: any) => [r.code, r.name]));
    const mine = await myPm(me);
    const scoreOf = new Map<string, number>();
    const seen = new Set<string>(), pairs: any[] = [];
    I.nn.forEach((list, i) => list.forEach(n => {
      const a = I.docs[i], b = I.docs[n.j], k = `${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`;
      scoreOf.set(k, Math.max(scoreOf.get(k) ?? 0, n.s));
      if (n.s < POSSIBLE && !n.sameName) return;
      if (seen.has(k)) return; seen.add(k);
      const liveA = LIVE.includes(a.esf_status ?? ''), liveB = LIVE.includes(b.esf_status ?? '');
      if (!liveA && !liveB) return;
      const link = L.get(a.id, b.id);
      // x is the project whose PM is asked to decide: the live one, or the newer of two live ones
      const newerA = (a.first_fy ?? 0) > (b.first_fy ?? 0) || ((a.first_fy ?? 0) === (b.first_fy ?? 0) && a.id > b.id);
      const [xd, yd] = liveA && !liveB ? [a, b] : !liveA && liveB ? [b, a] : newerA ? [a, b] : [b, a];
      const x = F.get(xd.id), y = F.get(yd.id);
      const both = liveA && liveB;
      const sameRecord = n.sameName || (n.s >= 0.8 && !!x.program_code && x.program_code === y.program_code);
      const lane = link ? 'REVIEWED' : sameRecord ? 'SAME' : both ? 'CONCURRENT' : 'PRIOR';
      const sharedFys = Object.keys(x.fund).filter(fy => x.fund[fy] > 0 && (y.fund[fy] ?? 0) > 0).map(Number).sort();
      const atRisk = lane === 'CONCURRENT' ? sharedFys.reduce((s, fy) => s + Math.min(x.fund[fy], y.fund[fy]), 0) : 0;
      const strong = n.s >= STRONG;
      pairs.push({
        key: k, score: Math.round(n.s * 100) / 100, strong, sim: n.sameName || n.s >= 0.6 ? 'VERY' : strong ? 'SIMILAR' : 'RELATED',
        sameName: n.sameName, why: n.why, lane, live: both ? 'LIVE' : 'PRIOR',
        link: link ? { id: link.id, kind: link.kind, note: link.note, by: link.created_by } : null,
        a: brief(x), b: brief(y), owner: x.pm, since: x.first_fy,
        cross: !!x.program_code && !!y.program_code && x.program_code !== y.program_code,
        sharedFys, atRisk: Math.round(atRisk), doubleCount: lane === 'SAME' ? Math.round(Math.min(x.total, y.total)) : 0,
        blocks: link || !strong ? [] : [x, y].filter(p => p.esf_status === 'ACTIVE' && p.esf_phase === 0).map(p => p.esh_id),
        canDecide: me.role === 'ADMIN' || (!!mine && (x.pm === mine || y.pm === mine)),
      });
    }));
    pairs.sort((p, q) => q.score - p.score);
    const open = pairs.filter(p => !p.link);

    // ── by PM: the open decisions each PM owns
    const byPmM = new Map<string, any>();
    for (const p of open) {
      const pm = p.owner ?? '(no PM recorded)';
      const r = byPmM.get(pm) ?? byPmM.set(pm, { pm, open: 0, strong: 0, blocks: 0, atRisk: 0, concurrent: 0, same: 0, prior: 0, oldest: 9999 }).get(pm);
      r.open++; if (p.strong) r.strong++; if (p.blocks.length) r.blocks++; r.atRisk += p.atRisk; r.oldest = Math.min(r.oldest, p.since ?? 9999);
      if (p.lane === 'CONCURRENT') r.concurrent++; else if (p.lane === 'SAME') r.same++; else r.prior++;
    }
    const byPm = [...byPmM.values()].sort((a, b) => b.blocks - a.blocks || b.strong - a.strong || b.open - a.open);

    // ── by program: open overlaps inside and across programs, and what has been decided
    const progM = new Map<string, any>();
    const prog = (c: string | null) => { const k = c ?? '—'; return progM.get(k) ?? progM.set(k, { code: k, name: progName.get(k) ?? null, within: 0, across: 0, concurrent: 0, atRisk: 0, PLANNED: 0, RELATED: 0, DUPLICATE: 0, FOLLOW_ON: 0, NOT_RELATED: 0 }).get(k); };
    const grid = new Map<string, number>();
    for (const p of open) {
      const ca = p.a.program_code ?? '—', cb = p.b.program_code ?? '—';
      if (ca === cb) prog(ca).within++; else { prog(ca).across++; prog(cb).across++; }
      if (p.lane === 'CONCURRENT') { prog(ca).concurrent++; prog(ca).atRisk += p.atRisk; }
      const gk = [ca, cb].sort().join('|'); grid.set(gk, (grid.get(gk) ?? 0) + 1);
    }
    for (const l of L.rows) {
      const fa = F.get(l.a_id), fb = F.get(l.b_id);
      for (const c of new Set([fa?.program_code ?? '—', fb?.program_code ?? '—'])) prog(c)[l.kind]++;
    }
    const byProgram = [...progM.values()].filter(r => r.code !== '—').sort((a, b) => (b.within + b.across) - (a.within + a.across) || b.PLANNED - a.PLANNED);
    const gridProgs = byProgram.slice(0, 12).map(r => r.code);
    const gridCells = gridProgs.map(a => gridProgs.map(b => grid.get([a, b].sort().join('|')) ?? 0));

    // ── topics: groups of projects connected by strong similarity (dismissed pairs cut the link)
    const parent = new Map<number, number>();
    const find = (x: number): number => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
    const edges: [number, number, string[]][] = [];
    I.nn.forEach((list, i) => list.forEach(n => {
      if (!(n.s >= STRONG || n.sameName) || i > n.j) return;
      const a = I.docs[i].id, b = I.docs[n.j].id;
      if (L.get(a, b)?.kind === 'NOT_RELATED') return;
      edges.push([a, b, n.why]); parent.set(find(a), find(b));
    }));
    const idByEsh = new Map(I.docs.map(d => [d.esh_id, d.id]));
    const comp = new Map<number, Set<number>>(), compWhy = new Map<number, Map<string, number>>();
    for (const [a, b, why] of edges) {
      const r = find(a);
      const s = comp.get(r) ?? comp.set(r, new Set()).get(r)!; s.add(a); s.add(b);
      const w = compWhy.get(r) ?? compWhy.set(r, new Map()).get(r)!;
      // label topics by named concepts first, then shared phrases
      why.forEach((t, i) => w.set(t, (w.get(t) ?? 0) + (5 - i) + (CONCEPT_NAMES.has(t) ? 6 : t.includes(' ') ? 3 : 0)));
    }
    const topics = [...comp.entries()].filter(([, s]) => s.size >= 3).map(([r, s]) => {
      const ps = [...s].map(id => F.get(id)).filter(Boolean);
      const ids = new Set(s);
      const links = L.rows.filter((l: any) => ids.has(l.a_id) && ids.has(l.b_id));
      const progs = new Map<string, number>(); for (const p of ps) if (p.program_code) progs.set(p.program_code, (progs.get(p.program_code) ?? 0) + 1);
      const terms = [...(compWhy.get(r) ?? new Map()).entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
      return {
        key: String(r), label: terms.slice(0, 3), n: ps.length,
        live: ps.filter(p => LIVE.includes(p.esf_status)).length, fielded: ps.filter(p => p.esf_status === 'AT_SCALE').length,
        stopped: ps.filter(p => p.esf_status === 'SUNSET' || p.esf_status === 'DESCOPED').length,
        total: Math.round(ps.reduce((a, p) => a + p.total, 0)), programs: [...progs.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c),
        planned: links.filter((l: any) => l.kind === 'PLANNED').length, followOns: links.filter((l: any) => l.kind === 'FOLLOW_ON').length,
        open: open.filter(p => ids.has(idByEsh.get(p.a.esh_id) ?? -1) && ids.has(idByEsh.get(p.b.esh_id) ?? -1)).length,
        projects: ps.sort((a, b) => (b.first_fy ?? 0) - (a.first_fy ?? 0)).map(brief),
      };
    }).sort((a, b) => b.live - a.live || b.total - a.total).slice(0, 40);

    // ── how often a "likely" flag turned out to be real, from the decisions recorded so far
    const judged = L.rows.map((l: any) => ({ kind: l.kind, s: scoreOf.get(`${Math.min(l.a_id, l.b_id)}:${Math.max(l.a_id, l.b_id)}`) ?? 0 })).filter((x: any) => x.s >= STRONG);
    const sum = (k: 'atRisk' | 'doubleCount', lane: string) => open.filter(p => p.lane === lane).reduce((a, p) => a + p[k], 0);
    return {
      me: { role: me.role, pm: mine },
      pairs, kinds: LINK_KIND, thresholds: { strong: STRONG, possible: POSSIBLE },
      byPm, byProgram, grid: { programs: gridProgs, cells: gridCells }, topics,
      totals: {
        concurrent: open.filter(p => p.lane === 'CONCURRENT').length, concurrentStrong: open.filter(p => p.lane === 'CONCURRENT' && p.strong).length,
        atRisk: sum('atRisk', 'CONCURRENT'), same: open.filter(p => p.lane === 'SAME').length, doubleCount: sum('doubleCount', 'SAME'),
        prior: open.filter(p => p.lane === 'PRIOR').length, priorInvest: Math.round(open.filter(p => p.lane === 'PRIOR').reduce((a, p) => a + p.b.total, 0)),
        blocked: new Set(open.flatMap(p => p.blocks)).size, cross: open.filter(p => p.cross).length,
        resolved: Object.fromEntries(Object.keys(LINK_KIND).map(k => [k, L.rows.filter((l: any) => l.kind === k).length])),
        hitRate: { judged: judged.length, real: judged.filter((x: any) => x.kind !== 'NOT_RELATED').length },
      },
    };
  }));

  /* ── two projects side by side, for the reviewer ── */
  app.get('/api/overlaps/compare', h.wrap(async (req, me) => {
    const qs = req.query as any;
    const pa = await h.projectByEsh(db, String(qs.a)), pb = await h.projectByEsh(db, String(qs.b));
    const I = await index(db);
    const ia = I.docs.findIndex(d => d.id === pa.id), ib = I.docs.findIndex(d => d.id === pb.id);
    let s = 0; for (const [t, x] of I.vecs[ia]) s += x * (I.vecs[ib].get(t) ?? 0);
    const nn = I.nn.get(ia)?.find(n => n.j === ib);
    const F = await facts(db), L = await linksOf(db, [pa.id]);
    const side = async (p: any) => {
      const f = F.get(p.id);
      const orgs = (await db.query<any>(`SELECT o.name, po.role FROM project_org po JOIN org o ON o.id = po.org_id WHERE po.project_id = $1 ORDER BY po.role, o.name`, [p.id])).rows;
      return { ...brief(f), description: p.description ?? '', pop_start: p.pop_start, pop_end: p.pop_end, fund: f.fund,
        vendors: orgs.filter((o: any) => o.role === 'VENDOR').map((o: any) => o.name), partners: orgs.filter((o: any) => o.role === 'TRANSITION_PARTNER').map((o: any) => o.name) };
    };
    const link = L.get(pa.id, pb.id);
    const mine = await myPm(me);
    const [A, B] = [await side(pa), await side(pb)];
    return {
      a: A, b: B, score: Math.round((nn?.s ?? s) * 100) / 100, sameName: nn?.sameName ?? false,
      why: nn?.why ?? explain(I.toks[ia], I.toks[ib], I.vecs[ia], I.vecs[ib], I.display),
      link: link ? { id: link.id, kind: link.kind, note: link.note, by: link.created_by, at: String(link.created_at).slice(0, 10), aIs: link.a_id === pa.id ? 'a' : 'b' } : null,
      kinds: LINK_KIND, canDecide: me.role === 'ADMIN' || (!!mine && (A.pm === mine || B.pm === mine)),
    };
  }));

  /* ── intake check: describe the work you want to start, see what the portfolio has already done ── */
  app.post('/api/overlaps/check', h.wrap(async req => {
    const b = z.object({ title: z.string().trim().min(3).max(300), description: z.string().max(4000).optional().default('') }).strict().parse(req.body);
    const I = await index(db);
    const display = new Map(I.display);
    const tf = vectorize(b, display);
    const N = I.docs.length, df = new Map<string, number>();
    for (const v of I.vecs) for (const t of v.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    const v: Vec = new Map();
    for (const [t, c] of tf) { const d = df.get(t); if (!d) continue; v.set(t, (1 + Math.log(c)) * Math.log(1 + N / d)); }
    const len = Math.sqrt([...v.values()].reduce((a, x) => a + x * x, 0)) || 1;
    for (const [t, x] of v) v.set(t, x / len);
    const stemQ = titleStem(b.title);
    const tq = words(b.title + ' ' + b.description);
    const hits = I.docs.map((d, j) => {
      let s = 0; for (const [t, x] of v) s += x * (I.vecs[j].get(t) ?? 0);
      const same = stemQ.split(' ').length >= 2 && d.stem === stemQ;
      return { d, s: same ? Math.max(s, 0.75) : s, same, j };
    }).filter(x => x.s >= 0.22).sort((a, b) => b.s - a.s).slice(0, 12);
    const F = await facts(db);
    return { results: hits.map(x => ({ ...brief(F.get(x.d.id)), score: Math.round(x.s * 100) / 100, strong: x.s >= STRONG,
      sim: x.same || x.s >= 0.6 ? 'VERY' : x.s >= STRONG ? 'SIMILAR' : 'RELATED', sameName: x.same, why: explain(tq, I.toks[x.j], v, I.vecs[x.j], display) })),
      thresholds: { strong: STRONG, possible: POSSIBLE } };
  }));
}
