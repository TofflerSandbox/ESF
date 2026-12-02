import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PGlite } from '@electric-sql/pglite';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync, inflateSync } from 'node:zlib';
import { z } from 'zod';
import { DOC_TYPES } from './esfContent.js';

/**
 * "Ask about this project": questions answered from one project's documents and record, on this machine.
 * No project text leaves it. Each document becomes passages: what the record says about it (type, who filed it,
 * when, which gate criterion it is evidence for) and, when a file is attached, the text of the file
 * (plain text, Word .docx, and best-effort PDF). The record adds the description, people, transition, gate decisions
 * and open criteria. Passages are scored against the question (term rarity × field, plus intent cues) and the answer
 * quotes the best ones, each with its source. A language model (DLA's GCP Gemini) can later write the answer
 * from the same passages; the retrieval and the citations stay as they are.
 */
type Wrap = (fn: (req: FastifyRequest, u: any) => Promise<unknown>) => any;
type Passage = { key: string; kind: 'doc' | 'file' | 'record' | 'criterion' | 'gate'; label: string; tab: string; text: string; synthetic?: boolean; docId?: number; boost?: string[] };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = resolve(ROOT, 'data/files');
const fd = (s: any) => (s ? new Date(String(s instanceof Date ? s.toISOString() : s).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');

const STOP = new Set(('a an the and or of in on for to from by with at as is are was were be been being it its this that these those what which who whom whose when where why how '
  + 'do does did done have has had can could should would will shall may might must about into over under than then there their them they we our us you your i me my '
  + 'project projects tell show give list please any some all much many more most also just only not no yes say said says').split(' '));
const SYN: Record<string, string[]> = {
  tra: ['technology', 'apl'], loi: ['letter', 'intent'], prr: ['production', 'readiness', 'review'],
  roi: ['value', 'return', 'benefit'], pm: ['program', 'manager'], cm: ['change', 'management'], pop: ['period', 'performance', 'contract'],
  sponsor: ['sponsor', 'cosponsor'], doc: ['document'], docs: ['document'], paper: ['document'], paperwork: ['document'],
  risk: ['risk'], workforce: ['people', 'training', 'staff', 'workforce'], people: ['workforce', 'staff'], train: ['training'],
  problem: ['problem', 'statement'], goal: ['objective', 'okr', 'description'], purpose: ['description', 'problem'],
};
const stem = (w: string) => w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '').replace(/[’']/g, '');
const words = (s: string) => (s.toLowerCase().match(/[a-z0-9][a-z0-9&’'-]*/g) ?? []).map(w => w.replace(/[-’']+$/, ''));
const terms = (s: string) => words(s).filter(w => !STOP.has(w) && w.length > 1).map(stem);

/* ── text from attached files ── */
const textCache = new Map<number, string>();
function unzipEntry(buf: Buffer, want: RegExp): string[] {
  const out: string[] = [];
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return out;
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < n && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; k++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    if (want.test(name)) {
      const ds = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
      const raw = buf.subarray(ds, ds + size);
      try { out.push((method === 8 ? inflateRawSync(raw) : raw).toString('utf8')); } catch { /* unreadable entry */ }
    }
    p += 46 + nl + el + cl;
  }
  return out;
}
const xmlText = (x: string) => x.replace(/<\/(w:p|a:p)>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
function pdfText(buf: Buffer): string {
  const s = buf.toString('latin1'), out: string[] = [];
  const unesc = (t: string) => t.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, c) => (/^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ({ n: '\n', r: '', t: ' ', b: '', f: '' } as any)[c] ?? c));
  const ops = (c: string) => {
    for (const m of c.matchAll(/\[((?:[^\]\\]|\\.)*)\]\s*TJ|\(((?:[^()\\]|\\.)*)\)\s*(?:Tj|'|")|(T\*|ET)/g)) {
      if (m[3]) { out.push('\n'); continue; }
      if (m[2] != null) out.push(unesc(m[2]));
      else out.push([...m[1].matchAll(/\(((?:[^()\\]|\\.)*)\)/g)].map(x => unesc(x[1])).join(''));
    }
  };
  for (const m of s.matchAll(/stream\r?\n/g)) {
    const a = m.index! + m[0].length, b = s.indexOf('endstream', a);
    if (b < 0) continue;
    const raw = buf.subarray(a, b);
    let c: string;
    try { c = inflateSync(raw).toString('latin1'); } catch { c = raw.toString('latin1'); }
    if (/T[Jj]/.test(c)) ops(c);
  }
  return out.join(' ').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
}
export function fileText(d: { id: number; storage_key: string | null; file_name: string | null; mime: string | null }): string {
  if (textCache.has(d.id)) return textCache.get(d.id)!;
  let t = '';
  const f = d.storage_key && resolve(FILES, d.storage_key);
  if (f && existsSync(f)) {
    const buf = readFileSync(f), nm = (d.file_name ?? '').toLowerCase();
    try {
      if (/\.(txt|md|csv|json|html?)$/.test(nm) || /^text\//.test(d.mime ?? '')) t = buf.toString('utf8').replace(/<[^>]+>/g, ' ');
      else if (/\.docx$/.test(nm)) t = unzipEntry(buf, /^word[\\/]document\.xml$/).map(xmlText).join('\n');
      else if (/\.pptx$/.test(nm)) t = unzipEntry(buf, /^ppt[\\/]slides[\\/]slide\d+\.xml$/).map(xmlText).join('\n');
      else if (/\.pdf$/.test(nm) || d.mime === 'application/pdf') t = pdfText(buf);
    } catch { t = ''; }
  }
  t = t.replace(/\u0000/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 400_000);
  textCache.set(d.id, t);
  return t;
}
/** ~700-character chunks on paragraph, then sentence, boundaries. */
function chunks(t: string): string[] {
  const paras = t.split(/\n\s*\n|\n(?=[A-Z0-9•\-])/).map(x => x.replace(/\s+/g, ' ').trim()).filter(x => x.length > 2);
  const out: string[] = [];
  let cur = '';
  for (const p of paras) {
    if ((cur + ' ' + p).length > 700 && cur) { out.push(cur); cur = ''; }
    if (p.length > 900) { for (const s of p.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) ?? [p]) { if ((cur + ' ' + s).length > 700 && cur) { out.push(cur); cur = ''; } cur = (cur + ' ' + s).trim(); } }
    else cur = (cur + ' ' + p).trim();
  }
  if (cur) out.push(cur);
  return out;
}
/** The sentences of a long passage that carry the question's terms. */
function bestSentences(text: string, q: Set<string>, max = 2): string {
  const ss = text.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) ?? [text];
  if (ss.length <= max) return text.trim();
  const sc = ss.map((s, i) => ({ s: s.trim(), i, n: terms(s).filter(w => q.has(w)).length }));
  const keep = sc.filter(x => x.n > 0).sort((a, b) => b.n - a.n).slice(0, max).sort((a, b) => a.i - b.i);
  return (keep.length ? keep : sc.slice(0, max)).map(x => x.s).join(' … ');
}

export function registerDocAsk(app: FastifyInstance, db: PGlite, deps: { wrap: Wrap }) {
  app.post('/api/projects/:esh/ask', deps.wrap(async (req, me) => {
    const esh = (req.params as any).esh;
    const { q } = z.object({ q: z.string().trim().min(2).max(500) }).parse(req.body);
    const res = await app.inject({ method: 'GET', url: `/api/projects/${encodeURIComponent(esh)}`, headers: { 'x-esh-user': String(me.id) } });
    if (res.statusCode !== 200) throw Object.assign(new Error('Project not found'), { statusCode: res.statusCode });
    const r = res.json();
    const p = r.project;
    const files = (await db.query<any>('SELECT id, storage_key, file_name, mime FROM document WHERE project_id=$1', [p.id])).rows;
    const fileOf = new Map(files.map((f: any) => [f.id, f]));
    const crit = new Map<number, any>(r.criteria.map((c: any) => [c.id, c]));
    const orgs = (role: string) => r.orgs.filter((o: any) => o.role === role).map((o: any) => o.name).join(', ');

    /* passages */
    const P: Passage[] = [];
    let withFile = 0;
    for (const d of r.documents) {
      const t = DOC_TYPES[d.doc_type]?.l ?? d.doc_type, c = d.criterion_id ? crit.get(d.criterion_id) : null;
      P.push({ key: `doc-${d.id}`, kind: 'doc', label: d.title, tab: 'documents', docId: d.id, synthetic: d.synthetic, boost: ['document'],
        text: `${t}: “${d.title}”, filed ${fd(d.uploaded_at)} by ${d.uploaded_by}.${c ? ` It is the evidence for Gate ${c.gate}, criterion ${c.ord}: ${c.text} (${c.status === 'MET' ? 'closed' : c.status === 'WAIVED' ? 'waived' : 'still open'}).` : ''}${d.has_file ? '' : ' No file is attached in the Hub; this is the record of it.'}` });
      const f = fileOf.get(d.id);
      const body = f ? fileText(f as any) : '';
      if (body) { withFile++; chunks(body).forEach((x, i) => P.push({ key: `file-${d.id}-${i}`, kind: 'file', label: d.title, tab: 'documents', docId: d.id, synthetic: d.synthetic, text: x })); }
    }
    if (p.description) P.push({ key: 'desc', kind: 'record', label: 'Project description', tab: 'overview', boost: ['summary', 'overview', 'about', 'purpose', 'goal', 'description', 'do'], text: p.description });
    P.push({ key: 'who', kind: 'record', label: 'People and organizations', tab: 'people', boost: ['who', 'sponsor', 'manager', 'pm', 'partner', 'stakeholder', 'contact', 'owner', 'lead'],
      text: [`Program manager: ${r.pm?.name ?? 'not recorded'}.`, orgs('SPONSOR') && `Sponsor: ${orgs('SPONSOR')}.`, orgs('STAKEHOLDER') && `Stakeholders: ${orgs('STAKEHOLDER')}.`,
        orgs('TRANSITION_PARTNER') && `Transition partner: ${orgs('TRANSITION_PARTNER')}.`,
        r.contacts?.length ? 'Named points of contact are on the People tab.' : ''].filter(Boolean).join(' ') });
    P.push({ key: 'basics', kind: 'record', label: 'Program, contract and transition', tab: 'overview', boost: ['program', 'contract', 'charter', 'transition', 'when', 'end', 'start', 'period'],
      text: [`Program: ${p.program_code ?? 'not reported'} (${p.element_code ?? ''}).`, p.charter && `Charter: ${p.charter}.`, (p.pop_start || p.pop_end) && `Period of performance ${fd(p.pop_start) || '?'} to ${fd(p.pop_end) || '?'}.`,
        r.contracts?.length && `Contracts: ${r.contracts.map((c: any) => c.number).join(', ')}.`, (p.transition_type || p.transition_phase) && `Transition: ${[p.transition_type, p.transition_phase].filter(Boolean).join(', ')}.`,
        r.priorities?.length && `Aligned to ${[...new Set(r.priorities.map((x: any) => `${x.owner} ${x.label}`))].join('; ')}.`].filter(Boolean).join(' ') });
    for (const g of r.gates) P.push({ key: `gate-${g.id}`, kind: 'gate', label: `Gate ${g.gate} decision`, tab: 'history', boost: ['decision', 'decided', 'gate', 'history', 'when', 'passed'],
      text: `Gate ${g.gate} decision on ${fd(g.decided_at)}: ${g.outcome.toLowerCase()} by ${g.authority}.${g.rationale ? ` ${g.rationale}` : ''}` });
    const gate = Math.min(p.esf_phase ?? 0, 4);
    const open = r.criteria.filter((c: any) => c.gate === gate && c.status === 'PENDING');
    const closed = r.criteria.filter((c: any) => c.gate === gate && c.status !== 'PENDING');
    if (p.esf_status === 'ACTIVE' || p.esf_status === 'HOLD') {
      P.push({ key: 'open', kind: 'criterion', label: `Gate ${gate} scorecard`, tab: 'gate', boost: ['next', 'need', 'needed', 'missing', 'open', 'left', 'remaining', 'block', 'gate', 'status', 'still'],
        text: open.length ? `${open.length} of ${open.length + closed.length} Gate ${gate} criteria are still open: ${open.map((c: any) => `${c.ord}. ${c.text}${c.non_waivable ? ' (cannot be waived)' : ''}`).join('; ')}.` : `Every Gate ${gate} criterion is closed.` });
      for (const c of closed) if (c.evidence) P.push({ key: `crit-${c.id}`, kind: 'criterion', label: `Gate ${gate} · criterion ${c.ord}`, tab: 'gate', synthetic: c.synthetic, text: `${c.text}: ${c.status === 'WAIVED' ? 'waived' : 'closed'}. ${c.evidence}` });
    }
    const scr = r.workforce?.screen;
    if (scr) P.push({ key: 'screen', kind: 'record', label: 'Change-impact screen', tab: 'people', synthetic: scr.synthetic, boost: ['people', 'workforce', 'training', 'change', 'staff', 'affect'],
      text: `${scr.works_differently === 'NO' ? 'The PM screened no change to how people work.' : `It changes how people work: ${scr.who ?? 'not yet named'}.`}${scr.training === 'YES' ? ' Training is needed.' : ''}${scr.j1_read ? ` J1's early look: ${({ NONE: 'no J1 action needed', MONITOR: 'monitor', ENGAGE: 'engage early' } as any)[scr.j1_read] ?? scr.j1_read}.` : ''}` });
    for (const v of r.values ?? []) if (v.metric || v.narrative) P.push({ key: `val-${v.id}`, kind: 'record', label: 'Value case', tab: 'value', synthetic: v.synthetic, boost: ['value', 'benefit', 'roi', 'measure', 'metric'],
      text: [v.metric && `Measure: ${v.metric}.`, v.narrative].filter(Boolean).join(' ') });

    /* scoring: rare terms count more; documents are the primary source */
    const qt = terms(q), qs = new Set(qt.flatMap(w => [w, ...(SYN[w] ?? []).map(stem)]));
    const qw = new Set(words(q));
    const toks = P.map(x => new Set(terms(x.label + ' ' + x.text)));
    const df = (w: string) => toks.filter(s => s.has(w)).length;
    const idf = new Map([...qs].map(w => [w, Math.log(1 + P.length / (1 + df(w)))]));
    const overview = /\b(about|overview|summar\w*|purpose|describe|explain|what (is|does) (it|this))\b/i.test(q);
    const listDocs = /\b(documents?|docs?|files?|evidence|paperwork|what('| i)s (been )?filed|attachments?)\b/i.test(q) && !/\b(say|says|find|found|conclud|result|recommend)/i.test(q);
    const scored = P.map((x, i) => {
      let s = 0;
      for (const w of qs) if (toks[i].has(w)) s += idf.get(w)! * (terms(x.label).includes(w) ? 1.6 : 1);
      if (x.boost?.some(b => qs.has(stem(b)) || qw.has(b))) s += 1.2;
      if (x.kind === 'file') s *= 1.25;
      if (listDocs && x.kind === 'doc') s += 2;
      if (overview && (x.key === 'desc' || x.key === 'basics')) s += x.key === 'desc' ? 4 : 2.5;
      return { x, s };
    }).filter(o => o.s > 0.6).sort((a, b) => b.s - a.s);

    const seen = new Set<string>();
    const picks = scored.filter(o => { const k = o.x.kind === 'file' ? `f${o.x.docId}` : o.x.key; if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, listDocs ? Math.max(6, r.documents.length) : 4)
      .filter((o, i, a) => i === 0 || o.s >= a[0].s * (listDocs ? 0.2 : 0.45));
    const parts = picks.map(o => ({ text: o.x.kind === 'file' ? bestSentences(o.x.text, qs) : o.x.text, source: { label: o.x.label, kind: o.x.kind, tab: o.x.tab, docId: o.x.docId, synthetic: !!o.x.synthetic } }));
    const nDocs = r.documents.length;
    const scope = nDocs === 0 ? 'No documents are filed on this project yet, so this answer draws on the record only.'
      : withFile === 0 ? `None of the ${nDocs} filed document${nDocs === 1 ? ' has a file' : 's have files'} attached in the Hub, so answers draw on what the record says about each document. Attach the files to search their text.`
      : `Searched the text of ${withFile} of ${nDocs} document${nDocs === 1 ? '' : 's'} and the project record.`;
    return {
      q, parts, scope,
      lead: parts.length ? (listDocs && nDocs ? `${nDocs} document${nDocs === 1 ? ' is' : 's are'} filed on ${p.esh_id}.` : null) : `Nothing in ${p.esh_id}’s documents or record answers that. Try naming a document, a gate, a person or an office.`,
      synthetic: parts.some(x => x.source.synthetic),
    };
  }));
}
