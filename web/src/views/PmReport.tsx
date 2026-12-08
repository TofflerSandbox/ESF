import { api } from '../api';
import { useMeta } from '../App';
import { ErrorBox, Loading, PH_SHORT, d10, money, useAsync } from '../ui';
import { contactLine } from './NextSteps';

const READY: Record<string, { l: string; c: string; bg: string }> = {
  NONE: { l: 'No pathway', c: '#9B1B2E', bg: '#FAF0F1' },
  DECLARED: { l: 'Declared only', c: '#8A6B25', bg: '#F7F0DF' },
  INCOMPLETE: { l: 'Committed, incomplete', c: '#A65E17', bg: '#FBF0E4' },
  COMMITTED: { l: 'Committed', c: '#2F7D5C', bg: '#EDF5F0' },
  ACTIVE: { l: 'Running', c: '#1F6E4A', bg: '#EDF5F0' },
};
const ROLE: Record<string, string> = { SPONSOR: 'Sponsor', CO_SPONSOR: 'Co-sponsor', TRANSITION_PARTNER: 'Transition partner' };

/** One PM's transition report: every live project, where it is, who takes it, what money it needs, and who to see. Built from the record. */
export function PmReport({ initial }: { initial: string }) {
  const meta = useMeta();
  const pmArg = new URLSearchParams(initial).get('pm');
  const { data: d, error } = useAsync(() => api<any>('/pm-report' + (pmArg ? `?pm=${pmArg}` : '')), [pmArg, meta.me.id]);
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <Loading />;
  const T = d.totals;
  const fy2 = (f: number) => 'FY' + String(f).slice(2);
  const onePm = !!d.pm;
  const whole = d.scope ? d.scope.label : 'Whole J68 portfolio';
  return (
    <div className="rep">
      <div className="vhead">
        <div>
          <h2 className="vt">Transition report · {d.subject.label}</h2>
          <div className="vsub">
            {onePm && d.scope ? <>{d.pm.name}’s live projects within {d.scope.label}. </> : null}
            Every live project: where it stands, who takes it, what money it needs, and who to see. Built from the record as of {d10(d.asOf)}; nothing here is typed twice.
          </div>
        </div>
        {d.canPick && d.pms.length > 0 && (
          <label className="rep-pick">Program manager
            <select value={d.pm?.id ?? ''} onChange={e => (location.hash = '#/report' + (e.target.value ? '?pm=' + e.target.value : ''))}>
              <option value="">All ({whole})</option>
              {d.pms.map((x: any) => <option key={x.id} value={x.id}>{x.name} ({x.n})</option>)}
            </select>
          </label>
        )}
      </div>
      {!d.projects.length ? <div className="mw-empty"><b>No live projects {d.scope ? `for ${d.scope.label}` : 'on record'}.</b></div> : <>

      <div className="mw-sum">
        <span><b>{T.projects}</b> live project{T.projects === 1 ? '' : 's'}</span>
        {T.ready > 0 && <span><b>{T.ready}</b> ready for a gate decision</span>}
        <span className={T.waitingOnOthers ? 'warn' : ''}><b>{T.waitingOnOthers}</b> open item{T.waitingOnOthers === 1 ? '' : 's'} waiting on others</span>
        {T.needPath > 0 && <span className="warn"><b>{T.needPath}</b> in Phase II+ without a committed transition</span>}
        {T.late > 0 && <span className="warn"><b>{T.late}</b> past the time planned for their phase</span>}
        <span><b>{T.daysToPom}</b> days to the POM window ({d10(T.pomDate)})</span>
      </div>

      <table className="rep-tbl">
        <thead><tr>
          <th style={{ width: '22%' }}>Project</th><th style={{ width: '24%' }}>Next gate</th><th style={{ width: '20%' }}>Who takes it</th>
          <th style={{ width: '13%' }}>Funding {fy2(T.fy)} → {fy2(T.fy + 1)}</th><th style={{ width: '21%' }}>Who to see</th>
        </tr></thead>
        <tbody>
          {d.projects.map((p: any) => {
            const s = p.steps?.[0];
            const R = READY[p.readiness];
            return (
              <tr key={p.esh_id}>
                <td>
                  <a className="rep-t" href={'#/p/' + p.esh_id}>{p.title}</a>
                  <div className="rep-s mono">{p.esh_id} · {PH_SHORT[p.phase]}{p.status === 'HOLD' ? ' · on hold' : ''}{p.program_code ? ` · ${p.program_code}` : ''}</div>
                  {!onePm && p.pm && <div className="rep-s">PM {p.pm}</div>}
                  {p.flags.map((f: any, i: number) => <div key={i} className={'rep-flag ' + f.tone}>{f.t}</div>)}
                </td>
                <td>
                  {!p.applicable ? <span className="muted">Phase not confirmed yet</span>
                    : p.ready ? <><b>Gate {p.gate}: ready.</b> <span className="muted">{p.board ? `On the ${p.board.title}, ${d10(p.board.date)}` : 'Not yet on a board docket'}</span></>
                    : <>
                      <b>Gate {p.gate}</b> <span className="muted">· {p.done}/{p.total} closed{p.late ? ' · past planned time' : ''}</span>
                      {s && <div className="rep-next">Next: {s.text}<span className="muted"> · {s.others ? (s.closer.contact ? `ask ${s.closer.contact.name} (${s.closer.label})` : `ask ${s.closer.label}`) : 'yours to close'}</span></div>}
                      {p.steps.length > 1 && <div className="rep-s">{p.steps.length - 1} more open · {p.steps.filter((x: any) => x.others).length} with others</div>}
                    </>}
                </td>
                <td>
                  {(p.phase ?? 0) < 2 && !p.pathway ? <span className="muted">Declared at Gate 2{p.phase === 0 ? '; intended path set at Gate 0' : ''}</span> : (
                    <>
                      <span className="rep-chip" style={{ color: R.c, background: R.bg }}>{R.l}</span>
                      {p.pathway && <div className="rep-s">Path {p.pathway.path === 'A_WCF' ? 'A · WCF' : 'B · POM'}{p.pathway.pom_fy ? ` · POM FY${String(p.pathway.pom_fy).slice(2)}` : ''}</div>}
                      <div className="rep-s"><i>Receiver</i> {p.pathway?.receiver ?? <em>not named</em>}</div>
                      <div className="rep-s"><i>Funding line</i> {p.pathway?.funding_line ?? <em>not named</em>}</div>
                    </>
                  )}
                </td>
                <td className="num">
                  <div><span className="rep-k">J68</span> {money(p.funding.thisJ68)} → {money(p.funding.nextJ68)}</div>
                  <div><span className="rep-k spon">Sponsor</span> {money(p.funding.thisSponsor)} → {money(p.funding.nextSponsor)}</div>
                  {p.pop_end && <div className="rep-s">Contract ends {d10(p.pop_end)}</div>}
                </td>
                <td>
                  {p.people.length ? p.people.map((c: any, i: number) => <div key={i} className="rep-p"><i>{ROLE[c.role] ?? c.role}</i> {c.name}{c.title ? `, ${c.title}` : ''} · {c.org}</div>)
                    : p.sponsors.length ? <div className="rep-p"><i>Sponsor</i> {p.sponsors.join(' · ')} <span className="muted">(no named contact)</span></div>
                    : <span className="muted">No sponsor on record</span>}
                  {s?.others && s.closer.who !== 'SPONSOR' && <div className="rep-p"><i>{s.closer.label}</i> {contactLine(s.closer)}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </>}
      <div className="note">Funding is every funding line on record, by source. “Who takes it” is the transition pathway: the sponsor commits the receiving organization, funding line and (Path B) POM year. Use Print / PDF to hand it to leadership.</div>
    </div>
  );
}
