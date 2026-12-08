import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { useMeta } from '../App';
import { PH_COL, PH_NAME, PH_SHORT, d10, money } from '../ui';

/** ESF colors, as on the process map: navy (intake), light blue (RDT&E-funded Phases I–II), red (the transition zone, Phases III–IV),
    gold (enterprise at scale). */
const PH_C = PH_COL;
export const ESF = { navy: '#002060', blue: '#3F90CB', red: '#CE0F3E', gold: '#F9B018' };
const ZONES = [
  { from: 0, to: 0, l: 'No J68 funds', c: '#8C96A8' }, { from: 1, to: 2, l: 'RDT&E funded (J68)', c: ESF.blue },
  { from: 3, to: 4, l: 'Transition zone', c: ESF.red }, { from: 5, to: 5, l: 'Enterprise', c: ESF.gold },
];
const READY: Record<string, { l: string; c: string }> = {
  NONE: { l: 'No pathway', c: '#CE0F3E' }, DECLARED: { l: 'Declared only', c: '#C9A961' }, INCOMPLETE: { l: 'Committed, incomplete', c: '#D9822B' },
  COMMITTED: { l: 'Committed', c: '#3FA37A' }, ACTIVE: { l: 'Running', c: '#1F8E5E' },
};
const fmtKpi = (k: any) => k.value == null ? '—' : k.unit === '%' ? `${k.value}%` : k.unit === '$' ? money(k.value) : String(k.value);

/** Present from the record: a full-screen walk through live views, for gate boards and leadership visits, in place of slides. */
export function Present({ exitHref = '#/portfolio' }: { exitHref?: string }) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([api<any>('/home'), api<any>('/gates'), api<any>('/transition'), api<any>('/open-items')])
      .then(([home, gates, tr, open]) => setData({ home, gates, tr, open })).catch(e => setErr(String(e.message)));
  }, []);
  if (err) return <DeckMessage>Cannot load the record: {err}</DeckMessage>;
  if (!data) return <DeckMessage>Reading the record…</DeckMessage>;
  const live = data.home.funnel.filter((f: any) => f.phase < 5).reduce((a: number, f: any) => a + f.n, 0);
  return <Deck slides={build(data)} asOf={data.home.asOf} exitHref={exitHref} label="Present the portfolio from the record"
    cover={{ eyebrow: 'DLA R&D · portfolio review', title: 'The R&D portfolio, from the record', sub: `${live} live projects moving through the Enterprise Scaling Framework, read live from the Hub.` }} />;
}

export type Slide = { kick: string; title: string; body: ReactNode; href?: string };
export type Cover = { eyebrow: string; title: string; sub?: string; facts?: [string, ReactNode][] };

export const DeckMessage = ({ children }: { children: ReactNode }) => <div className="pres"><div className="pres-msg"><EsfMark w={150} /><span>{children}</span></div></div>;

const PHASE_L = ['Intake', 'Feasibility', 'Prototype', 'Deployment', 'Transition', 'At scale'];

/** The ESF mark: the framework's own gate strip, six phases divided by five gates. Given a phase, it lights the path to that phase
    and marks where the project stands; without one, it shows the whole framework. `labels` adds phase names and the funding split. */
export function EsfMark({ w = 120, phase = null, labels = false }: { w?: number; phase?: number | null; labels?: boolean }) {
  const seg = 100, gap = 14, h = 18, total = 6 * seg + 5 * gap;
  const x = (k: number) => k * (seg + gap);
  // phases reached keep their ESF color; the current phase gets a white ring; phases ahead stay in their color, faded
  const op = (k: number) => phase == null || k <= phase ? 1 : 0.28;
  const H = labels ? 104 : h;
  return (
    <svg className="esf-mark" width={w} height={w * H / total} viewBox={`0 0 ${total} ${H}`} role="img" aria-label={phase == null ? 'Enterprise Scaling Framework' : `Enterprise Scaling Framework, ${PH_SHORT[phase]}`}>
      {labels && ZONES.map(z => {
        const x1 = x(z.from), x2 = x(z.to) + seg;
        return <g key={z.l}>
          <text x={(x1 + x2) / 2} y="12" textAnchor="middle" className="esf-zone">{z.l}</text>
          <line x1={x1} x2={x2} y1="21" y2="21" stroke={z.c} strokeWidth="3" strokeLinecap="round" />
        </g>;
      })}
      <g transform={labels ? 'translate(0,34)' : undefined}>
        {[0, 1, 2, 3, 4, 5].map(k => <rect key={k} x={x(k)} y="0" width={seg} height={h} rx="4" fill={PH_C[k]} fillOpacity={op(k)}
          stroke={phase === k ? '#fff' : k === 0 ? 'rgba(255,255,255,.45)' : 'none'} strokeWidth={phase === k ? 3 : 1.5} />)}
        {[0, 1, 2, 3, 4].map(g => <rect key={g} x={x(g) + seg + gap / 2 - 4.5} y={h / 2 - 4.5} width="9" height="9" transform={`rotate(45 ${x(g) + seg + gap / 2} ${h / 2})`}
          fill={phase == null || g < phase ? ESF.gold : 'rgba(255,255,255,.28)'} />)}
        {labels && [0, 1, 2, 3, 4, 5].map(k => <text key={k} x={x(k) + seg / 2} y={h + 24} textAnchor="middle" className={'esf-ph' + (phase === k ? ' on' : '')}>{PHASE_L[k]}</text>)}
        {labels && [0, 1, 2, 3, 4].map(g => <text key={g} x={x(g) + seg + gap / 2} y={h + 44} textAnchor="middle" className="esf-g">G{g}</text>)}
      </g>
    </svg>
  );
}

/** The ESF wordmark: the mark beside the framework's name. */
export const EsfBrand = ({ phase = null }: { phase?: number | null }) => (
  <div className="esf-brand"><EsfMark w={84} phase={phase} /><span><b>ESF</b> Enterprise Scaling Framework</span></div>
);

/** The presentation frame shared by every deck: an ESF cover, then one slide at a time on screen; every slide on paper (Print gives a
    leave-behind). Arrow keys, space, a clicker or a click on the slide to move; G for an overview of every slide; ? for keys;
    F for full screen; Esc to leave. Controls fade while presenting and return when the mouse moves. */
export function Deck({ slides: body, asOf, exitHref, label, extra, cover, phase = null }: { slides: Slide[]; asOf: string; exitHref: string; label: string; extra?: ReactNode; cover: Cover; phase?: number | null }) {
  const meta = useMeta();
  const slides: Slide[] = [{ kick: cover.eyebrow, title: cover.title, body: null }, ...body];
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const [grid, setGrid] = useState(false);
  const [help, setHelp] = useState(false);
  const [idle, setIdle] = useState(false);
  const n = slides.length;
  const go = (k: number) => { const t = Math.max(0, Math.min(n - 1, k)); setDir(t >= i ? 1 : -1); setI(t); };
  const goRef = useRef(go); goRef.current = go;
  const iRef = useRef(i); iRef.current = i;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, select, textarea')) return;
      const cur = iRef.current, to = goRef.current;
      if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); setGrid(false); to(cur + 1); }
      else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); setGrid(false); to(cur - 1); }
      else if (e.key === 'Home') to(0);
      else if (e.key === 'End') to(n - 1);
      else if (e.key.toLowerCase() === 'g') { setHelp(false); setGrid(v => !v); }
      else if (e.key === '?') { setGrid(false); setHelp(v => !v); }
      else if (e.key === 'Escape') {
        if (grid || help) { setGrid(false); setHelp(false); }
        else if (document.fullscreenElement) document.exitFullscreen(); else location.hash = exitHref;
      }
      else if (e.key.toLowerCase() === 'f') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [n, exitHref, grid, help]);
  // controls fade after a few seconds without the mouse moving, so the room sees only the slide
  useEffect(() => {
    let t = setTimeout(() => setIdle(true), 3000);
    const wake = () => { setIdle(false); clearTimeout(t); t = setTimeout(() => setIdle(true), 3000); };
    addEventListener('mousemove', wake);
    return () => { clearTimeout(t); removeEventListener('mousemove', wake); };
  }, []);
  // auto-fit: if the slide on screen is taller than the window allows, shrink its type in small steps until it fits (to 60% at most)
  const stageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = stageRef.current?.querySelector('.pres-slide.on') as HTMLElement | null;
      if (!el) return;
      el.style.fontSize = '';
      const base = parseFloat(getComputedStyle(el).fontSize);
      let f = base, guard = 0;
      while (el.scrollHeight > el.clientHeight + 1 && f > base * 0.6 && guard++ < 24) { f *= 0.95; el.style.fontSize = `${f}px`; }
    };
    fit();
    document.fonts?.ready.then(fit);
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [i, n]);
  const onStage = (e: { clientX: number; target: EventTarget }) => {
    if ((e.target as HTMLElement).closest('a, button, input, select, .pres-grid, .pres-help')) return;
    go(i + (e.clientX < innerWidth * 0.25 ? -1 : 1));
  };
  const syn = (meta?.synthetic?.projects ?? 1) > 0;
  const src = `Live from the Hub record · as of ${d10(asOf)}${syn ? ' · prototype on synthetic data' : ''}`;
  return (
    <div className={'pres' + (idle && !grid && !help ? ' idle' : '')} role="region" aria-roledescription="presentation" aria-label={label}>
      <div className="pres-prog" aria-hidden="true"><i style={{ width: `${100 * i / Math.max(1, n - 1)}%` }} /></div>
      <div className="pres-stage" onClick={onStage} ref={stageRef}>
        {slides.map((s, k) => (
          <div key={k} className={'pres-slide' + (k === i ? ' on' : '') + (k === 0 ? ' cover' : '')} data-dir={dir > 0 ? 'f' : 'b'} aria-hidden={k !== i} aria-live={k === i ? 'polite' : undefined}>
            {k === 0 ? (
              <div className="pres-cover">
                <EsfMark w={560} phase={phase} labels />
                <div className="pres-kick">{cover.eyebrow}</div>
                <h1 className="pres-h big">{cover.title}</h1>
                {cover.sub && <p className="pres-csub">{cover.sub}</p>}
                {cover.facts && <div className="pres-facts">{cover.facts.map(([l, v]) => <div key={l} className="pres-fact"><span>{l}</span><b>{v}</b></div>)}</div>}
                <div className="pres-cfoot"><span><b>ESF</b> Enterprise Scaling Framework · DLA R&amp;D (J68)</span><span>{d10(asOf)}{syn ? ' · synthetic demo data' : ''}</span></div>
              </div>
            ) : <>
              <div className="pres-top"><EsfBrand phase={phase} /><span className="pres-num">{k} <i>/ {n - 1}</i></span></div>
              <div className="pres-kick">{s.kick}</div>
              <h1 className="pres-h">{s.title}</h1>
              <div className="pres-body">{s.body}</div>
              {s.href && <a className="pres-open" href={s.href} title="Leave the presentation and open this view">Open in the Hub →</a>}
            </>}
            <div className="pres-print-foot">{src} · {k + 1} / {n}</div>
          </div>
        ))}
        {grid && (
          <div className="pres-grid" role="dialog" aria-label="All slides">
            <div className="pres-grid-h"><EsfBrand phase={phase} /><span>Choose a slide · G or Esc to close</span></div>
            <div className="pres-grid-c">{slides.map((s, k) => (
              <button key={k} className={'pres-th' + (k === i ? ' on' : '')} onClick={() => { go(k); setGrid(false); }}>
                <span className="pres-th-n">{k === 0 ? 'Cover' : k}</span><span className="pres-th-k">{s.kick}</span><b>{s.title}</b>
              </button>
            ))}</div>
          </div>
        )}
        {help && (
          <div className="pres-help" role="dialog" aria-label="Keyboard shortcuts">
            <b>Presenting</b>
            <dl>
              <dt>→ · Space · Page Down · click</dt><dd>Next slide</dd>
              <dt>← · Page Up · click left edge</dt><dd>Previous slide</dd>
              <dt>G</dt><dd>See every slide and jump to one</dd>
              <dt>F</dt><dd>Full screen</dd>
              <dt>Home · End</dt><dd>First or last slide</dd>
              <dt>Esc</dt><dd>Close this, leave full screen, then exit</dd>
            </dl>
          </div>
        )}
      </div>
      <div className="pres-bar">
        <button onClick={() => (location.hash = exitHref)} aria-label="Exit the presentation">Exit</button>
        <span className="pres-src">{src}</span>
        {extra}
        <button onClick={() => { setHelp(false); setGrid(v => !v); }} aria-pressed={grid} title="See every slide (G)">Slides</button>
        <button onClick={() => print()} title="Print every slide, one per page, as a leave-behind">Print</button>
        <button onClick={() => { setGrid(false); setHelp(v => !v); }} aria-pressed={help} title="Keyboard shortcuts (?)">?</button>
        <button onClick={() => go(i - 1)} disabled={i === 0} aria-label="Previous">←</button>
        <span className="mono">{i + 1} / {n}</span>
        <button onClick={() => go(i + 1)} disabled={i === n - 1} aria-label="Next">→</button>
        <button onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())} title="Full screen (F)">⛶</button>
      </div>
    </div>
  );
}

function build({ home, gates, tr, open }: any): Slide[] {
  const live = home.funnel.filter((f: any) => f.phase < 5).reduce((a: number, f: any) => a + f.n, 0);
  const atScale = home.funnel.find((f: any) => f.phase === 5)?.n ?? 0;
  const maxN = Math.max(...home.funnel.map((f: any) => f.n), 1);
  const late = home.funnel.reduce((a: number, f: any) => a + (f.over ?? 0), 0);
  const trRows = tr.byPhase as any[];
  const trTotal = trRows.reduce((a, r) => a + Object.keys(READY).reduce((b, k) => b + (r[k] ?? 0), 0), 0);
  const committed = trRows.reduce((a, r) => a + (r.COMMITTED ?? 0) + (r.ACTIVE ?? 0), 0);
  const openMax = Math.max(...open.by.map((b: any) => b.open), 1);

  return [
    {
      kick: 'DLA R&D portfolio · the Enterprise Scaling Framework', title: 'Where the portfolio stands today',
      body: <>
        <div className="pres-big"><b>{live}</b> live projects<span>·</span><b>{atScale}</b> at scale<span>·</span><b>{home.kpis.find((k: any) => k.key === 'decisions')?.value ?? 0}</b> decisions needed</div>
        <div className="pres-kpis">{home.kpis.map((k: any) => (
          <div key={k.key} className="pres-kpi"><b>{fmtKpi(k)}</b><span className="l">{k.label}</span><span className="s">{k.sub}</span>
            {k.target != null && <span className="t">target {k.unit === '%' ? `${k.target}%` : k.target}</span>}</div>
        ))}</div>
      </>, href: '#/',
    },
    {
      kick: 'Pipeline', title: `${late} project${late === 1 ? ' is' : 's are'} past the time planned for their phase`,
      body: <div className="pres-funnel">{home.funnel.map((f: any) => (
        <div key={f.phase} className="pres-fr">
          <span className="pres-fl"><b>{PH_SHORT[f.phase]}</b>{PH_NAME[f.phase]}</span>
          <span className="pres-fb"><i style={{ width: `${100 * f.n / maxN}%`, background: PH_C[f.phase] }} /><em>{f.n}</em></span>
          <span className="pres-fm">{f.phase < 5 ? <>{f.medianMonths != null ? `median ${Math.round(f.medianMonths)} mo` : '—'} · designed {f.design[0]}–{f.design[1]} mo{f.over ? <b> · {f.over} over</b> : ''}</> : 'self-sustaining'}</span>
          <span className="pres-fg">{f.gate && f.gate.rate != null ? `Gate ${f.phase}: ${f.gate.pass} passed, ${f.gate.exits} exited` : ''}</span>
        </div>
      ))}</div>, href: '#/board',
    },
    {
      kick: 'Gates', title: 'Where projects are held, gate by gate',
      body: <table className="pres-tbl"><thead><tr><th>Gate</th><th>Working toward it</th><th>Ready</th><th>Past planned time</th><th>Least-closed criterion</th></tr></thead>
        <tbody>{gates.gates.map((g: any) => (
          <tr key={g.gate}><td><b>Gate {g.gate}</b><div className="s">{g.name.replace(/^Gate \d — /, '')}</div></td><td className="n">{g.working}</td><td className="n">{g.ready}</td><td className="n">{g.late}</td>
            <td>{g.bottleneck ? <>{g.bottleneck.text} <span className="s">· {g.bottleneck.met} of {g.bottleneck.total} closed{g.bottleneck.owner !== 'J68' ? ` · ${g.bottleneck.owner === 'SPONSOR' ? 'sponsor' : g.bottleneck.owner} closes it` : ''}</span></> : '—'}</td></tr>
        ))}</tbody></table>, href: '#/gates',
    },
    {
      kick: 'Accountability', title: 'Open gate items, by who closes them',
      body: <>
        <div className="pres-lead">{open.open} criteria are open across {open.live} live projects; {open.ready} are ready for a decision. Each office below owns the items listed against it under the approved ESF.</div>
        <div className="pres-who">{open.by.map((b: any) => (
          <div key={b.who} className="pres-wr">
            <span className="pres-wl">{b.label}</span>
            <span className="pres-fb"><i style={{ width: `${100 * b.open / openMax}%` }} /><em>{b.open}</em></span>
            <span className="pres-fm">on {b.projects} of {open.live} projects{b.hard ? ` · ${b.hard} cannot be waived` : ''}{b.blocking ? ` · the only open items on ${b.blocking}` : ''}</span>
          </div>
        ))}</div>
      </>, href: '#/obligations',
    },
    {
      kick: 'Transition', title: `${committed} of ${trTotal} projects in Phases II–IV have a committed transition`,
      body: <div className="pres-tr">{trRows.map((r: any) => {
        const tot = Object.keys(READY).reduce((b, k) => b + (r[k] ?? 0), 0) || 1;
        return (
          <div key={r.phase} className="pres-trr">
            <span className="pres-fl"><b>{r.name}</b>{PH_NAME[r.phase]}</span>
            <span className="pres-stack">{Object.keys(READY).map(k => r[k] ? <i key={k} style={{ width: `${100 * r[k] / tot}%`, background: READY[k].c }} title={`${READY[k].l}: ${r[k]}`}>{r[k]}</i> : null)}</span>
          </div>
        );
      })}
        <div className="pres-legend">{Object.entries(READY).map(([k, v]) => <span key={k}><i style={{ background: v.c }} />{v.l}</span>)}</div>
      </div>, href: '#/funding',
    },
    {
      kick: 'Decisions', title: 'What needs a decision or a commitment',
      body: <ul className="pres-list">{home.decisions.slice(0, 6).map((x: any, k: number) => (
        <li key={k}><span className="pres-own">{x.owner}</span><span>{x.text}{x.esh_id ? <span className="s"> · {x.esh_id} {x.title}</span> : ''}</span><span className="s">{x.when ? d10(x.when) : ''}</span></li>
      ))}</ul>, href: '#/decisions',
    },
    {
      kick: 'From the record', title: 'What the record says',
      body: <ul className="pres-list ins">{home.insights.map((x: any, k: number) => <li key={k} className={x.tone ?? ''}><span>{x.t}</span></li>)}</ul>, href: '#/',
    },
  ];
}

/* ── R&D and one organization: the deck the Present button gives from a seat's own Dashboard ── */
const ROLE: Record<string, string> = { SPONSOR: 'Sponsor', CO_SPONSOR: 'Co-sponsor', TRANSITION_PARTNER: 'Receiver', STAKEHOLDER: 'Stakeholder', ACADEMIA: 'Academia', MILITARY: 'Military service', OSD_MII: 'OSD MII', VENDOR: 'Industry' };
const PAGE = 10;
const fyS = (fy: number) => String(fy).slice(2);

/** Present R&D and this seat's organization: its priorities, its projects, what they cost and return, and what R&D needs from it.
    Enterprise seats (admin, gate authority, viewer) cover the whole portfolio, so they get the portfolio deck. */
export function OrgPresent() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<any>('/me/dashboard?deck=1').then(setD).catch(e => setErr(String(e.message))); }, []);
  if (err) return <DeckMessage>Cannot load the record: {err}</DeckMessage>;
  if (!d) return <DeckMessage>Reading the record…</DeckMessage>;
  if (d.scope.kind === 'ENTERPRISE') return <Present exitHref="#/" />;
  const who: string = d.scope.kind === 'PM' ? d.scope.label.replace(/^Projects managed by /, '') : d.scope.label;
  const live = d.funnel.filter((f: any) => f.phase < 5).reduce((a: number, f: any) => a + f.n, 0);
  const title = d.scope.kind === 'PM' ? `R&D projects managed by ${who}` : `R&D and ${who}`;
  const facts: [string, ReactNode][] = [['Projects linked', d.scope.projects], ['Data call', 'FY' + d.fy]];
  if (d.scope.owners.length) facts.push(['Priorities', d.coverage.length]);
  return <Deck slides={buildOrg(d, who)} asOf={d.asOf} exitHref="#/" label={`Present ${title} from the record`}
    cover={{ eyebrow: `DLA R&D · ${who}`, title, sub: `${live} live project${live === 1 ? '' : 's'} moving through the Enterprise Scaling Framework, read live from the Hub.`, facts }} />;
}

function buildOrg(d: any, who: string): Slide[] {
  const fy = fyS(d.fy);
  const live = d.funnel.filter((f: any) => f.phase < 5).reduce((a: number, f: any) => a + f.n, 0);
  const atScale = d.funnel.find((f: any) => f.phase === 5)?.n ?? 0;
  const maxN = Math.max(...d.funnel.map((f: any) => f.n), 1);
  const late = d.funnel.reduce((a: number, f: any) => a + (f.over ?? 0), 0);
  const covMax = Math.max(...d.coverage.map((c: any) => c.live), 1);
  const uncovered = d.coverage.filter((c: any) => c.live === 0);
  const own = d.scope.owners.length > 0;
  const sponsor = d.scope.kind === 'SPONSOR';
  const projects: any[] = d.projects ?? [];
  const pages = projects.length ? Math.ceil(projects.length / PAGE) : 0;
  const fundMax = Math.max(...d.fundingByPhase.map((f: any) => f.j68 + f.sponsor), 1);
  const roi = d.roi;
  const valTotal = roi.byPath.reduce((a: number, p: any) => a + p.annual, 0);
  const asks = d.asks;
  const pathName = (p: string) => p.replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase());

  const slides: Slide[] = [
    {
      kick: `R&D and ${who}`, title: 'Where things stand today',
      body: <>
        <div className="pres-big"><b>{live}</b> live projects<span>·</span><b>{atScale}</b> at scale<span>·</span><b>{d.kpis.find((k: any) => k.key === 'decisions')?.value ?? 0}</b> decisions needed</div>
        <div className="pres-kpis">{d.kpis.map((k: any) => (
          <div key={k.key} className="pres-kpi"><b>{fmtKpi(k)}</b><span className="l">{k.label}</span><span className="s">{k.sub}</span>
            {k.target != null && <span className="t">target {k.unit === '%' ? `${k.target}%` : k.target}</span>}</div>
        ))}</div>
      </>, href: '#/',
    },
    {
      kick: 'Priorities', title: own ? `${who}'s FY${fy} priorities, and the projects working on them` : 'The priorities these projects serve',
      body: <>
        {!own && <div className="pres-lead">{who} has no priority list of its own for FY{fy}; these are the priorities its projects are aligned to.</div>}
        {d.coverage.length === 0 ? <div className="pres-lead">None of these projects is aligned to an FY{fy} priority yet.</div> :
          <div className="pres-who">{d.coverage.map((c: any) => (
            <div key={c.id} className="pres-wr">
              <span className="pres-wl">{d.scope.owners.length === 1 ? c.label : `${c.owner} — ${c.label}`}</span>
              <span className="pres-fb"><i style={{ width: `${100 * c.live / covMax}%` }} /><em>{c.live}</em></span>
              <span className="pres-fm">{c.live ? `live project${c.live === 1 ? '' : 's'}${c.funding ? ` · ${money(c.funding)} in FY${fy}` : ''}` : 'no project working on it yet'}</span>
            </div>
          ))}</div>}
        {uncovered.length > 0 && <div className="pres-lead" style={{ marginTop: '1em' }}>Not yet covered: {uncovered.map((c: any) => c.label).join(' · ')}</div>}
      </>, href: '#/',
    },
    {
      kick: 'Pipeline', title: late ? `${late} of these project${late === 1 ? ' is' : 's are'} past the time planned for their phase` : 'Every project is within the time planned for its phase',
      body: <div className="pres-funnel">{d.funnel.map((f: any) => (
        <div key={f.phase} className="pres-fr">
          <span className="pres-fl"><b>{PH_SHORT[f.phase]}</b>{PH_NAME[f.phase]}</span>
          <span className="pres-fb"><i style={{ width: `${100 * f.n / maxN}%`, background: PH_C[f.phase] }} /><em>{f.n}</em></span>
          <span className="pres-fm">{f.phase < 5 ? <>{f.medianMonths != null ? `median ${Math.round(f.medianMonths)} mo` : '—'} · designed {f.design[0]}–{f.design[1]} mo{f.over ? <b> · {f.over} over</b> : ''}</> : 'self-sustaining'}</span>
          <span className="pres-fg" />
        </div>
      ))}</div>, href: '#/board',
    },
  ];

  for (let pg = 0; pg < pages; pg++) {
    slides.push({
      kick: 'Projects', title: pages > 1 ? `The projects (${pg + 1} of ${pages})` : 'The projects',
      body: <table className="pres-tbl"><thead><tr><th>Project</th><th>Phase</th>{sponsor && <th>{who}'s role</th>}<th>Transition</th><th>FY{fy} funding</th></tr></thead>
        <tbody>{projects.slice(pg * PAGE, pg * PAGE + PAGE).map((p: any) => {
          const r = READY[p.path_status ?? 'NONE'] ?? READY.NONE;
          return (
            <tr key={p.esh_id}><td><b>{p.title}</b><div className="s">{p.esh_id}{p.pm ? ` · PM ${p.pm}` : ''}{p.esf_status === 'HOLD' ? ' · on hold' : ''}</div></td>
              <td>{p.esf_status === 'AT_SCALE' ? 'At scale' : p.esf_phase != null ? PH_SHORT[p.esf_phase] : '—'}</td>
              {sponsor && <td>{(p.roles ?? '').split(',').filter(Boolean).map((x: string) => ROLE[x] ?? x).join(', ') || '—'}</td>}
              <td><span style={{ color: r.c }}>●</span> {r.l}</td>
              <td>{p.funding ? money(p.funding) : '—'}</td></tr>
          );
        })}</tbody></table>, href: '#/projects',
    });
  }

  // projects the organization is not part of that work on its priorities or resemble its own: the visit's project discussion
  const rel: any[] = d.related?.items ?? [];
  if (rel.length) {
    slides.push({
      kick: 'Worth knowing about', title: `Projects ${who} isn't part of that may matter to it`,
      body: <>
        <div className="pres-lead">Found by the Hub's overlap check: these work on {who}'s priorities or read like its own projects. Joining an ongoing project costs nothing to start.</div>
        <table className="pres-tbl"><thead><tr><th>Project</th><th>Phase</th><th>Why it may matter</th><th>Who runs it</th></tr></thead>
          <tbody>{rel.slice(0, 6).map((x: any) => (
            <tr key={x.esh_id}><td><b>{x.title}</b><div className="s">{x.esh_id}</div></td>
              <td>{x.esf_status === 'AT_SCALE' ? 'At scale' : x.esf_phase != null ? PH_SHORT[x.esf_phase] : '—'}</td>
              <td>{x.priorities.length ? <div>Works on: {x.priorities.join('; ')}</div> : null}
                {x.like ? <div className="s">{x.like.same ? 'Same effort as ' : 'Resembles '}{x.like.title}{x.like.why.length ? ` · ${x.like.why.slice(0, 3).join(', ')}` : ''}</div> : null}</td>
              <td className="s">{x.sponsors ?? '—'}{x.pm ? <div>PM {x.pm}</div> : null}</td></tr>
          ))}</tbody></table>
      </>, href: '#/',
    });
  }

  slides.push(
    {
      kick: 'Funding', title: 'Who pays at each phase',
      body: <>
        <div className="pres-lead">Healthy projects shift from J68 R&D money to sponsor money by Phase III. FY{fy} funding for these projects:</div>
        <div className="pres-who">{d.fundingByPhase.map((f: any) => {
          const t = f.j68 + f.sponsor;
          return (
            <div key={f.phase} className="pres-wr">
              <span className="pres-wl">{PH_SHORT[f.phase]} · {PH_NAME[f.phase]}</span>
              <span className="pres-fb">
                <span style={{ display: 'flex', height: '100%', width: `${100 * t / fundMax}%` }}>
                  <i style={{ position: 'static', width: t ? `${100 * f.j68 / t}%` : 0, background: ESF.blue, borderRadius: 0 }} title={`J68 R&D ${money(f.j68)}`} />
                  <i style={{ position: 'static', width: t ? `${100 * f.sponsor / t}%` : 0, background: '#3FA37A', borderRadius: 0 }} title={`Sponsor ${money(f.sponsor)}`} />
                </span>
              </span>
              <span className="pres-fm">{t ? `${money(f.j68)} J68 · ${money(f.sponsor)} sponsor` : 'none'}</span>
            </div>
          );
        })}</div>
        <div className="pres-legend"><span><i style={{ background: ESF.blue }} />J68 R&D</span><span><i style={{ background: '#3FA37A' }} />Sponsor (WCF / POM)</span></div>
      </>, href: '#/funding',
    },
    {
      kick: 'Value', title: valTotal ? `${money(valTotal)} a year expected from these projects` : 'No value case recorded yet',
      body: <>
        <div className="pres-who">{roi.byPath.filter((p: any) => p.n).map((p: any) => (
          <div key={p.path} className="pres-wr">
            <span className="pres-wl">{pathName(p.path)}</span>
            <span className="pres-fb"><i style={{ width: `${valTotal ? 100 * p.annual / valTotal : 0}%` }} /><em>{money(p.annual)}</em></span>
            <span className="pres-fm">a year · {p.n} project{p.n === 1 ? '' : 's'}</span>
          </div>
        ))}</div>
        {roi.summary.riskMultiple != null && <div className="pres-lead" style={{ marginTop: '1.2em' }}><b>{roi.summary.riskMultiple.toFixed(1)}×</b> projected return on the {money(roi.summary.totalCost)} invested, over 5 years, adjusted for risk. Gate pass rates come from enterprise-wide history.</div>}
      </>, href: '#/roi',
    },
  );

  if (asks && (asks.toSign.length || asks.toCommit.length)) {
    slides.push({
      kick: 'Asks', title: `What R&D needs from ${who}`,
      body: <>
        <div className="pres-lead">{asks.toSign.length} gate item{asks.toSign.length === 1 ? '' : 's'} for {who} to sign · {asks.toCommit.length} project{asks.toCommit.length === 1 ? '' : 's'} in Phase II or later still need a transition commitment.</div>
        <ul className="pres-list">
          {asks.toSign.slice(0, 4).map((x: any, k: number) => <li key={'s' + k}><span className="pres-own">Sign</span><span>{x.text}<span className="s"> · {x.esh_id} {x.title} · Gate {x.gate}{x.last ? ' · the only item left' : ''}</span></span><span /></li>)}
          {asks.toCommit.slice(0, 4).map((x: any, k: number) => <li key={'c' + k}><span className="pres-own">Commit</span><span>{x.readiness === 'NONE' ? 'Declare a transition pathway' : `Missing: ${x.missing.length ? x.missing.join(', ') : 'your commitment'}`}<span className="s"> · {x.esh_id} {x.title}</span></span><span /></li>)}
        </ul>
      </>, href: '#/me',
    });
  } else if (d.decisions.length) {
    slides.push({
      kick: 'Decisions', title: 'What needs a decision or a commitment',
      body: <ul className="pres-list">{d.decisions.slice(0, 6).map((x: any, k: number) => (
        <li key={k}><span className="pres-own">{x.owner}</span><span>{x.text}{x.esh_id ? <span className="s"> · {x.esh_id} {x.title}</span> : ''}</span><span className="s">{x.when ? d10(x.when) : ''}</span></li>
      ))}</ul>, href: '#/',
    });
  }
  slides.push({ kick: 'From the record', title: 'What the record says', body: <ul className="pres-list ins">{d.insights.map((x: any, k: number) => <li key={k} className={x.tone ?? ''}><span>{x.t}</span></li>)}</ul>, href: '#/' });
  return slides;
}
