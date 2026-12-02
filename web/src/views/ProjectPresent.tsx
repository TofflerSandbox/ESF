import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { useMeta } from '../App';
import { PH_COL, PH_NAME, PH_SHORT, VP, d10, money } from '../ui';
import { Deck, DeckMessage, type Cover, type Slide } from './Present';

const PH_C = PH_COL;
const OUT_L: Record<string, string> = { PASS: 'Passed', HOLD: 'Held', SUNSET: 'Sunset', DESCOPE: 'Descoped', REROUTE: 'Returned to standard path' };
const ST_L: Record<string, { l: string; c: string }> = { MET: { l: 'Closed', c: '#3FA37A' }, WAIVED: { l: 'Waived', c: '#C9A961' }, PENDING: { l: 'Open', c: '#E0796B' } };
const CHANGE: Record<string, string> = { NEW_TOOL: 'New tool', PROCESS: 'New process', ROLE_REDESIGN: 'Role redesign' };
const TIMING: Record<string, string> = { BEFORE_GO_LIVE: 'before go-live', AT_GO_LIVE: 'at go-live', AFTER_GO_LIVE: 'after go-live' };
const isJ68 = (src: string) => /J68|R&D/i.test(src);
const people = (n: number) => (n < 10 ? 'fewer than 10' : n.toLocaleString('en-US'));
const NAMES_KEY = 'esh.present.names';
const OV_BAND: Record<string, string> = { UNDER_10: 'under 10', '10_99': '10–99', '100_999': '100–999', '1000_PLUS': '1,000 or more' };

/** Present one project from its record, in place of a slide deck: for gate boards, sponsor meetings and leadership visits.
    The deck builds itself from the project's phase and skips what does not apply. */
export function ProjectPresent({ esh }: { esh: string }) {
  const meta = useMeta();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [names, setNames] = useState<boolean>(() => { try { return localStorage.getItem(NAMES_KEY) === '1'; } catch { return false; } });
  useEffect(() => {
    Promise.all([api<any>(`/projects/${esh}`), api<any>(`/projects/${esh}/next-steps`), api<any>(`/projects/${esh}/realization`)])
      .then(([r, ns, real]) => setData({ r, ns, real })).catch(e => setErr(String(e.message)));
  }, [esh, meta?.me.id]);
  const toggle = () => setNames(v => { try { localStorage.setItem(NAMES_KEY, v ? '0' : '1'); } catch { /* storage unavailable */ } return !v; });
  if (err) return <DeckMessage>Cannot load {esh}: {err}</DeckMessage>;
  if (!data || !meta) return <DeckMessage>Reading the record for {esh}…</DeckMessage>;
  const d = buildProject(data, names, meta);
  return <Deck slides={d.slides} cover={d.cover} phase={d.phase} asOf={data.ns.asOf} exitHref={`#/p/${esh}`} label={`Present ${esh} from the record`}
    extra={<button onClick={toggle} aria-pressed={names} title="Show people by name, or by office only (for mixed audiences)">{names ? 'Names shown' : 'Offices only'}</button>} />;
}

function buildProject({ r, ns, real }: any, names: boolean, meta: any): { cover: Cover; slides: Slide[]; phase: number } {
  const p = r.project;
  const esh = p.esh_id;
  const live = p.esf_status === 'ACTIVE' || p.esf_status === 'HOLD';
  const atScale = p.esf_status === 'AT_SCALE';
  const exited = p.esf_status === 'SUNSET' || p.esf_status === 'DESCOPED';
  const phIdx = atScale ? 5 : p.esf_phase ?? 0;
  const gate = Math.min(p.esf_phase ?? 0, 4);
  const adopt = p.pathway === 'ADOPT';
  const lane = r.lane;
  const wasAdopt = !!lane;   // on the lane now, or returned from it
  const gName = adopt && gate === 0 ? 'Gate A' : `Gate ${gate}`;
  const gateAuth = adopt && gate === 0 ? meta.gateA.authority : meta.gates[gate]?.authority ?? '';
  const skipped = (ph: number) => wasAdopt && (ph === 1 || ph === 2) && !r.phases.some((x: any) => x.phase === ph);
  const program = meta.programs.find((x: any) => x.code === p.program_code);
  const sponsors = r.orgs.filter((o: any) => o.role === 'SPONSOR').map((o: any) => o.name);
  // the PM is named whatever the names setting: they own the project and usually present it
  const pm = r.pm?.name ?? 'Not recorded';
  const who = (c: any) => names && c.contact ? `${c.contact.name}, ${c.label}` : `${c.label}${c.org && c.who !== 'PM' ? ` · ${c.org}` : ''}`;
  const kick = `${esh} · ${exited ? 'Managed exit' : adopt && phIdx === 3 ? 'Adopt-lane pilot' : PH_SHORT[phIdx]}${adopt && phIdx !== 3 ? ' · adopt lane' : ''} · ${program ? program.name : p.program_code ?? 'No program'}`;
  const ask = live ? (p.esf_status === 'HOLD' ? `On hold at ${gName}` : ns.ready ? `Ready for a ${gName} decision` : `Working toward ${gName}`)
    : atScale ? 'At scale: value since transition' : exited ? `${p.esf_status === 'SUNSET' ? 'Sunset' : 'Descoped'}: record of the exit` : 'Status';
  // gate slides need a confirmed phase: a suggested one has no criteria to work yet
  const workable = live && ns.applicable;
  const slides: Slide[] = [];

  /* the cover: the project, the ask, and where it stands in the framework */
  const cover: Cover = {
    eyebrow: `${kick} · ${ask}`, title: p.title,
    sub: p.description ? (p.description.length > 280 ? p.description.slice(0, 277) + '…' : p.description) : undefined,
    facts: [
      ['Sponsor', sponsors.join(' · ') || 'Not named'],
      ['Program manager', pm],
      ['Phase', `${exited ? 'Managed exit' : `${PH_SHORT[phIdx]} · ${PH_NAME[phIdx]}`}${p.esf_status === 'HOLD' ? ' · on hold' : ''}`],
      ['Contract ends', d10(p.pop_end)],
      ...(lane ? [['Adopt lane', `${meta.adoptBasis[lane.basis] ?? lane.basis}${lane.returned_at ? ` · returned to the standard path ${d10(lane.returned_at)}` : ` · pilot of ${lane.pilot_months} months or less`}`] as [string, string]] : []),
      ...(r.customer ? [['Outside customer', r.customer.customer] as [string, string]] : []),
    ],
  };

  /* 2 · project overview: what it is, who it is for, and how it fits — no money */
  const orgsOf = (role: string) => r.orgs.filter((o: any) => o.role === role).map((o: any) => o.name).join(' · ');
  const scr = r.workforce?.screen;
  const priorities = [...new Set((r.priorities ?? []).map((x: any) => `${x.owner}: ${x.label}`))] as string[];
  const period = p.pop_start || p.pop_end ? `${p.pop_start ? d10(p.pop_start) : '?'} – ${p.pop_end ? d10(p.pop_end) : '?'}` : 'Not reported';
  const okrs = p.okrs ? String(p.okrs).split(/\r?\n|;\s*/).map(s => s.trim()).filter(Boolean) : [];
  slides.push({ kick: 'Project overview', href: `#/p/${esh}`,
    title: 'What it is, who it serves, and how it fits', body: <>
    {p.description ? <p className="pres-desc">{p.description}</p> : <p className="pres-desc">No description reported in the data call.</p>}
    <div className="pres-facts">
      <Fact l="Program">{program ? `${program.name} (${p.element_code ?? program.element_code})` : p.program_code ?? 'Not reported'}</Fact>
      <Fact l="Program manager">{pm}</Fact>
      <Fact l="Sponsor">{sponsors.join(' · ') || 'Not named'}</Fact>
      <Fact l="Stakeholders">{orgsOf('STAKEHOLDER') || 'None reported'}</Fact>
      <Fact l="Transition partner">{orgsOf('TRANSITION_PARTNER') || 'None reported'}</Fact>
      <Fact l="Transition">{[p.transition_type, p.transition_phase].filter(Boolean).join(' · ') || 'Not reported'}</Fact>
      <Fact l="Period of performance">{period}</Fact>
      <Fact l="Charter">{p.charter ?? 'Not reported'}</Fact>
    </div>
    {(priorities.length > 0 || okrs.length > 0 || scr || r.customer) && <ul className="pres-list tight ov">
      {priorities.length > 0 && <li><span><span className="pres-own">Priority alignment</span> {priorities.join(' · ')}</span></li>}
      {okrs.length > 0 && <li><span><span className="pres-own">OKRs</span> {okrs.join(' · ')}</span></li>}
      {scr && <li><span><span className="pres-own">Who it changes work for</span> {scr.works_differently === 'NO' ? 'The PM screened no change to how people work.'
        : `${scr.who ?? 'People not yet named'}${scr.people_band && OV_BAND[scr.people_band] ? ` (${OV_BAND[scr.people_band]} people)` : ''}${scr.change_types?.length ? ` · ${scr.change_types.map((c: string) => CHANGE[c] ?? c).join(', ').toLowerCase()}` : ''}${scr.training === 'YES' ? ' · training needed' : ''}`}
        {scr.synthetic && <span className="s"> · demo data</span>}</span></li>}
      {r.customer && <li><span><span className="pres-own">Outside customer</span> {r.customer.customer}{r.customer.instrument ? ` · ${r.customer.instrument}` : ''}</span></li>}
    </ul>}
  </> });

  /* 3 · value case, and how the promise moved */
  const primary = r.values.find((v: any) => v.is_primary) ?? r.values[0];
  const snaps = (real.snapshots ?? []).filter((s: any) => s.annual != null);
  slides.push({ kick: 'Value case', href: `#/p/${esh}/value`,
    title: primary ? `${VP[primary.path].l}${primary.annual_value ? `: ${money(primary.annual_value)} a year` : ''}` : 'No value case declared yet', body: primary ? <>
    <div className="pres-facts">
      <Fact l="Measure">{primary.metric}</Fact>
      <Fact l="Baseline → projected">{primary.baseline ?? '?'} → {primary.projected ?? '?'}</Fact>
      <Fact l="J8 Finance">{primary.j8_certified ? 'Certified' : 'Not yet certified'}</Fact>
      <Fact l="Other value paths">{r.values.length > 1 ? r.values.filter((v: any) => v !== primary).map((v: any) => VP[v.path].l).join(' · ') : 'None'}</Fact>
    </div>
    {primary.narrative && <p className="pres-desc">{primary.narrative}</p>}
    {snaps.length > 0 && <div className="pres-snaps">
      <span className="pres-snaps-l">The promise at each gate</span>
      {snaps.map((s: any, k: number) => <span key={k} className="pres-snap"><b>Gate {s.gate}</b>{money(s.annual)} a year{s.j8_certified ? ' · J8 certified' : ''}</span>)}
    </div>}
  </> : <p className="pres-desc">The value case is declared at intake and certified by J8 Finance before Gate 2 passes.</p> });

  /* 3 · lifecycle */
  const entered = (ph: number) => r.phases.filter((x: any) => x.phase === ph).map((x: any) => x.entered_at)[0];
  const months = ns.months;
  slides.push({ kick: 'Lifecycle', href: `#/p/${esh}/history`,
    title: workable && months != null ? `${months} months in ${PH_SHORT[phIdx]}, designed for ${ns.design[0]}–${ns.design[1]}` : exited ? 'How the project moved, and where it stopped' : 'How the project moved through the framework',
    body: <>
      <div className="pres-tl">{PH_SHORT.map((s, ph) => {
        const skip = skipped(ph) && ph < phIdx;
        const state = skip ? 'skip' : ph < phIdx || (atScale && ph === 5) ? 'done' : ph === phIdx && !exited ? 'now' : 'next';
        const nm = skip ? 'Skipped: adopt lane' : wasAdopt && ph === 3 && (adopt || entered(3)) ? 'Adopt-lane pilot' : PH_NAME[ph];
        return <div key={ph} className={'pres-tl-s ' + state} style={{ ['--pc' as any]: ph === 0 ? '#4F72B0' : PH_C[ph] }}><b>{s}</b><span>{nm}</span><em>{entered(ph) ? d10(entered(ph)) : ''}</em></div>;
      })}</div>
      {r.gates.length > 0 && <ul className="pres-list">{r.gates.map((g: any) => (
        <li key={g.id}><span className="pres-own">{g.lane === 'ADOPT' && g.gate === 0 ? 'Gate A' : `Gate ${g.gate}`}{g.lane === 'ADOPT' && g.gate === 3 ? ' (after pilot)' : ''} · {OUT_L[g.outcome] ?? g.outcome}</span><span>{g.rationale ?? '—'}<span className="s"> · {g.authority}</span></span><span className="s">{d10(g.decided_at)}</span></li>
      ))}</ul>}
      {r.gates.length === 0 && <p className="pres-desc">No gate decisions recorded yet.</p>}
    </> });

  if (workable) {
    /* 4 · gate scorecard */
    const crits = r.criteria.filter((c: any) => c.gate === gate);
    const closed = crits.filter((c: any) => c.status !== 'PENDING').length;
    slides.push({ kick: `${gName} scorecard${adopt && gate === 0 ? ' · Gates 0 and 1 in one review' : ''}`, href: `#/p/${esh}/gate`, title: `${closed} of ${crits.length} ${gName} criteria closed`, body:
      <div className="pres-crit">{crits.map((c: any) => (
        <div key={c.id} className="pres-cr">
          <span className="pres-cs" style={{ background: ST_L[c.status].c }}>{ST_L[c.status].l}</span>
          <span><b>{c.text}</b>{c.non_waivable && <em className="pres-hard">cannot be waived</em>}{c.proposal && <em className="pres-prop">Hub proposal</em>}
            {c.evidence && <span className="s"> · {c.evidence.length > 110 ? c.evidence.slice(0, 107) + '…' : c.evidence}</span>}</span>
          <span className="s">{c.owner === 'SPONSOR' ? 'Sponsor' : c.owner === 'J1' ? 'J1' : 'J68'}</span>
        </div>
      ))}</div> });

    /* 5 · asks of the room */
    slides.push({ kick: 'Next steps', href: `#/p/${esh}`,
      title: ns.ready ? 'Every criterion is closed: this is ready for a decision' : 'What this project needs, and from whom', body: ns.ready
        ? <p className="pres-desc">{ns.board ? `Docketed for the ${ns.board.title} on ${d10(ns.board.date)}.` : 'Not yet on a board docket; J68 adds it to the next board for this gate.'}</p>
        : <><div className="pres-lead">{ns.steps.filter((s: any) => s.others).length} of {ns.steps.length} open items must be closed by someone other than the program manager. They come first because they take longest.</div>
          <ol className="pres-asks">{ns.steps.map((s: any, k: number) => (
            <li key={s.id}><span className="pres-n">{k + 1}</span>
              <span><b>{s.text}</b>{s.hard && <em className="pres-hard">cannot be waived</em>}{s.draft && <em className="pres-prop">draft ready</em>}</span>
              <span className="s">{s.closer.who === 'PM' ? `Program manager${s.ask.length ? ` · ask ${s.ask.map((a: any) => names && a.contact ? `${a.contact.name} (${a.label.replace(/^The /, 'the ')})` : a.label.replace(/^The /, 'the ')).join(', ')}` : ''}` : who(s.closer)}</span></li>
          ))}</ol></> });
  }

  if (atScale) {
    /* 4–5 at scale · value delivered, reviews and actions */
    const b = real.baseline, ms = real.measures ?? [];
    const planned = ms.reduce((a: number, m: any) => a + (m.planned ?? 0), 0), done = ms.reduce((a: number, m: any) => a + (m.realized ?? 0), 0);
    slides.push({ kick: 'Value since transition', href: `#/p/${esh}/gate`,
      title: b ? `${planned ? Math.round(100 * done / planned) : 0}% of planned value delivered since ${d10(b.transitioned_on)}` : 'No Gate 4 baseline recorded', body: b ? <div className="pres-kpis three">
        <div className="pres-kpi"><b>{money(b.annual)}</b><span className="l">Baseline a year</span><span className="s">Frozen at Gate 4</span></div>
        <div className="pres-kpi"><b>{money(done)}</b><span className="l">Delivered to date</span><span className="s">{ms.length} monthly report{ms.length === 1 ? '' : 's'}</span></div>
        <div className="pres-kpi"><b>{money(planned)}</b><span className="l">Planned to date</span><span className="s">On the adoption ramp</span></div>
      </div> : <p className="pres-desc">Realized value is tracked against the value case frozen when the project passes Gate 4.</p> });
    const actions = (real.reviews ?? []).flatMap((rv: any) => rv.actions.map((a: any) => ({ ...a, months: rv.months }))).filter((a: any) => !a.done_on);
    slides.push({ kick: 'Realization reviews', href: `#/p/${esh}/gate`, title: 'Reviews and open actions after transition', body: <>
      <div className="pres-tl three">{(real.reviews ?? []).map((rv: any) => (
        <div key={rv.id} className={'pres-tl-s ' + (rv.held_on ? 'done' : 'next')} style={{ ['--pc' as any]: '#2F7D5C' }}><b>{rv.months}-month review</b><span>{rv.outcome ? (real.outcomes?.[rv.outcome]?.l ?? rv.outcome) : rv.held_on ? 'Held' : 'Scheduled'}</span><em>{d10(rv.held_on ?? rv.due_on)}</em></div>
      ))}</div>
      {actions.length ? <ul className="pres-list">{actions.map((a: any) => <li key={a.id}><span className="pres-own">{real.owners?.[a.owner] ?? a.owner}</span><span>{a.text}</span><span className="s">{d10(a.due_on)}</span></li>)}</ul>
        : <p className="pres-desc">No open actions.</p>}
    </> });
  }

  /* 6 · funding and transition */
  const fys = [...new Set<number>(r.funding.map((f: any) => f.fy))].sort();
  const byFy = fys.map(fy => { const fl = r.funding.filter((f: any) => f.fy === fy); return { fy, j68: fl.filter((f: any) => isJ68(f.source)).reduce((a: number, f: any) => a + Number(f.amount), 0), other: fl.filter((f: any) => !isJ68(f.source)).reduce((a: number, f: any) => a + Number(f.amount), 0) }; });
  const maxFy = Math.max(1, ...byFy.map(x => x.j68 + x.other));
  const t = r.paths.find((x: any) => x.status === 'ACTIVE') ?? r.paths.find((x: any) => x.status === 'COMMITTED') ?? r.paths[0];
  const asOf = new Date(ns.asOf + 'T00:00:00Z');
  const pomY = asOf.getUTCMonth() >= 6 ? asOf.getUTCFullYear() + 1 : asOf.getUTCFullYear();
  const daysToPom = Math.round((Date.UTC(pomY, 6, 1) - asOf.getTime()) / 864e5);
  const missing = t ? [!t.receiver_org_id && 'receiving organization', !t.funding_line && 'funding line', t.path === 'B_POM' && !t.pom_fy && 'POM year'].filter(Boolean) : [];
  slides.push({ kick: 'Funding and transition', href: `#/p/${esh}/funding`,
    title: !t ? 'No transition pathway declared yet' : t.status === 'DECLARED' ? `Path ${t.path === 'A_WCF' ? 'A' : 'B'} declared; no one has committed to receive it` : missing.length ? `Committed, still missing the ${missing.join(' and ')}` : `${t.receiver ?? 'The receiver'} has committed to take it on`,
    body: <div className="pres-two">
      <div>
        <div className="pres-sub">Funding by fiscal year</div>
        {byFy.length ? byFy.map(x => (
          <div key={x.fy} className="pres-fyr"><span className="mono">FY{String(x.fy).slice(2)}</span>
            <span className="pres-stack sm" style={{ width: `${100 * (x.j68 + x.other) / maxFy}%` }}>
              {x.j68 > 0 && <i style={{ flex: x.j68, background: '#3A6FB0' }} title={`J68 R&D ${money(x.j68)}`} />}
              {x.other > 0 && <i style={{ flex: x.other, background: '#3FA37A' }} title={`Sponsor and other ${money(x.other)}`} />}
            </span><span className="s">{money(x.j68 + x.other)}</span></div>
        )) : <p className="pres-desc">No funding lines recorded.</p>}
        <div className="pres-legend"><span><i style={{ background: '#3A6FB0' }} />J68 R&amp;D</span><span><i style={{ background: '#3FA37A' }} />Sponsor and other</span></div>
      </div>
      <div className="pres-facts one">
        <Fact l="Path">{t ? (t.path === 'A_WCF' ? 'A · working capital fund rate' : 'B · POM program line') : 'Not declared'}</Fact>
        <Fact l="Status">{t ? { DECLARED: 'Declared', COMMITTED: 'Committed', ACTIVE: 'Running' }[t.status as string] : '—'}</Fact>
        <Fact l="Receiving organization">{t?.receiver ?? 'Not named'}</Fact>
        <Fact l="Funding line">{t?.funding_line ?? 'Not named'}</Fact>
        {(!t || t.path === 'B_POM') && <Fact l="POM">{t?.pom_fy ? `FY${t.pom_fy}` : 'Year not set'} · window opens in {daysToPom} days</Fact>}
      </div>
    </div> });

  /* 7 · workforce, only when the record shows people affected */
  const im = r.workforce?.impacts ?? [];
  if (im.length) {
    const total = im.reduce((a: number, x: any) => a + x.headcount, 0);
    const byOrg = Object.entries(im.reduce((a: Record<string, number>, x: any) => { a[x.org] = (a[x.org] ?? 0) + x.headcount; return a; }, {})).sort((a: any, b: any) => b[1] - a[1]).slice(0, 5) as [string, number][];
    const goLive = im.map((x: any) => x.go_live).filter(Boolean).sort()[0];
    const union = im.some((x: any) => x.union_notice === 'PENDING');
    slides.push({ kick: 'Workforce and change', href: `#/p/${esh}/people`, title: `${people(total).replace(/^f/, 'F')} people will work differently`, body: <div className="pres-two">
      <div><div className="pres-sub">Affected, by organization</div>
        <ul className="pres-list tight">{byOrg.map(([o, n]) => <li key={o}><span>{o}</span><span className="s">{people(n)}</span></li>)}</ul></div>
      <div className="pres-facts one">
        <Fact l="Kind of change">{[...new Set(im.map((x: any) => CHANGE[x.change_type]))].join(' · ')}</Fact>
        <Fact l="First go-live">{d10(goLive)}</Fact>
        <Fact l="Training">{[...new Set(im.map((x: any) => x.training_timing && TIMING[x.training_timing]).filter(Boolean))].join(' · ') || 'Not planned yet'}</Fact>
        <Fact l="Union notice">{union ? 'Pending' : 'Not required or complete'}</Fact>
      </div>
    </div> });
  }

  /* 8 · the decision */
  if (workable) {
    const openHard = r.criteria.filter((c: any) => c.gate === gate && c.status === 'PENDING' && c.non_waivable);
    const to = adopt && gate === 0 ? 3 : Math.min(5, gate + 1);
    const next = PH_SHORT[to];
    const canReroute = adopt && (gate === 0 || gate === 3);
    slides.push({ kick: `${gName} decision · ${gateAuth}`, href: `#/p/${esh}/gate`,
      title: ns.ready ? 'The decision before the board' : openHard.length ? `Not ready: ${openHard.length} criterion that cannot be waived is still open` : `Not ready: ${ns.steps.length} criteria still open`,
      body: <div className="pres-opts">
        <Opt t="Pass" on={ns.ready}>{adopt && gate === 0 ? <>Starts its pilot in {next}: up to {lane?.pilot_months ?? 6} months, at one site, against the measures set here.</> : <>Enters {next} ({PH_NAME[to]}).</>}{gate === 2 ? ' The transition path is declared and the ROI certified.' : gate === 3 ? ' An SES has signed to fund deployment.' : gate === 4 ? ' The owner runs and pays for it; J68 closes out.' : ''}</Opt>
        <Opt t="Hold">Stays in {PH_SHORT[phIdx]} until the named criterion is met, then returns to the board.</Opt>
        <Opt t="Sunset">A managed exit: the reason and lessons are recorded, and the work stays findable for future intake.</Opt>
        <Opt t="Descope">Continues with a narrower scope or fewer sites, formally credited.</Opt>
        {canReroute && <Opt t="Return to standard path">{gate === 0 ? 'Leaves the adopt lane and goes through the standard Gate 0 and a Phase I study.' : 'The pilot missed its measures: re-enters at Phase I, with the pilot2019s evidence on the record.'}</Opt>}
      </div> });
  }
  return { cover, slides, phase: phIdx };
}

const Fact = ({ l, children }: { l: string; children: ReactNode }) => <div className="pres-fact"><span>{l}</span><b>{children}</b></div>;
const Opt = ({ t, on, children }: { t: string; on?: boolean; children: ReactNode }) => <div className={'pres-opt' + (on ? ' on' : '')}><b>{t}</b><span>{children}</span></div>;
