import { useState } from 'react';
import { api } from '../api';
import { useMeta } from '../App';
import { DOCS, EXIT, EXIT_NOTE, STAGES, type PMItem } from '../processMap';
import { Card, PH_COL, PH_TXT, go, useAsync } from '../ui';
import { HubProposal } from './Ownership';
import { AdoptLaneMap } from './AdoptLaneMap';

const ZONE: Record<string, { l: string; c: string }> = {
  pre: { l: 'No J68 funds', c: '#CFCBBF' }, rdte: { l: 'RDT&E funded (J68)', c: '#3F90CB' },
  transition: { l: 'Transition zone', c: '#CE0F3E' }, enterprise: { l: 'Enterprise / self-sustaining', c: '#F9B018' },
};

/** Orientation page: what each ESF stage is, who does what, what it takes to pass the gate, and what triggers an exit. */
export function ProcessMap({ initial }: { initial?: number }) {
  const meta = useMeta();
  const [sel, setSel] = useState<number>(initial ?? 0);
  const [doc, setDoc] = useState<string | null>(null);
  const [exitIdx, setExitIdx] = useState<number | null>(null);
  const [path, setPath] = useState<'standard' | 'adopt'>('standard');
  const adopt = path === 'adopt';
  const toLane = () => document.getElementById('adopt-lane')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const laneNote = !adopt ? null
    : sel === 0 ? 'On the adopt lane, Gates 0 and 1 are decided together at Gate A, within 30 days of intake, with six extra criteria.'
    : sel === 1 || sel === 2 ? `${STAGES[sel].label} is skipped on the adopt lane. What it would have shown is asked at Gate A instead; if the pilot shows real development is needed, the project returns here on the standard path.`
    : sel === 3 ? 'On the adopt lane, Phase III opens with a pilot of 6 months or less. Gate 3 is unchanged.'
    : 'Unchanged on the adopt lane.';
  const { data: d } = useAsync(() => api(`/dashboard?fy=${meta.latestFy}`), []);
  const count = (ph: number) => d ? d.esf.filter((r: any) => r.esf_phase === ph && (ph === 5 ? r.esf_status === 'AT_SCALE' : ['ACTIVE', 'HOLD'].includes(r.esf_status))).reduce((a: number, r: any) => a + r.n, 0) : null;
  const s = STAGES[sel];
  const gateCrit = sel < 5 ? meta.criteria.filter(c => c.gate === sel && (c as any).lane !== 'ADOPT') : [];

  const item = (it: PMItem, k: number) => (
    <div key={k} className={'pm-item ' + it.kind}>
      <span className="mk" aria-hidden="true">{it.kind === 'check' ? '✓' : it.kind === 'warn' ? '!' : '•'}</span>
      <span>{it.text}{it.docs?.map(dk => <button key={dk} className="doclink" onClick={() => setDoc(dk)} title="What is this document?">{dk === 'ST-Report' ? 'S&T report' : dk} ⓘ</button>)}</span>
    </div>
  );

  return (
    <>
      <div className="vhead">
        <div>
          <h2 className="vt">Process map — the project journey</h2>
          <div className="vsub">How a project moves from an idea to an enterprise capability: six stages, five gates, two value paths (A — WCF, B — POM).
            Select a stage to see what it is, who does what, what it takes to pass the gate, and what triggers an exit.</div>
        </div>
      </div>

      <div className="pm-pathrow">
        <div className="pathsw" role="radiogroup" aria-label="Path">
          {([['standard', 'Standard path'], ['adopt', 'Adopt lane']] as const).map(([k, l]) => (
            <button key={k} role="radio" aria-checked={path === k} className={path === k ? 'on' : ''} onClick={() => setPath(k)}>{l}</button>))}
        </div>
        <span className="fine">{adopt
          ? <>Gate A replaces Gates 0 and 1, Phases I and II are skipped, and a pilot of 6 months or less runs in Phase III. <HubProposal /> <button className="link" onClick={toLane}>Step by step ↓</button></>
          : 'Six stages and five gates. The number on each stage is its live projects.'}</span>
      </div>

      <div className="pm-track" role="tablist" aria-label="ESF stages">
        {STAGES.map((st, i) => {
          const skip = adopt && (i === 1 || i === 2);
          const gateL = i === 5 ? '🏁 Success' : skip ? 'Skipped' : adopt && i === 0 ? 'Gate A →' : adopt && i === 3 ? 'Pilot → Gate 3' : `${st.gate} →`;
          return (
            <button key={i} role="tab" aria-selected={sel === i} className={'pm-card' + (sel === i ? ' on' : '') + (skip ? ' skip' : '')}
              style={{ ['--ph' as any]: PH_COL[i], ['--phfg' as any]: i === 5 ? '#002060' : '#fff' }} onClick={() => setSel(i)}>
              <span className="pm-band">
                <span className="pm-lab">{st.label}</span>
                {count(i) != null && !skip && <span className="pm-n" title="Live projects in this stage">{count(i)}</span>}
              </span>
              <span className="pm-bd">
                <span className="pm-ic" aria-hidden="true">{st.icon}</span>
                <span className="pm-nm">{st.name}</span>
                <span className="pm-fund">{skip ? 'Skipped on the adopt lane' : st.funding}</span>
                <span className="pm-gate">{gateL}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="pm-zones">
        {STAGES.map((st, i) => <span key={i} style={{ background: adopt && (i === 1 || i === 2) ? '#D8D4CC' : ZONE[st.zone].c }} title={ZONE[st.zone].l} />)}
      </div>
      <div className="legend" style={{ marginBottom: 14 }}>{Object.values(ZONE).map(z => <span key={z.l}><i style={{ background: z.c }} />{z.l}</span>)}</div>

      <div className="pm-detail" style={{ ["--ph" as any]: PH_COL[sel] }}><Card title={<span style={{ color: PH_TXT[sel] }}>{s.icon} {s.title}</span>} right={
        <span className="pm-actions">
          {sel < 5 && <button className="btn sm ghost" onClick={() => setExitIdx(sel)}>{sel === 4 ? 'Descope criteria' : 'Exit criteria'}</button>}
          <button className="btn sm" onClick={() => go('#/phase/' + sel)}>Open {s.label} dashboard →</button>
        </span>}>
        <div className="pm-sub">{s.sub}</div>
        {laneNote && <div className={'pm-lanenote' + (sel === 1 || sel === 2 ? ' skip' : '')}><b>Adopt lane:</b> {laneNote} <button className="link" onClick={toLane}>See the adopt lane ↓</button></div>}
        <div className="pm-stats">{s.stats.map(([l, v]) => <div key={l}><span>{l}</span><b>{v}</b></div>)}</div>
        <div className="pm-cols">
          {s.sections.map(sec => (
            <div key={sec.t} className={'pm-sec' + (/co-sponsor/i.test(sec.t) ? ' spon' : /j68 role/i.test(sec.t) ? ' j68' : /j1 role/i.test(sec.t) ? ' j1' : '')}>
              <div className="lbl">{sec.t}{/j1 role/i.test(sec.t) && <HubProposal />}</div>
              {sec.items.map(item)}
            </div>
          ))}
        </div>
        {gateCrit.length > 0 && (
          <div className="pm-hub">
            <div className="lbl">How the Hub enforces Gate {sel}</div>
            <div className="sub">A project in {s.label} can pass Gate {sel} only when each of these is closed with evidence on its record{gateCrit.some(c => c.non_waivable) ? '; ◆ items can never be waived' : ''}.</div>
            <ol>{gateCrit.map(c => <li key={c.id}>{c.text}{c.non_waivable && <b title="Non-waivable"> ◆</b>}</li>)}</ol>
          </div>
        )}
        <div className="pm-nav">
          <button className="link" disabled={sel === 0} onClick={() => setSel(sel - 1)}>← {sel > 0 ? STAGES[sel - 1].label : ''}</button>
          <button className="link" disabled={sel === 5} onClick={() => setSel(sel + 1)}>{sel < 5 ? STAGES[sel + 1].label : ''} →</button>
        </div>
      </Card></div>

      <div className="note" style={{ marginTop: 10 }}>Gate criteria the Hub enforces are configured separately and may differ in wording.</div>

      <div id="adopt-lane" style={{ scrollMarginTop: 12 }}><AdoptLaneMap /></div>

      {(doc || exitIdx != null) && (
        <div className="modal-bg" onClick={() => { setDoc(null); setExitIdx(null); }}>
          <div className="modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            {doc && DOCS[doc] && <>
              <h3>{DOCS[doc].title}</h3>
              <p className="pm-body">{DOCS[doc].body}</p>
              <div className="note"><b>Key details:</b> {DOCS[doc].meta}</div>
            </>}
            {exitIdx != null && <>
              <h3>{EXIT[exitIdx].title}</h3>
              <ul className="pm-exit">{EXIT[exitIdx].items.map(t => <li key={t}>{t}</li>)}</ul>
              <div className="note">{EXIT_NOTE}</div>
            </>}
            <div className="row"><button className="btn" onClick={() => { setDoc(null); setExitIdx(null); }}>Close</button></div>
          </div>
        </div>
      )}
    </>
  );
}
