import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useMeta } from '../App';
import { Card, ErrorBox, Loading, PH_SHORT, go, useAsync } from '../ui';

/* DLA's Enterprise Problem Statements (EPS): browse the problems, the use cases each MSC raised, and the projects that address them.
   Alignments are suggested by matching project text to use-case text (computed locally) until the project's PM confirms or rejects them.

   One colour system on every screen: a use case is addressed (a live or fielded project works on it), has past work only
   (finished or exited projects), or is a gap. Each status also has its own symbol and label, so colour is never the only cue. */

type St = 'ADDRESSED' | 'PAST' | 'GAP';
type Counts = { addressed: number; past: number; gap: number };
const ST: Record<St, { l: string; d: string; c: string; sym: string }> = {
  ADDRESSED: { l: 'Addressed', d: 'a live or fielded project works on it', c: '#2F7D5C', sym: '●' },
  PAST: { l: 'Past work only', d: 'only finished or exited projects worked on it', c: '#C9A961', sym: '◐' },
  GAP: { l: 'Gap', d: 'no project has worked on it', c: '#9B1B2E', sym: '○' },
};
const ORDER: St[] = ['ADDRESSED', 'PAST', 'GAP'];
const key = (s: St) => (s === 'ADDRESSED' ? 'addressed' : s === 'PAST' ? 'past' : 'gap') as keyof Counts;

const stage = (p: { esf_phase: number | null; esf_status: string | null }) =>
  p.esf_status === 'AT_SCALE' ? 'At scale' : p.esf_status === 'SUNSET' ? 'Exited' : p.esf_status === 'DESCOPED' ? 'Descoped' : p.esf_phase != null ? PH_SHORT[p.esf_phase] : '—';
const short = (o: string) => o.replace(/^DLA /, '').replace('Military Services (all)', 'Services').replace('Disposition Services', 'Disposition');
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function NotLoaded({ note }: { note: string }) { return <div className="card" style={{ padding: 18 }}>{note}</div>; }

export const SuggestNote = () => (
  <span className="eps-sug" title="Found by matching the project's title and description to the use case's wording, on this machine. The PM confirms or rejects it.">suggested</span>
);

/** Coverage ring: the share of a set of use cases that is addressed, past-only, or a gap. */
function Ring({ s, size = 56, label, sub }: { s: Counts; size?: number; label?: string; sub?: string }) {
  const total = s.addressed + s.past + s.gap || 1, w = size * 0.14, r = (size - w) / 2, C = 2 * Math.PI * r;
  let off = 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="eps-ring" role="img"
      aria-label={`${s.addressed} addressed, ${s.past} past work only, ${s.gap} gaps`}>
      <title>{`${s.addressed} addressed · ${s.past} past work only · ${s.gap} gap${s.gap === 1 ? '' : 's'}`}</title>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EEECE6" strokeWidth={w} />
      {ORDER.map(k => {
        const v = s[key(k)]; if (!v) return null;
        const len = C * v / total, gap = total > v ? Math.min(2, len / 3) : 0;
        const el = <circle key={k} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={ST[k].c} strokeWidth={w}
          strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-off} transform={`rotate(-90 ${size / 2} ${size / 2})`} />;
        off += len; return el;
      })}
      {label && <text x="50%" y={sub ? '47%' : '50%'} dominantBaseline="middle" textAnchor="middle" className="eps-ring-l" fontSize={size * 0.3}>{label}</text>}
      {sub && <text x="50%" y="68%" dominantBaseline="middle" textAnchor="middle" className="eps-ring-s" fontSize={size * 0.12}>{sub}</text>}
    </svg>
  );
}

/** A stacked bar of the same three statuses. */
function CoverBar({ s, h = 10, labels = false }: { s: Counts; h?: number; labels?: boolean }) {
  const total = s.addressed + s.past + s.gap || 1;
  return (
    <div className="eps-cbar" style={{ height: h }} role="img" aria-label={`${s.addressed} addressed, ${s.past} past work only, ${s.gap} gaps`}>
      {ORDER.map(k => s[key(k)] > 0 && (
        <i key={k} style={{ flexGrow: s[key(k)], background: ST[k].c }} title={`${ST[k].l}: ${s[key(k)]}`}>
          {labels && 100 * s[key(k)] / total >= 7 ? s[key(k)] : ''}</i>))}
    </div>
  );
}

/** One dot per use case, coloured by status; hover for the text, click to jump to it. */
function Dots({ items, onPick, size = 9 }: { items: { id: string; ref: string; text: string; status: St }[]; onPick?: (id: string) => void; size?: number }) {
  return (
    <span className="eps-dots">
      {items.map(u => (
        <i key={u.id} style={{ width: size, height: size, background: u.status === 'GAP' ? '#fff' : ST[u.status].c, borderColor: ST[u.status].c }}
          title={`${u.ref} · ${ST[u.status].l}\n${u.text}`}
          onClick={onPick ? e => { e.preventDefault(); e.stopPropagation(); onPick(u.id); } : undefined} />))}
    </span>
  );
}

function Legend({ s }: { s?: Counts }) {
  return (
    <span className="eps-legend">
      {ORDER.map(k => (
        <span key={k} title={ST[k].d}><i style={{ background: k === 'GAP' ? '#fff' : ST[k].c, borderColor: ST[k].c }} />{ST[k].l}{s ? <b> {s[key(k)]}</b> : null}</span>))}
    </span>
  );
}

const StIcon = ({ s }: { s: St }) => <span className="eps-sti" style={{ color: ST[s].c }} title={`${ST[s].l}: ${ST[s].d}`} aria-label={ST[s].l}>{ST[s].sym}</span>;

const OrgChip = ({ o, on, onClick }: { o: string; on?: boolean; onClick?: () => void }) =>
  onClick ? <button className={'eps-org' + (on ? ' on' : '')} onClick={onClick}>{short(o)}</button> : <span className="eps-org">{short(o)}</span>;

function Seg<T extends string>({ value, options, onChange }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return <span className="eps-seg" role="tablist">{options.map(o => <button key={o.v} role="tab" aria-selected={value === o.v} className={value === o.v ? 'on' : ''} onClick={() => onChange(o.v)}>{o.l}</button>)}</span>;
}

const useRemember = <T extends string>(k: string, d: T): [T, (v: T) => void] => {
  const [v, setV] = useState<T>(() => { try { return (localStorage.getItem(k) as T) || d; } catch { return d; } });
  return [v, (x: T) => { setV(x); try { localStorage.setItem(k, x); } catch { /* ignore */ } }];
};

/* ───────────────────────── Problem statements ───────────────────────── */

export function EpsBrowse() {
  const { data: d, error } = useAsync(() => api('/eps'), []);
  const [view, setView] = useRemember<'cards' | 'matrix'>('eps.view', 'cards');
  const [sort, setSort] = useState<'num' | 'gaps' | 'live'>('num');
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <Loading />;
  if (!d.loaded) return <NotLoaded note={d.note} />;
  const t = d.totals;
  const list = [...d.statements].sort((a: any, b: any) => sort === 'gaps' ? b.status.gap - a.status.gap : sort === 'live' ? b.live - a.live : Number(a.id) - Number(b.id));
  return (
    <div className="eps">
      <div className="eps-hero">
        <div className="eps-hero-t">
          <span className="eps-kick">DLA Enterprise Problem Statements</span>
          <h2>Where R&D meets DLA's problems</h2>
          <p>{t.statements} problem statements · {t.subs} sub-problems · {t.uses} use cases raised by the MSCs and J-codes, matched to the R&D portfolio.</p>
        </div>
        <div className="eps-hero-k">
          <div><b>{t.tagged}</b><span>of {t.live} live projects match a use case</span></div>
          <div><b>{d.status.gap}</b><span>use cases no project has worked on</span></div>
          <div><b>{d.multi.n}</b><span>live projects reach two or more MSCs</span></div>
        </div>
        <div className="eps-hero-b">
          <CoverBar s={d.status} h={16} labels />
          <Legend s={d.status} />
        </div>
      </div>

      <div className="eps-bar">
        <Seg value={view} onChange={setView} options={[{ v: 'cards', l: 'Problem cards' }, { v: 'matrix', l: 'Who raised what' }]} />
        {view === 'cards' && <label className="eps-sort">Sort <select value={sort} onChange={e => setSort(e.target.value as any)}>
          <option value="num">By number</option><option value="gaps">Most gaps first</option><option value="live">Most live projects first</option></select></label>}
        <span className="grow" />
        <span className="eps-src" title={`Source: ${d.source}. Matches compare project titles and descriptions with each use case's wording, on this machine. They are leads until the PM confirms them; ${t.confirmed} confirmed so far.`}>
          Matches are suggested <i>?</i></span>
        <a className="btn sm ghost" href="#/across">Across MSCs →</a>
      </div>

      {view === 'cards' ? (
        <div className="eps-cards">
          {list.map((s: any) => (
            <a key={s.id} className="eps-card" href={`#/eps/${s.id}`} title={s.statement}>
              <div className="eps-card-h">
                <Ring s={s.status} size={58} label={s.id} />
                <div><b>{s.title}</b><span>{plural(s.subs, 'sub-problem')} · {plural(s.uses, 'use case')}</span></div>
              </div>
              <Dots items={s.dots} onPick={id => go(`#/eps/${s.id}?use=${id}`)} />
              <div className="eps-card-f">
                <span className="eps-num"><b>{s.live}</b> live project{s.live === 1 ? '' : 's'}</span>
                {s.status.gap > 0 ? <span className="eps-gaptag">{plural(s.status.gap, 'gap')}</span> : <span className="eps-oktag">No gaps</span>}
              </div>
              <div className="eps-card-o">{s.raisedBy.slice(0, 3).map((r: any) => <OrgChip key={r.org} o={r.org} />)}</div>
            </a>
          ))}
        </div>
      ) : <Matrix d={d} />}
    </div>
  );
}

/** Problem statements × the organizations that raised their use cases. */
function Matrix({ d }: { d: any }) {
  const [hover, setHover] = useState<{ r: string; c: string } | null>(null);
  const cols: any[] = d.columns;
  const max = Math.max(1, ...d.statements.flatMap((s: any) => Object.values(s.cells).map((c: any) => c.n)));
  const groups = ['MSC', 'J-code', 'Other'].map(g => ({ g, n: cols.filter(c => c.group === g).length })).filter(g => g.n);
  const tint = (n: number) => `rgba(39,86,143,${(0.12 + 0.78 * n / max).toFixed(2)})`;
  return (
    <Card title="Who raised what" right={<span className="hint">number = use cases an organization raised · darker = more · red corner = includes a gap · click a cell to open those use cases</span>} pad={false}>
      <div className="eps-mx-wrap">
        <table className="eps-mx">
          <thead>
            <tr><th /> {groups.map(g => <th key={g.g} colSpan={g.n} className="eps-mx-g">{g.g === 'MSC' ? 'MSCs' : g.g === 'J-code' ? 'J-codes' : 'Other'}</th>)}<th className="eps-mx-g">Coverage</th></tr>
            <tr><th className="eps-mx-c0">Problem statement</th>
              {cols.map((c, i) => <th key={c.key} className={'eps-mx-h' + (hover?.c === c.key ? ' hi' : '') + (i && cols[i - 1].group !== c.group ? ' sep' : '')}>
                <a href={`#/across/${encodeURIComponent(c.key)}`} title={`${c.label}: ${c.n} use cases — see projects across MSCs`}><span>{c.label}</span></a></th>)}
              <th /></tr>
          </thead>
          <tbody>
            {d.statements.map((s: any) => (
              <tr key={s.id} className={hover?.r === s.id ? 'hi' : ''}>
                <th className="eps-mx-c0"><a href={`#/eps/${s.id}`}><span className="mono">{s.id}</span> {s.title}</a></th>
                {cols.map((c, i) => {
                  const cell = s.cells[c.key];
                  return (
                    <td key={c.key} className={(i && cols[i - 1].group !== c.group ? 'sep' : '') + (hover?.c === c.key ? ' hi' : '')}
                      onMouseEnter={() => setHover({ r: s.id, c: c.key })} onMouseLeave={() => setHover(null)}>
                      {cell && <button className={'eps-mx-cell' + (cell.gap ? ' gap' : '')} style={{ background: tint(cell.n), color: cell.n / max > 0.45 ? '#fff' : 'var(--navy)' }}
                        title={`${c.label} raised ${plural(cell.n, 'use case')} in “${s.title}”${cell.gap ? `; ${cell.gap} ha${cell.gap === 1 ? 's' : 've'} no project` : ''}`}
                        onClick={() => go(`#/eps/${s.id}?org=${encodeURIComponent(c.key)}`)}>{cell.n}</button>}
                    </td>);
                })}
                <td className="eps-mx-cov"><CoverBar s={s.status} h={8} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="eps-mx-f"><Legend /> <span className="hint">Coverage column: the statement's use cases by status. Troop Support includes its C&T and Subsistence divisions.</span></div>
    </Card>
  );
}

/* ───────────────────────── One problem statement ───────────────────────── */

export function EpsDetail({ id, q = '' }: { id: string; q?: string }) {
  const params = new URLSearchParams(q);
  const { data: d, error } = useAsync(() => api(`/eps/${id}`), [id]);
  const [status, setStatus] = useState<'ALL' | St>('ALL');
  const [org, setOrg] = useState<string | null>(params.get('org'));
  const [closed, setClosed] = useState(true);
  const [shut, setShut] = useState<Set<string>>(new Set());
  const [openUse, setOpenUse] = useState<Set<string>>(new Set(params.get('use') ? [params.get('use')!] : []));
  const focus = params.get('use');
  useEffect(() => {
    if (!d || !focus) return;
    const t = setTimeout(() => document.getElementById('u-' + focus)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    return () => clearTimeout(t);
  }, [d, focus]);
  const orgs = useMemo(() => d?.subs ? [...new Set(d.subs.flatMap((s: any) => s.uses.flatMap((u: any) => u.raisedBy.map((o: string) => o.split(' — ')[0]))))].sort() as string[] : [], [d]);
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <Loading />;
  if (!d.loaded) return <NotLoaded note={d.note} />;
  const all = d.subs.flatMap((s: any) => s.uses);
  const counts: Counts = { addressed: all.filter((u: any) => u.status === 'ADDRESSED').length, past: all.filter((u: any) => u.status === 'PAST').length, gap: all.filter((u: any) => u.status === 'GAP').length };
  const keep = (u: any) => (status === 'ALL' || u.status === status) && (!org || u.raisedBy.some((o: string) => o.split(' — ')[0] === org));
  const toggle = (set: Set<string>, k: string, f: (s: Set<string>) => void) => { const n = new Set(set); n.has(k) ? n.delete(k) : n.add(k); f(n); };
  const jump = (sub: string) => { setShut(s => { const n = new Set(s); n.delete(sub); return n; }); setTimeout(() => document.getElementById('s-' + sub)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); };
  const shown = d.subs.map((s: any) => ({ ...s, vis: s.uses.filter(keep) }));
  return (
    <div className="eps">
      <div className="eps-strip" aria-label="Problem statements">
        <a href="#/eps" className="eps-strip-all" title="All problem statements">All</a>
        {d.all.map((s: any) => (
          <a key={s.id} href={`#/eps/${s.id}`} className={s.id === d.id ? 'on' : ''} title={`${s.id}. ${s.title}`}><Ring s={s.status} size={30} label={s.id} /></a>))}
      </div>

      <div className="eps-head">
        <Ring s={counts} size={104} label={String(all.length)} sub="use cases" />
        <div className="eps-head-t">
          <span className="eps-kick">Problem statement {d.id} of {d.all.length}</span>
          <h2>{d.title}</h2>
          <blockquote>{d.statement}</blockquote>
          <div className="eps-head-b"><CoverBar s={counts} h={10} /><Legend s={counts} /></div>
        </div>
      </div>

      <div className="eps-two">
        <aside className="eps-rail">
          <div className="eps-rail-h">Sub-problems</div>
          {shown.map((s: any) => (
            <button key={s.id} className={'eps-rail-i' + (s.vis.length ? '' : ' dim')} onClick={() => jump(s.id)}>
              <span className="mono">{s.id}</span><span className="t">{s.title}</span>
              <Dots items={s.uses} size={7} />
            </button>))}
          <div className="eps-rail-h">Show</div>
          <div className="eps-rail-f">
            {(['ALL', ...ORDER] as const).map(k => (
              <button key={k} className={'eps-fbtn' + (status === k ? ' on' : '')} onClick={() => setStatus(k)}>
                {k === 'ALL' ? <>All use cases <b>{all.length}</b></> : <><StIcon s={k} /> {ST[k].l} <b>{counts[key(k)]}</b></>}</button>))}
          </div>
          <div className="eps-rail-h">Raised by</div>
          <div className="eps-rail-o">
            <OrgChip o="Anyone" on={!org} onClick={() => setOrg(null)} />
            {orgs.map(o => <OrgChip key={o} o={o} on={org === o} onClick={() => setOrg(org === o ? null : o)} />)}
          </div>
          <label className="eps-chk"><input type="checkbox" checked={closed} onChange={e => setClosed(e.target.checked)} /> Show finished and exited projects</label>
        </aside>

        <div className="eps-main">
          <div className="eps-tools">
            <span className="hint">{shown.reduce((a: number, s: any) => a + s.vis.length, 0)} of {all.length} use cases shown{org ? ` · raised by ${short(org)}` : ''}</span>
            <span className="grow" />
            <button className="link" onClick={() => { setShut(new Set()); setOpenUse(new Set(all.filter((u: any) => u.projects.length).map((u: any) => u.id))); }}>Expand all</button>
            <button className="link" onClick={() => { setShut(new Set(d.subs.map((s: any) => s.id))); setOpenUse(new Set()); }}>Collapse all</button>
          </div>
          {shown.map((s: any) => {
            // a sub-problem with nothing left after filtering stays closed, so filters compress the page
            const open = !shut.has(s.id) && s.vis.length > 0;
            const sc: Counts = { addressed: s.uses.filter((u: any) => u.status === 'ADDRESSED').length, past: s.uses.filter((u: any) => u.status === 'PAST').length, gap: s.uses.filter((u: any) => u.status === 'GAP').length };
            return (
              <section key={s.id} id={'s-' + s.id} className={'eps-acc' + (open ? ' open' : '') + (s.vis.length ? '' : ' dim')}>
                <button className="eps-acc-h" aria-expanded={open} onClick={() => toggle(shut, s.id, setShut)}>
                  <span className="chev">›</span><span className="mono">{s.id}</span><b>{s.title}</b>
                  <span className="grow" /><Dots items={s.uses} /><span className="eps-acc-n">{sc.addressed}/{s.uses.length} addressed</span>
                </button>
                {open && <div className="eps-acc-b">
                  <p className="eps-desc">{s.desc}</p>
                  {s.vis.length === 0 && <div className="hint" style={{ padding: '6px 0' }}>No use cases here match the filters.</div>}
                  {s.vis.map((u: any) => {
                    const ps = u.projects.filter((p: any) => closed || p.state !== 'CLOSED');
                    const uo = openUse.has(u.id);
                    return (
                      <div key={u.id} id={'u-' + u.id} className={'eps-u' + (focus === u.id ? ' focus' : '') + (uo ? ' open' : '')}>
                        <StIcon s={u.status} />
                        <div className="eps-u-b">
                          <div className="eps-u-t"><span className="mono">{u.ref}</span> {u.text}</div>
                          <div className="eps-u-o">{u.raisedBy.map((o: string) => <OrgChip key={o} o={o} />)}</div>
                          {uo && ps.length > 0 && <div className="eps-u-p">{ps.map((p: any) => (
                            <a key={p.esh_id} href={`#/p/${p.esh_id}`} className={p.state === 'CLOSED' ? 'closed' : ''}>
                              <span className="t">{p.title}</span><span className="pill">{stage(p)}</span>{p.status === 'CONFIRMED' ? <span className="pill good">confirmed</span> : <SuggestNote />}</a>))}</div>}
                        </div>
                        {ps.length > 0
                          ? <button className="eps-u-n" aria-expanded={uo} onClick={() => toggle(openUse, u.id, setOpenUse)}>{plural(ps.length, 'project')} <span className="chev">›</span></button>
                          : <span className="eps-u-gap">{u.projects.length ? 'hidden by filter' : 'No project yet'}</span>}
                      </div>);
                  })}
                </div>}
              </section>);
          })}
          <div className="eps-pn">
            {d.prev ? <a className="btn sm ghost" href={`#/eps/${d.prev}`}>← {d.all[Number(d.prev) - 1].title}</a> : <span />}
            {d.next && <a className="btn sm ghost" href={`#/eps/${d.next}`}>{d.all[Number(d.next) - 1].title} →</a>}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── Across MSCs ───────────────────────── */

/** For one MSC or office: where the problems it raised sit, and the projects that address them, grouped by problem. */
export function Across({ org: asked }: { org?: string }) {
  const meta = useMeta();
  const { data: d, error } = useAsync(() => api(`/across${asked ? `?org=${encodeURIComponent(asked)}` : ''}`), [asked, meta.me.id]);
  const [show, setShow] = useState<'NOT' | 'ALL'>('NOT');
  const [closed, setClosed] = useState(true);
  const [eps, setEps] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string> | null>(null);
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <Loading />;
  if (!d.loaded) return <NotLoaded note={d.note} />;
  const groups = ['MSC', 'J-code', 'Other'].map(g => ({ g, orgs: d.orgs.filter((o: any) => o.group === g) })).filter(g => g.orgs.length);
  const picker = (
    <div className="eps-pick">
      {groups.map(g => (
        <div key={g.g}><span className="eps-pick-l">{g.g === 'MSC' ? 'MSCs' : g.g === 'J-code' ? 'J-codes' : 'Other'}</span>
          {g.orgs.map((o: any) => <OrgChip key={o.org} o={o.org} on={o.org === d.org} onClick={() => go(`#/across/${encodeURIComponent(o.org)}`)} />)}</div>))}
    </div>
  );
  if (!d.org) return (
    <div className="eps">
      <div className="eps-hero slim"><div className="eps-hero-t"><span className="eps-kick">Across MSCs</span><h2>Who else is working on your problems?</h2>
        <p>Pick an organization to see the R&D projects that address the problems it raised, including ones it isn't part of. {d.multi.n} of {d.multi.live} live projects address use cases raised by two or more MSCs.</p></div></div>
      {picker}
    </div>
  );

  const uses: any[] = d.raisedUses;
  const byEps = [...new Map(uses.map(u => [u.eps.id, u.eps])).values()].sort((a: any, b: any) => Number(a.id) - Number(b.id)).map((e: any) => {
    const us = uses.filter(u => u.eps.id === e.id);
    return { ...e, n: us.length, s: { addressed: us.filter(u => u.status === 'ADDRESSED').length, past: us.filter(u => u.status === 'PAST').length, gap: us.filter(u => u.status === 'GAP').length } };
  });
  const maxN = Math.max(1, ...byEps.map(e => e.n));
  const total: Counts = { addressed: uses.filter(u => u.status === 'ADDRESSED').length, past: uses.filter(u => u.status === 'PAST').length, gap: uses.filter(u => u.status === 'GAP').length };
  const items = (d.items ?? []).filter((i: any) => (show === 'ALL' || !i.linked) && (closed || i.state !== 'CLOSED'));
  const grouped = uses.filter(u => !eps || u.eps.id === eps).map(u => ({ u, ps: items.filter((i: any) => i.uses.some((x: any) => x.id === u.id)) }));
  const withP = grouped.filter(g => g.ps.length), without = grouped.filter(g => !g.ps.length);
  const isOpen = (k: string) => (open ? open.has(k) : withP.slice(0, 3).some(g => g.u.id === k));
  const flip = (k: string) => { const n = new Set(open ?? withP.slice(0, 3).map(g => g.u.id)); n.has(k) ? n.delete(k) : n.add(k); setOpen(n); };
  const nProjects = new Set(withP.flatMap(g => g.ps.map((p: any) => p.esh_id))).size;

  return (
    <div className="eps">
      {picker}
      <div className="eps-hero">
        <div className="eps-hero-t">
          <span className="eps-kick">Across MSCs</span>
          <h2>{short(d.org)}</h2>
          <p>{short(d.org)} raised {plural(d.stats.raised, 'use case')} across {plural(byEps.length, 'problem statement')}. These are the R&D projects working on them{d.org === d.mine ? '' : ''}.</p>
        </div>
        <div className="eps-hero-k">
          <div><b>{d.stats.liveNotLinked}</b><span>live projects it isn't part of</span></div>
          <div><b>{d.stats.closed}</b><span>finished or exited projects on the same problems</span></div>
          <div><Ring s={total} size={64} label={String(total.gap)} sub="gaps" /></div>
        </div>
        <div className="eps-hero-b"><CoverBar s={total} h={16} labels /><Legend s={total} /></div>
      </div>

      <div className="eps-across">
        <Card title={`Where ${short(d.org)}'s problems sit`} right={<span className="hint">use cases it raised, by problem statement · click to filter</span>}>
          <div className="eps-hb">
            {byEps.map(e => (
              <button key={e.id} className={'eps-hb-r' + (eps === e.id ? ' on' : '') + (eps && eps !== e.id ? ' dim' : '')} onClick={() => { setEps(eps === e.id ? null : e.id); setOpen(null); }}>
                <span className="l"><span className="mono">{e.id}</span> {e.title}</span>
                <span className="b"><span style={{ width: `${100 * e.n / maxN}%` }}><CoverBar s={e.s} h={14} /></span></span>
                <span className="n">{e.n}</span>
              </button>))}
          </div>
          <div className="eps-hb-f"><Legend /></div>
        </Card>

        <Card title={<>{plural(nProjects, 'project')} on {plural(withP.length, 'problem')}{eps && <button className="eps-clear" onClick={() => setEps(null)}>Problem statement {eps} ×</button>}</>}
          right={<span className="eps-tools-r">
            <Seg value={show} onChange={v => { setShow(v); setOpen(null); }} options={[{ v: 'NOT', l: `Not part of it` }, { v: 'ALL', l: 'All' }]} />
            <label className="eps-chk"><input type="checkbox" checked={closed} onChange={e => setClosed(e.target.checked)} /> Finished & exited</label></span>} pad={false}>
          {withP.length === 0 && <div className="hint" style={{ padding: 16 }}>No projects with these filters.</div>}
          {withP.map(({ u, ps }) => {
            const o = isOpen(u.id);
            return (
              <section key={u.id} className={'eps-g' + (o ? ' open' : '')}>
                <button className="eps-g-h" aria-expanded={o} onClick={() => flip(u.id)}>
                  <span className="chev">›</span><StIcon s={u.status} /><span className="mono">{u.ref}</span>
                  <span className="t">{o ? u.text : clip(u.text, 120)}</span><span className="eps-g-n">{ps.length}</span>
                </button>
                {o && <div className="eps-g-b">
                  <div className="eps-g-ctx">{u.eps.title} › {u.sub.title} · raised by {u.raisedBy.map(short).join(', ')}</div>
                  {ps.map((p: any) => (
                    <a key={p.esh_id} className={'eps-pr' + (p.state === 'CLOSED' ? ' closed' : '')} href={`#/p/${p.esh_id}`}>
                      <span className="eps-pr-t"><b>{p.title}</b><span className="hint">{p.esh_id}{p.sponsors ? ` · ${p.sponsors.split(' · ').map(short).join(' · ')}` : ''}{p.pm ? ` · PM ${p.pm}` : ''}</span></span>
                      <span className="eps-pr-r">{p.linked && <span className="pill good">{short(d.org)} is part of it</span>}<span className="pill">{stage(p)}</span>{p.confirmed ? <span className="pill good">confirmed</span> : <SuggestNote />}</span>
                    </a>))}
                </div>}
              </section>);
          })}
          {without.length > 0 && (
            <section className={'eps-g gapgrp' + (isOpen('__gaps') ? ' open' : '')}>
              <button className="eps-g-h" onClick={() => flip('__gaps')}><span className="chev">›</span><StIcon s="GAP" />
                <span className="t"><b>{plural(without.length, 'use case')}</b> {short(d.org)} raised with no matching project{show === 'NOT' ? ' outside its own' : ''}</span></button>
              {isOpen('__gaps') && <div className="eps-g-b">{without.map(({ u }) => (
                <a key={u.id} className="eps-gl" href={`#/eps/${u.eps.id}?use=${u.id}`}><span className="mono">{u.ref}</span> {u.text}</a>))}</div>}
            </section>)}
        </Card>
      </div>
    </div>
  );
}

/* ───────────────────────── Project record card ───────────────────────── */

/** The project record's card: which problem statements it addresses, who else could use it, and the PM's confirm / reject. */
export function ProjectEps({ esh }: { esh: string }) {
  const { data: d, error, reload } = useAsync(() => api(`/projects/${esh}/eps`), [esh]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  if (error) return <ErrorBox msg={error} />;
  if (!d || !d.loaded) return null;
  const decide = async (use: string, decision: string) => {
    setBusy(true); setErr(null);
    try { await api(`/projects/${esh}/eps`, { method: 'POST', body: { use, decision } }); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const tags = more ? d.tags : d.tags.slice(0, 2);
  return (
    <Card title="Problem statements" right={<a href="#/eps">All problem statements →</a>}>
      <ErrorBox msg={err} />
      {d.appliesTo.length > 0 && <div className="eps-serve">
        <span className="lbl">Could also serve</span>
        {d.appliesTo.map((a: any) => (
          <a key={a.org} className="eps-org" href={`#/across/${encodeURIComponent(a.org)}`} title={`Raised ${a.uses.map((u: any) => u.ref).join(', ')} and isn't linked to this project`}>{short(a.org)}</a>))}
      </div>}
      {d.tags.length === 0 ? <div className="note">No Enterprise Problem Statement use case closely matches this project's description.</div> : tags.map((t: any) => (
        <div key={t.id} className="eps-tag">
          <a className="eps-tag-k" href={`#/eps/${t.eps.id}?use=${t.id}`}><span className="eps-tag-n">{t.eps.id}</span>{t.eps.title} › {t.sub.title}</a>
          <div className="eps-u-t"><span className="mono">{t.ref}</span> {t.text}</div>
          <div className="eps-tag-f">
            {t.raisedBy.map((o: string) => <OrgChip key={o} o={o} />)}
            <span className="grow" />
            {t.status === 'CONFIRMED' ? <span className="pill good">confirmed</span> : <span title={t.why.length ? `Matched on: ${t.why.slice(0, 3).join(', ')}` : undefined}><SuggestNote /></span>}
            {d.canDecide && (t.status === 'CONFIRMED'
              ? <button className="link" disabled={busy} onClick={() => decide(t.id, 'CLEAR')}>undo</button>
              : <><button className="btn sm" disabled={busy} onClick={() => decide(t.id, 'CONFIRMED')}>Confirm</button><button className="btn sm ghost" disabled={busy} onClick={() => decide(t.id, 'REJECTED')}>Not this</button></>)}
          </div>
        </div>))}
      {d.tags.length > 2 && <button className="link" onClick={() => setMore(v => !v)}>{more ? 'Show fewer' : `Show all ${d.tags.length}`}</button>}
    </Card>
  );
}
