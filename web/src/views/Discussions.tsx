import { useState } from 'react';
import { api } from '../api';
import { Card, ErrorBox, Insights, Loading, d10, go, useAsync } from '../ui';
import { HubProposal } from './Ownership';
import { DriverTimeline, LandsMatrix, Meter, topicColor } from './DiscussionCharts';

/** Short names for the charts, by topic key. */
const SHORT: Record<string, string> = {
  'fiscal-exposure': 'Who pays after R&D money', 'transition-owners': 'Owners for Phase III work', 'forum-ready': 'Ready for the senior forum',
  overlap: 'The same work funded twice', 'value-gap': 'Fielded value not arriving', saturation: 'Go-lives crowding one workforce',
  'pilot-overrun': 'Adopt-lane pilots overrunning', 'running-long': 'Projects running long', 'orphaned-exits': 'Results with no home',
};

const URG: Record<string, { l: string; c: string; s: string }> = {
  now: { l: 'Now', c: '#9B1B2E', s: 'A date or a legal exposure forces it' },
  soon: { l: 'Next forum', c: '#D9822B', s: 'Should be on the next senior agenda' },
  watch: { l: 'Watch', c: '#8A8378', s: 'A trend worth a conversation' },
};
const ST_C: Record<string, string> = { RAISE: '#CE0F3E', SCHEDULED: '#C9A961', DISCUSSED: '#4A7FB5', SETTLED: '#2F7D5C' };

/** Portfolio-wide questions the data raises that no PM, program or single gate can settle: they need senior leaders in the room. */
export function Discussions() {
  const { data: d, error, reload } = useAsync<any>(() => api('/discussions'), []);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <Loading />;
  const rows: any[] = d.rows.map((r: any) => ({ ...r, short: SHORT[r.key] }));
  const pick = (key: string) => { setFilter(null); setOpen(key); setTimeout(() => document.getElementById('disc-' + key)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };
  const n = (s: string) => rows.filter(r => r.state.status === s).length;
  const live = rows.filter(r => r.state.status !== 'SETTLED');
  const shown = rows.filter(r => !filter || r.state.status === filter);

  return (
    <div className="home">
      <div className="vhead">
        <div><h2 className="vt">Senior leader discussions</h2>
          <div className="vsub">Questions across the R&D portfolio that no PM, program or single gate can settle. Each one comes from the Hub’s own data, shows the projects behind it, and names who needs to be in the room. A topic leaves this list when the data no longer raises it.</div></div>
      </div>
      {msg && <div className={'banner ' + (msg.ok ? 'ok' : 'err')} onClick={() => setMsg(null)}>{msg.t}</div>}

      <div className="hk-grid">
        {Object.entries(d.status as Record<string, string>).map(([k, l]) => (
          <div key={k} className={'hk click' + (filter === k ? ' sel' : '')} onClick={() => setFilter(filter === k ? null : k)}>
            <span className="hk-l">{l}</span><span className="hk-v" style={{ color: ST_C[k] }}>{n(k)}</span><span className="hk-s">click to filter</span></div>
        ))}
      </div>
      <div className="fine dm">Figures come from the same data as the linked pages and include synthetic demo data. As of {d10(d.asOf)}.</div>
      <Insights items={[
        { t: <><b>{live.length}</b> topic{live.length === 1 ? '' : 's'} open for senior leaders; {live.filter(r => r.urgency === 'now').length} need attention now</> },
        live.some(r => r.urgency === 'now') && { t: <>Now: {live.filter(r => r.urgency === 'now').map(r => r.question).join(' · ')}</>, tone: 'warn' },
      ]} />

      <div className="dc-grid">
        <Card title="Where the discussions land on the ESF" right={<span className="fine">Circle area = projects behind the topic</span>}>
          <LandsMatrix rows={live} onPick={pick} />
        </Card>
        <Card title="What forces the timing" right={<span className="fine">Next 12 months</span>}>
          <DriverTimeline rows={live} forums={d.forums ?? []} asOf={d.asOf} onPick={pick} />
          <div className="fine" style={{ marginTop: 6 }}>Topics without a date are driven by a trend, not a deadline: {live.filter(r => !r.when).map(r => r.short).join(', ')}.</div>
        </Card>
      </div>

      <Card title="Topics" pad={false}>
        {!shown.length && <div className="empty" style={{ padding: 16 }}>No topics with this status.</div>}
        {shown.map(r => {
          const s = r.state, isOpen = open === r.key, u = URG[r.urgency];
          return (
            <div key={r.key} id={'disc-' + r.key} className={'sld disc' + (isOpen ? ' open' : '') + (s.status === 'SETTLED' ? ' settled' : '')}>
              <button className="sld-h" onClick={() => setOpen(isOpen ? null : r.key)} aria-expanded={isOpen}>
                <span className="disc-th">{r.theme}</span>
                <span className="sld-t"><b>{r.question}{r.proposal && <> <HubProposal /></>}</b>
                  <span className="disc-facts">{r.facts.slice(0, 3).map((f: any, i: number) => <span key={i}><b>{f.v}</b> {f.l}</span>)}</span>
                  {r.meter && <Meter m={r.meter} color={topicColor(r)} />}</span>
                <span className="sevtag" style={{ background: u.c }} title={u.s}>{u.l}</span>
                <span className="stpill" style={{ background: ST_C[s.status] }}>{d.status[s.status]}{s.forum_date ? ` · ${d10(s.forum_date)}` : ''}</span>
                <span className="sld-x">{isOpen ? '▲' : '▼'}</span>
              </button>
              {isOpen && (
                <div className="sld-b">
                  <p>{r.why}</p>
                  <div className="disc-cols">
                    <div><div className="lbl">The discussion needed</div><ul>{r.ask.map((a: string, i: number) => <li key={i}>{a}</li>)}</ul></div>
                    <div><div className="lbl">Who should be in the room</div><ul>{r.who.map((w: string) => <li key={w}>{w}</li>)}</ul>
                      {r.driver && <><div className="lbl" style={{ marginTop: 8 }}>Timing</div><div className="sm">{r.driver}</div></>}</div>
                  </div>
                  {r.facts.length > 3 && <div className="disc-facts more">{r.facts.slice(3).map((f: any, i: number) => <span key={i}><b>{f.v}</b> {f.l}</span>)}</div>}
                  {r.projects.length > 0 && <>
                    <div className="lbl" style={{ marginTop: 10 }}>Projects behind it</div>
                    <table className="list flat rows"><tbody>{r.projects.map((p: any) => (
                      <tr key={p.esh_id + p.note} onClick={() => go('#/p/' + p.esh_id)}><td className="mono code nowrap">{p.esh_id}</td><td className="ttl">{p.title}</td><td className="sm">{p.note}</td></tr>
                    ))}</tbody></table>
                  </>}
                  <div className="disc-links">
                    <button className="btn sm" onClick={() => go(r.href)}>{r.projects.length || r.more ? `${r.more ? `All ${r.projects.length + r.more}` : 'Details'} in ` : 'Open '}{r.hrefL} →</button>
                    {r.esf && <button className="link" onClick={() => go('#/decisions')}>Related ESF implementation decision #{r.esf}</button>}
                  </div>
                  {s.note && <div className="sld-rat"><b>Leaders’ note{s.updated_by ? ` (${d10(s.updated_at)})` : ''}:</b> {s.note}</div>}
                  {d.canEdit && <DiscForm r={r} status={d.status} onDone={(t: string, ok = true) => { setMsg({ ok, t }); if (ok) reload(); }} />}
                </div>
              )}
            </div>
          );
        })}
      </Card>
    </div>
  );
}

function DiscForm({ r, status, onDone }: { r: any; status: Record<string, string>; onDone: (t: string, ok?: boolean) => void }) {
  const s = r.state;
  const [b, setB] = useState({ status: s.status, forum_date: s.forum_date ? String(s.forum_date).slice(0, 10) : '', note: s.note ?? '' });
  return (
    <div className="inline-form sld-form">
      <select value={b.status} onChange={e => setB({ ...b, status: e.target.value })}>{Object.entries(status).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <input type="date" value={b.forum_date} onChange={e => setB({ ...b, forum_date: e.target.value })} title="Forum or meeting date" />
      <input placeholder="What was agreed, or what is still open" value={b.note} onChange={e => setB({ ...b, note: e.target.value })} style={{ flex: 2, minWidth: 220 }} />
      <button className="btn sm" onClick={async () => {
        try { await api(`/discussions/${r.key}`, { method: 'PUT', body: { status: b.status, forum_date: b.forum_date || null, note: b.note || null } }); onDone('Discussion updated'); }
        catch (e: any) { onDone(e.message, false); }
      }}>Save</button>
    </div>
  );
}
