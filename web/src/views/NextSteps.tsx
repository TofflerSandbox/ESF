import { api } from '../api';
import { useMeta } from '../App';
import { Card, ErrorBox, Loading, PH_SHORT, d10, useAsync } from '../ui';
import type { DraftKind } from './Drafts';

const WHO_C: Record<string, string> = { PM: 'var(--j68D)', SPONSOR: 'var(--spon)', J1: '#7A4FA0', J6: '#5A6A82', J7: '#5A6A82', J8: 'var(--goldD)', J68: 'var(--j68D)', APL: '#5A6A82', OGC: '#5A6A82' };

export const contactLine = (c: any) => c.contact ? `${c.contact.name}${c.contact.title ? `, ${c.contact.title}` : ''}${c.contact.org ? ` · ${c.contact.org}` : ''}` : c.org ? `${c.label} · ${c.org}` : c.label;

/** One project's open criteria at its gate, ordered: who closes each, who to contact, what evidence closes it, and where to act. */
export function NextSteps({ esh, onTab, onDraft, compact = false }: { esh: string; onTab?: (k: string) => void; onDraft?: (k: DraftKind) => void; compact?: boolean }) {
  const meta = useMeta();
  const { data: d, error } = useAsync(() => api<any>(`/projects/${esh}/next-steps`), [esh, meta.me.id]);
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <Loading />;
  if (!d.applicable) return null;
  const myName = meta.me.name;
  const you = (c: any) => (c.who === 'PM' && meta.me.role === 'PM' && c.contact?.name === myName) || (c.who === 'SPONSOR' && meta.me.role === 'SPONSOR') || (c.who === 'J1' && meta.me.role === 'J1') || (['J6', 'J7', 'J8', 'OGC'].includes(c.who) && meta.me.role === c.who);
  const go = (s: any) => {
    const m = /^#\/p\/[^/]+\/(\w+)$/.exec(s.href);
    if (m && onTab) onTab(m[1]); else location.hash = s.href;
  };
  const timing = [
    d.months != null && `${d.months} months in ${PH_SHORT[d.phase]} (designed for ${d.design[0]}–${d.design[1]})`,
    d.board ? `docketed for the ${d.board.title} on ${d10(d.board.date)}` : d.nextBoard ? `next ${d.gate_label ?? `Gate ${d.gate}`} board ${d10(d.nextBoard.date)}` : null,
  ].filter(Boolean).join(' · ');
  const others = d.steps.filter((s: any) => s.others).length;
  return (
    <Card title={`Next steps to clear ${d.gate_label ?? `Gate ${d.gate}`}${d.pilot ? " (after the adopt-lane pilot)" : ""}`} right={<span className={'stpill ' + (d.ready ? 'ready' : 'work')}>
      <span className="bar"><i style={{ width: `${d.total ? 100 * d.done / d.total : 0}%` }} /></span>{d.done}/{d.total} closed</span>}>
      {d.status === 'HOLD' && <div className="banner warn sm">On hold{d.hold_reason ? `: ${d.hold_reason}` : ''}. Close the criterion named in the hold, then return to the board.</div>}
      {d.ready ? (
        <div className="ns-done"><b>Every {d.gate_label ?? `Gate ${d.gate}`} criterion is closed.</b> It is ready for the gate authority{d.board ? `, on the ${d.board.title} (${d10(d.board.date)})` : '. J68 puts it on the next board docket'}.</div>
      ) : (
        <>
          <div className={'ns-lead' + (d.late ? ' late' : '')}>
            {others > 0 ? <><b>{others} of {d.steps.length}</b> open item{d.steps.length === 1 ? '' : 's'} must be closed by someone else. They are listed first: ask now, they take longest.</>
              : <>Every open item is the PM’s to close.</>}
            {timing && <span className="ns-time">{d.late ? 'Past the time planned for this phase · ' : ''}{timing}</span>}
          </div>
          <ol className={'ns-list' + (compact ? ' compact' : '')}>
            {(compact ? d.steps.slice(0, 3) : d.steps).map((s: any, i: number) => (
              <li key={s.id}>
                <span className="ns-n">{i + 1}</span>
                <div className="ns-body">
                  <div className="ns-t">{s.text}
                    {s.hard && <span className="ns-tag hard" title="Cannot be waived">cannot be waived</span>}
                    {s.proposal && <span className="ns-tag prop" title="A Hub proposal, not yet ESF policy">Hub proposal</span>}
                  </div>
                  <div className="ns-how">{s.how}</div>
                  <div className="ns-meta">
                    <span className="ns-who" style={{ ['--wc' as any]: WHO_C[s.closer.who] ?? 'var(--slate)' }}>
                      <i>Closes it</i>{you(s.closer) ? <b>You</b> : <b>{s.closer.label}</b>}
                    </span>
                    {s.closer.who !== 'PM' && !you(s.closer) && <span className="ns-c"><i>Contact</i>{contactLine(s.closer)}</span>}
                    {s.ask.length > 0 && <span className="ns-c"><i>Also ask</i>{s.ask.map((a: any) => a.contact ? `${a.contact.name} (${a.label})` : a.label).join(' · ')}</span>}
                    {s.evidence && <span className="ns-c"><i>Evidence</i>{s.evidence}{s.filed ? ` · ${s.filed} filed` : ''}</span>}
                  </div>
                </div>
                <div className="ns-act">
                  {s.draft && onDraft && <button className="draft-btn" onClick={() => onDraft(s.draft)}>Draft it</button>}
                  <button className="btn sm ghost" onClick={() => go(s)}>{/overlaps/.test(s.href) ? 'Review overlaps' : /\/people$/.test(s.href) ? 'Open People' : /\/funding$/.test(s.href) ? 'Open Funding' : /\/documents$/.test(s.href) ? 'File evidence' : /\/value$/.test(s.href) ? 'Open Value' : 'Open scorecard'}</button>
                </div>
              </li>
            ))}
          </ol>
          {compact && d.steps.length > 3 && <button className="linkbtn" onClick={() => onTab?.('gate')}>{d.steps.length - 3} more on the Gate tab →</button>}
        </>
      )}
    </Card>
  );
}
