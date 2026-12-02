import { useEffect, useState } from 'react';
import { api } from '../api';
import { ErrorBox, Loading, d10, useAsync } from '../ui';

type Section = { key: string; h: string; body: string; sources: string[]; status: 'filled' | 'partial' | 'gap' | 'owner' };
type Milestone = { date: string | null; label: string; lane: 'gates' | 'tasks' | 'funding' | 'workforce' | 'value'; owner: string; status: 'done' | 'open' | 'late' | 'planned'; est: boolean; source: string };
type Draft = { kind: string; title: string; esh_id: string; assembledAt: string; note: string; ownerLabel?: string; sections: Section[]; gaps: string[]; timeline?: Milestone[]; asOf?: string };

/** The documents the Hub can draft from the record. Each files on the project as its own document type. */
export type DraftKind = 'cm-impact' | 'cm-statement' | 'transition-plan' | 'transition-roadmap';
const KINDS: Record<DraftKind, { name: string; docType: string; docTitle: string; file: string; banner: string; saved: string }> = {
  'cm-impact': {
    name: 'Change Management Impact Assessment', docType: 'CM_IMPACT', docTitle: 'CM Impact Assessment (drafted from the record)', file: 'CM Impact Assessment',
    banner: 'DRAFT FOR J1 REVIEW', saved: 'CM Impact Assessment filed on the project. Mark the criterion met once J1 has reviewed and signed it.',
  },
  'cm-statement': {
    name: 'Change management statement', docType: 'CM_STATEMENT', docTitle: 'Change management statement for the senior forum brief (drafted from the record)', file: 'CM Statement',
    banner: 'DRAFT FOR J1 APPROVAL', saved: 'Change management statement filed on the project. Mark the criterion met once J1 has approved it for the brief.',
  },
  'transition-plan': {
    name: 'Transition plan', docType: 'TRANSITION_PLAN', docTitle: 'Transition plan (drafted from the record)', file: 'Transition Plan',
    banner: 'DRAFT FOR PM REVIEW AND SPONSOR COMMITMENT', saved: 'Transition plan filed on the project. The sponsor still commits the pathway, and the criterion stays open until it is met.',
  },
  'transition-roadmap': {
    name: 'Transition roadmap', docType: 'TRANSITION_ROADMAP', docTitle: 'Transition roadmap (drafted from the record)', file: 'Transition Roadmap',
    banner: 'DRAFT FOR PM REVIEW · ESTIMATED DATES MARKED', saved: 'Transition roadmap filed on the project. The dates stay estimates until the PM and sponsor confirm them.',
  },
};

const LANES: { k: Milestone['lane']; l: string; c: string }[] = [
  { k: 'gates', l: 'Gates', c: '#002060' }, { k: 'tasks', l: 'Tasks to clear the gate', c: '#3F90CB' },
  { k: 'funding', l: 'Funding & transition', c: '#CE0F3E' }, { k: 'workforce', l: 'Workforce', c: '#B07607' }, { k: 'value', l: 'Value after handoff', c: '#2F7D5C' },
];
const fmt = (s: string) => new Date(s + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** The roadmap on one line per lane: from six months back to the last milestone. Earlier history is counted, not drawn. */
function RoadmapChart({ ms, asOf }: { ms: Milestone[]; asOf: string }) {
  const dated = ms.filter(m => m.date) as (Milestone & { date: string })[];
  const t = (s: string) => new Date(s + 'T00:00:00Z').getTime();
  const now = t(asOf), t0 = now - 182 * 864e5;
  const t1 = Math.max(now + 365 * 864e5, ...dated.map(m => t(m.date))) + 60 * 864e5;
  const W = 1000, L = 170, R = 14, ROW = 34, TOP = 24;
  const x = (v: number) => L + ((Math.max(t0, v) - t0) / (t1 - t0)) * (W - L - R);
  const lanes = LANES.filter(l => dated.some(m => m.lane === l.k));
  const H = TOP + lanes.length * ROW + 10;
  const y0 = new Date(t0).getUTCFullYear(), y1 = new Date(t1).getUTCFullYear();
  const years = Array.from({ length: y1 - y0 + 1 }, (_, i) => Date.UTC(y0 + i, 0, 1)).filter(v => v > t0 && v < t1);
  const earlier = dated.filter(m => t(m.date) < t0).length;
  return (
    <div className="rm">
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label="Transition roadmap timeline">
        {years.map(v => <g key={v}><line x1={x(v)} x2={x(v)} y1={TOP - 8} y2={H - 4} stroke="#E4E0D7" /><text x={x(v) + 4} y={TOP - 11} fontSize={12} fill="#5E5A55" fontWeight={700}>{new Date(v).getUTCFullYear()}</text></g>)}
        <line x1={x(now)} x2={x(now)} y1={TOP - 18} y2={H - 4} stroke="#1C2434" strokeWidth={1.5} />
        <text x={x(now) - 4} y={TOP - 11} fontSize={12} textAnchor="end" fill="#1C2434" fontWeight={700}>Today</text>
        {lanes.map((ln, i) => {
          const y = TOP + i * ROW + ROW / 2;
          const items = dated.filter(m => m.lane === ln.k && t(m.date) >= t0);
          return (
            <g key={ln.k}>
              <rect x={0} y={y - ROW / 2} width={W} height={ROW} fill={i % 2 ? '#FAF8F4' : 'transparent'} />
              <circle cx={10} cy={y} r={5} fill={ln.c} /><text x={22} y={y + 4} fontSize={12.5} fill="#1C2434" fontWeight={600}>{ln.l}</text>
              <line x1={L} x2={W - R} y1={y} y2={y} stroke="#ECE9E2" />
              {items.map((m, k) => {
                const cx = x(t(m.date));
                const late = m.status === 'late', done = m.status === 'done';
                return (
                  <g key={k}>
                    <title>{`${fmt(m.date)}${m.est ? ' (estimate)' : ''}: ${m.label}. Owner: ${m.owner}.${late ? ' Late.' : ''}`}</title>
                    {ln.k === 'gates' && !/^Entered/.test(m.label)
                      ? <rect x={cx - 6} y={y - 6} width={12} height={12} transform={`rotate(45 ${cx} ${y})`} fill={m.est ? '#fff' : done ? '#8A8378' : ln.c} stroke={late ? '#CE0F3E' : done ? '#8A8378' : ln.c} strokeWidth={2} />
                      : <circle cx={cx} cy={y} r={6} fill={m.est ? '#fff' : done ? '#8A8378' : ln.c} stroke={late ? '#CE0F3E' : done ? '#8A8378' : ln.c} strokeWidth={late ? 2.5 : 2} />}
                    {ln.k === 'gates' && /Gate/.test(m.label) && <text x={cx} y={y - 11} fontSize={10.5} textAnchor="middle" fill="#1C2434" fontWeight={700}>{m.label.replace(/ decision.*|:.*/, '')}</text>}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <div className="rm-key">
        <span><i className="f" /> Dated in the record</span><span><i className="e" /> Estimate</span><span><i className="d" /> Done</span><span><i className="l" /> Late</span>
        <span>◆ Gate decision</span>{earlier > 0 && <span>{earlier} earlier milestone{earlier === 1 ? '' : 's'} are in the sections below</span>}
        <span>Hover a mark for the date, owner and source.</span>
      </div>
    </div>
  );
}

const STATUS: Record<Section['status'], { l: string; cls: string }> = {
  filled: { l: 'Filled from the record', cls: 'ok' }, partial: { l: 'Partly filled', cls: 'part' }, gap: { l: 'Needs input', cls: 'gap' }, owner: { l: 'For the owner to complete', cls: 'own' },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** A Word-readable document (HTML saved as .doc) from the edited sections: bullets become lists, other lines paragraphs. */
function toWordHtml(d: Draft, bodies: Record<string, string>, by: string, banner: string) {
  const block = (text: string) => {
    const out: string[] = []; let list: string[] = [];
    const flush = () => { if (list.length) { out.push('<ul>' + list.map(li => `<li>${esc(li)}</li>`).join('') + '</ul>'); list = []; } };
    for (const line of text.split('\n')) { const t = line.trim(); if (!t) continue; if (/^[•\-*]\s*/.test(t)) list.push(t.replace(/^[•\-*]\s*/, '')); else { flush(); out.push(`<p>${esc(t)}</p>`); } }
    flush(); return out.join('');
  };
  return `<html><head><meta charset="utf-8"><title>${esc(d.title)}</title><style>
body{font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#1C2434} h1{font-family:Cambria,serif;font-size:18pt;color:#16233C;margin:0 0 4pt}
h2{font-family:Cambria,serif;font-size:13pt;color:#16233C;margin:14pt 0 4pt} .meta{color:#525B69;font-size:9.5pt} .draft{color:#B30838;font-weight:bold;font-size:9pt;letter-spacing:1pt}
</style></head><body><p class="draft">${esc(banner)}</p><h1>${esc(d.title)}</h1>
<p class="meta">${esc(d.esh_id)} · Assembled from the Enterprise Scaling Hub record on ${d10(d.assembledAt)} · Edited by ${esc(by)} · ${esc(d.note)}</p>
${d.timeline?.length ? `<h2>Milestones</h2><table style="border-collapse:collapse;font-size:9.5pt;width:100%"><tr>${['Date', 'Milestone', 'Owner', 'Status', 'Source'].map(h => `<th style="text-align:left;border-bottom:1pt solid #16233C;padding:3pt 5pt">${h}</th>`).join('')}</tr>${d.timeline.map(m => `<tr>${[m.date ? fmt(m.date) + (m.est ? ' (est.)' : '') : 'Not set', m.label, m.owner, m.status === 'late' ? 'Late' : m.status === 'done' ? 'Done' : m.status === 'open' ? 'Open' : 'Planned', m.source].map(v => `<td style="border-bottom:0.5pt solid #D8D4CC;padding:3pt 5pt;vertical-align:top">${esc(v)}</td>`).join('')}</tr>`).join('')}</table>` : ''}
${d.sections.map(s => `<h2>${esc(s.h)}</h2>${block(bodies[s.key] ?? s.body)}`).join('')}</body></html>`;
}
const b64 = (s: string) => { const bytes = new TextEncoder().encode(s); let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); }); return btoa(bin); };

/**
 * A document drafted from the project record (CM Impact Assessment, transition plan). The owner edits each section, then downloads
 * it or files it on the project. Filing never closes a criterion or commits anything: the owner still does that.
 */
export function DraftPanel({ kind, esh, canSave, me, onClose, onSaved }: { kind: DraftKind; esh: string; canSave: boolean; me: string; onClose: () => void; onSaved: (msg: string) => void }) {
  const K = KINDS[kind];
  const { data: d, error } = useAsync(() => api<Draft>(`/projects/${esh}/drafts/${kind}`), [esh, kind]);
  const [bodies, setBodies] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (d) setBodies(Object.fromEntries(d.sections.map(s => [s.key, s.body]))); }, [d]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);

  const fileName = `${K.file} - ${esh}.doc`;
  const download = () => {
    if (!d) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toWordHtml(d, bodies, me, K.banner)], { type: 'application/msword' }));
    a.download = fileName; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const save = async () => {
    if (!d) return;
    setBusy(true); setErr(null);
    try {
      await api(`/projects/${esh}/documents`, { method: 'POST', body: { doc_type: K.docType, title: K.docTitle, file_name: fileName, mime: 'application/msword', data: b64(toWordHtml(d, bodies, me, K.banner)) } });
      onSaved(K.saved);
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };

  return (
    <div className="dr-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dr" role="dialog" aria-label={`Draft: ${K.name}`}>
        <div className="dr-h">
          <div>
            <div className="dr-k">DRAFT FROM THE RECORD</div>
            <b>{d?.title ?? K.name}</b>
            {d && <span>{d.note}</span>}
          </div>
          <button className="as-x" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="dr-body">
          <ErrorBox msg={error} />
          {!d && !error && <Loading />}
          {d && d.gaps.length > 0 && (
            <div className="dr-gaps"><b>The record is missing {d.gaps.length === 1 ? 'one thing' : `${d.gaps.length} things`} that would make this draft complete:</b>
              <ul>{d.gaps.map(g => <li key={g}>{g}</li>)}</ul></div>
          )}
          {d?.timeline && d.timeline.length > 0 && <RoadmapChart ms={d.timeline} asOf={d.asOf ?? d.assembledAt.slice(0, 10)} />}
          {d && d.gaps.length === 0 && <div className="dr-ok">The record has what this template needs. Review each section, then complete the owner’s section.</div>}
          {d?.sections.map(s => (
            <div key={s.key} className={'dr-sec ' + STATUS[s.status].cls}>
              <div className="dr-sh"><b>{s.h}</b><span className="dr-st">{s.status === 'owner' ? d.ownerLabel ?? STATUS.owner.l : STATUS[s.status].l}</span></div>
              {s.sources.length > 0 && <div className="dr-src">{s.sources.map(x => <span key={x}>{x}</span>)}</div>}
              <textarea value={bodies[s.key] ?? ''} onChange={e => setBodies({ ...bodies, [s.key]: e.target.value })}
                rows={Math.min(14, Math.max(3, (bodies[s.key] ?? '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 95)), 0) + 1))} aria-label={s.h} />
            </div>
          ))}
        </div>
        <div className="dr-f">
          {err && <span className="dr-err">{err}</span>}
          <span className="muted">Assembled locally from the record; nothing leaves this machine.</span>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={download} disabled={!d}>Download as Word</button>
          {canSave && <button className="btn" onClick={save} disabled={!d || busy}>{busy ? 'Filing…' : 'File on the project'}</button>}
        </div>
      </div>
    </div>
  );
}
