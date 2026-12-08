/* "Ask about exits": plain-English questions over the projects stopped before scale (sunset or descoped), answered on this machine.
   A question is read for
     filters   exit reason, technical result, gate, program, sponsor, year, and a topic ("batteries", "drones") via the portfolio search
     intent    "worth a second look" (worked, but stopped for reasons that can change), lessons (the gate authority's rationale)
     shape     group by reason / gate / program / sponsor / year, or rank (costliest, longest, most recent)
   then the matching exits are counted and the answer is written from the numbers. Nothing is sent to an outside service. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PGlite } from '@electric-sql/pglite';
import { z } from 'zod';
import { exitsData } from './analysis.js';
import { runAssist } from './assist.js';
import { EXIT_REASONS, TECH_RESULTS } from './domain.js';

const $ = (v: number) => {
  const a = Math.abs(v);
  return a >= 1e9 ? `$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${Math.round(a / 1e3)}K` : `$${Math.round(a)}`;
};
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** Reasons a stop can be undone by circumstances: an owner appears, a sponsor returns, the value case changes. */
const REVISITABLE = ['NO_OWNER', 'SPONSOR', 'VALUE'];

/** Words about exits themselves, not a topic; removed before the topic search. */
const EXIT_WORDS = ('exit exits exited exiting stop stopped stopping stops sunset sunsetted sunsets descoped descope descoping ended end ending killed cancelled canceled '
  + 'terminated closed shut down failed fail failure failures project projects program programs portfolio what whats which how much many is are was were did do does '
  + 'have has been our the a an of in on for to from by with and or show me tell give list top most least biggest largest smallest costliest expensive cheapest longest shortest '
  + 'recent latest newest oldest why reason reasons because lesson lessons learned learn learning what we any all ones there it its this that these those they them '
  + 'worth second look revisit reopen reopened reconsider again could should would might can still revive restart pick up off shelf back '
  + 'spent spend cost money dollars time months long before after gate gates stage phase year years since during last ago between technically technical worked work working '
  + 'partly partially did not didnt no owner home orphan orphaned follow on continued continue report reports knowledge dtic value proven sponsor withdrew priorities changed '
  + 'superseded overtaken commercial product by per each across group grouped breakdown compare count number total so far about related regarding involving us we where who when '
  + 'but get got gets ever any some kind sort like had having just only also than then there their were been being into onto out up down over under more less very really').split(/\s+/);

function parse(q: string) {
  const s = ' ' + q.toLowerCase().replace(/[’']/g, '').replace(/[?.,!;:]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const has = (re: RegExp) => re.test(s);

  let reason: string | null = null;
  if (has(/\b(no owner|without (an )?owner|no home|without a home|orphan(ed|s)?|nobody (took|to take))\b/)) reason = 'NO_OWNER';
  else if (has(/\b(follow[- ]?ons?|continued|carried on|next phase)\b/)) reason = 'FOLLOW_ON';
  else if (has(/\b(report|reports|knowledge|dtic|publication|study results)\b/)) reason = 'KNOWLEDGE';
  else if (has(/\b(value (was )?not proven|unproven value|no (business )?case|roi (was )?not|value case)\b/)) reason = 'VALUE';
  else if (has(/\b(sponsor (withdrew|left|pulled)|priorit(y|ies) changed|lost (its|their) sponsor|sponsor withdrawal)\b/)) reason = 'SPONSOR';
  else if (has(/\b(superseded|overtaken|replaced by|commercial (product|solution)|off[- ]the[- ]shelf)\b/)) reason = 'SUPERSEDED';
  else if (has(/\b(technical (results? )?(fell short|failure|reasons?)|fell short technically)\b/)) reason = 'TECHNICAL';

  let tech: string[] | null = null;
  if (has(/\b(did ?n[o']?t work|didnt work|not work|failed technically|technical(ly)? fail\w*|did not succeed)\b/)) tech = ['NOT_MET'];
  else if (has(/\b(partly|partially|part(ial)?ly worked|mixed results?)\b/)) tech = ['PARTIAL'];
  else if (has(/\b(worked|successful|succeeded|proven|technically sound|met (the )?(technical )?(goals?|requirements?))\b/) && !reason) tech = ['MET', 'PARTIAL'];

  const second = has(/\b(worth (a )?(second|another) look|second look|revisit\w*|reopen\w*|reconsider\w*|revive\w*|restart\w*|pick (back )?up|off the shelf|bring back|dust off|could come back|resurrect\w*)\b/);
  const lessons = has(/\b(lessons?|learn(ed|t|ing)?|why did|rationale|what happened|takeaways?)\b/);

  const gM = s.match(/\bgate (\d)\b/);
  const gate = gM ? Number(gM[1]) : null;

  const yM = s.match(/\b(in|during) (fy ?)?(20\d\d)\b/), sinceM = s.match(/\b(since|after) (fy ?)?(20\d\d)\b/), beforeM = s.match(/\bbefore (fy ?)?(20\d\d)\b/);
  const year = yM ? { from: Number(yM[3]), to: Number(yM[3]) } : sinceM ? { from: Number(sinceM[3]), to: 9999 } : beforeM ? { from: 0, to: Number(beforeM[2]) - 1 }
    : has(/\blast year\b/) ? { from: new Date().getFullYear() - 1, to: new Date().getFullYear() - 1 } : null;

  // an explicit "by X" wins over the general "why do projects stop"
  const group = has(/\b(by|per|each|across) gates?\b/) || has(/\bwhich gate\b/) ? 'gate'
    : has(/\b(by|per|each|across) (reason|why)s?\b/) ? 'reason'
    : has(/\b(by|per|each|across) programs?\b/) || has(/\bwhich programs?\b/) ? 'program'
    : has(/\b(by|per|each|across) (sponsor|msc|organi[sz]ation|customer)s?\b/) || has(/\bwhich (sponsor|msc|organi[sz]ation)s?\b/) ? 'sponsor'
    : has(/\b(by|per|each) (year|fy)\b/) || has(/\bover time\b/) ? 'year'
    : has(/\bwhy (do|did|have) (projects|they) (stop|end|exit)/) ? 'reason' : null;

  const nM = s.match(/\b(top|first|last) (\d{1,2})\b/);
  const n = nM ? Number(nM[2]) : 5;
  const metric = has(/\b(costliest|most expensive|cost the most|spent the most|biggest spend|most money|least expensive|cheapest)\b/) ? 'cost'
    : has(/\b(longest|took the longest|ran the longest|shortest|quickest)\b/) ? 'months'
    : has(/\b(recent|latest|newest|lately|oldest|earliest)\b/) ? 'date' : null;
  const asc = has(/\b(cheapest|least expensive|shortest|quickest|oldest|earliest)\b/);
  return { s, reason, tech, second, lessons, gate, year, group, n, metric, asc };
}

export async function askExits(db: PGlite, q: string) {
  const d = await exitsData(db);
  const rows: any[] = d.rows;
  const P = parse(q);
  const chips: string[] = [];

  /* program and sponsor named in the question */
  const progs = (await db.query<any>('SELECT code, name FROM program')).rows;
  const prog = progs.find((p: any) => p.name && P.s.includes(' ' + p.name.toLowerCase() + ' '))
    ?? progs.find((p: any) => new RegExp(`(^|[^A-Za-z])${p.code.replace('-', '\\-')}([^A-Za-z]|$)`).test(' ' + q + ' ') && (p.code.length > 2 || q.includes(p.code)));
  const orgNames = [...new Set(rows.flatMap(r => (r.sponsor_list ?? []).map((o: any) => o.name)))] as string[];
  const sponsor = orgNames.map(o => ({ o, k: o.toLowerCase().replace(/^dla /, '').replace(/[()]/g, '').trim() }))
    .filter(x => x.k.length > 3 && P.s.includes(' ' + x.k + ' ')).sort((a, b) => b.k.length - a.k.length)[0]?.o ?? null;

  /* topic: whatever is left once the exit words, filters and names are removed */
  let rest = P.s;
  if (prog) rest = rest.replace(prog.name.toLowerCase(), ' ').replace(new RegExp(`\\b${prog.code.toLowerCase()}\\b`), ' ');
  if (sponsor) rest = rest.replace(sponsor.toLowerCase().replace(/^dla /, ''), ' ').replace(/\bdla\b/g, ' ');
  rest = rest.replace(/\b(fy ?)?20\d\d\b/g, ' ').replace(/\b\d+\b/g, ' ');
  const content = rest.split(/\s+/).filter(w => w.length > 1 && !EXIT_WORDS.includes(w));
  let topicIds: Set<string> | null = null, topic = '';
  if (content.length) {
    const a: any = await runAssist(db, content.join(' '));
    topic = a.topic || content.join(' ');
    topicIds = new Set(a.ids);
    chips.push(`About ${topic}`);
  }
  if (P.reason) chips.push(EXIT_REASONS[P.reason as keyof typeof EXIT_REASONS]);
  if (P.tech) chips.push(P.tech.length === 2 ? 'Worked or partly worked' : TECH_RESULTS[P.tech[0] as keyof typeof TECH_RESULTS]);
  if (P.second) chips.push('Worth a second look');
  if (P.gate != null) chips.push(`Gate ${P.gate}`);
  if (P.year) chips.push(P.year.from === P.year.to ? `${P.year.from}` : P.year.to === 9999 ? `Since ${P.year.from}` : `Before ${P.year.to + 1}`);
  if (prog) chips.push(`${prog.code} · ${prog.name}`);
  if (sponsor) chips.push(`Sponsor: ${sponsor}`);

  const yearOf = (r: any) => (r.decided_at ? new Date(r.decided_at).getUTCFullYear() : null);
  const match = rows.filter(r => (!topicIds || topicIds.has(r.esh_id))
    && (!P.reason || r.reason === P.reason)
    && (!P.tech || P.tech.includes(r.technical))
    && (!P.second || (['MET', 'PARTIAL'].includes(r.technical) && REVISITABLE.includes(r.reason)))
    && (P.gate == null || r.gate === P.gate)
    && (!P.year || ((yearOf(r) ?? -1) >= P.year.from && (yearOf(r) ?? -1) <= P.year.to))
    && (!prog || r.program_code === prog.code)
    && (!sponsor || (r.sponsor_list ?? []).some((o: any) => o.name === sponsor)));
  const scope = chips.length ? ` (${chips.join(', ')})` : '';

  /* ── the numbers ── */
  const spent = match.reduce((a, r) => a + r.cost, 0);
  const worked = match.filter(r => r.technical === 'MET').length, partly = match.filter(r => r.technical === 'PARTIAL').length, notMet = match.filter(r => r.technical === 'NOT_MET').length;
  const reasons = Object.entries(match.reduce((a: Record<string, number>, r) => { const k = r.reason_label; a[k] = (a[k] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);
  const parts: string[] = [];
  if (!match.length) {
    parts.push(`No stopped project matches${scope}. ${rows.length} projects have been stopped in all; try a broader question.`);
  } else {
    parts.push(`**${plural(match.length, 'stopped project')}**${scope}, with ${$(spent)} spent before stopping.`
      + (worked + partly + notMet ? ` ${worked} worked technically, ${partly} partly worked, ${notMet} did not${match.length - worked - partly - notMet ? `, and ${match.length - worked - partly - notMet} ${match.length - worked - partly - notMet === 1 ? 'has' : 'have'} no technical result recorded` : ''}.` : ' None has a technical result recorded.'));
    if (!P.reason && reasons.length > 1) parts.push(`Why they stopped: ${reasons.slice(0, 4).map(([l, n]) => `${l[0].toLowerCase() + l.slice(1)} (${n})`).join('; ')}${reasons.length > 4 ? '; and others' : ''}.`);
    if (P.second) parts.push('These worked at least in part, but stopped for reasons that can change: no owner to take them on, a sponsor that withdrew, or value not yet proven on DLA data. A new owner, a returning sponsor or a shift in the market could bring them back.');
    const orphan = match.filter(r => r.reason === 'NO_OWNER' && r.technical === 'MET');
    if (!P.second && P.reason !== 'NO_OWNER' && orphan.length) parts.push(`${plural(orphan.length, 'of them', 'of them')} worked but had no owner to take it on (${$(orphan.reduce((a, r) => a + r.cost, 0))} of proven work).`);
  }

  /* ── shape: group or rank ── */
  let groups: any[] | null = null;
  if (P.group && match.length) {
    const keyOf = (r: any): string[] => P.group === 'reason' ? [r.reason_label] : P.group === 'gate' ? [`Gate ${r.gate}`] : P.group === 'program' ? [r.program_name ?? r.program_code ?? '—']
      : P.group === 'year' ? [String(yearOf(r) ?? 'not recorded')] : ((r.sponsor_list ?? []).map((o: any) => o.name).length ? (r.sponsor_list ?? []).map((o: any) => o.name) : ['no sponsor recorded']);
    const m = new Map<string, any[]>();
    for (const r of match) for (const k of keyOf(r)) m.set(k, [...(m.get(k) ?? []), r]);
    groups = [...m.entries()].map(([k, rs]) => ({ k, n: rs.length, cost: rs.reduce((a, r) => a + r.cost, 0), worked: rs.filter(r => ['MET', 'PARTIAL'].includes(r.technical)).length }))
      .sort((a, b) => (P.group === 'year' || P.group === 'gate' ? a.k.localeCompare(b.k) : b.n - a.n || b.cost - a.cost));
    parts.push(`By ${P.group}: ${groups.slice(0, 5).map(g => `${g.k} ${g.n} (${$(g.cost)})`).join('; ')}${groups.length > 5 ? `; and ${groups.length - 5} more` : ''}.`);
  }

  const key = P.metric === 'cost' ? (r: any) => r.cost : P.metric === 'months' ? (r: any) => r.months : (r: any) => (r.decided_at ? new Date(r.decided_at).getTime() : null);
  const sorted = [...match].filter(r => key(r) != null).sort((a, b) => (P.asc ? 1 : -1) * ((key(a) as number) - (key(b) as number))).concat(match.filter(r => key(r) == null));
  if (P.metric && !P.group && match.length) {
    const fmt = (r: any) => P.metric === 'cost' ? $(r.cost) : P.metric === 'months' ? `${Math.round(r.months)} months` : r.decided_at ? new Date(r.decided_at).toISOString().slice(0, 10) : 'date not recorded';
    const label = P.metric === 'cost' ? (P.asc ? 'Least spent' : 'Most spent') : P.metric === 'months' ? (P.asc ? 'Shortest' : 'Longest running') : P.asc ? 'Earliest' : 'Most recent';
    parts.push(`${label}: ${sorted.slice(0, P.n).map(r => `“${r.title}” ${fmt(r)}`).join('; ')}.`);
  }
  if (P.lessons && match.length) {
    const said = sorted.filter(r => r.rationale).slice(0, 3);
    parts.push(said.length ? `What the gate authority recorded: ${said.map(r => `“${r.title}”: ${r.rationale.replace(/\.$/, '')}`).join('. ')}.` : 'No rationale is recorded for these stops yet.');
  }

  const lite = (r: any) => ({ esh_id: r.esh_id, title: r.title, program_code: r.program_code, program_name: r.program_name, gate: r.gate, decided_at: r.decided_at,
    reason: r.reason, reason_label: r.reason_label, technical: r.technical, cost: r.cost, months: r.months, rationale: r.rationale, next: r.next,
    sponsors: (r.sponsor_list ?? []).map((o: any) => o.name).join(' · ') || null, synthetic: r.synthetic });
  return { q, chips, answer: parts.join('\n\n'), n: match.length, spent, rows: sorted.slice(0, 40).map(lite), groups, groupBy: P.group, tech: TECH_RESULTS, engine: 'local' };
}

export function registerExitsAsk(app: FastifyInstance, db: PGlite, deps: { wrap: (fn: (req: FastifyRequest, u: any) => Promise<unknown>) => any }) {
  app.post('/api/exits/ask', deps.wrap(async req => {
    const b = z.object({ q: z.string().trim().min(1).max(500) }).parse(req.body);
    return askExits(db, b.q);
  }));
}
