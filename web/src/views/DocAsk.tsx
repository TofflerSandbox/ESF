import { useRef, useState } from 'react';
import { api } from '../api';
import { Card } from '../ui';

type Part = { text: string; source: { label: string; kind: string; tab: string; docId?: number; synthetic: boolean } };
type Turn = { q: string; a?: { parts: Part[]; lead: string | null; scope: string; synthetic: boolean }; err?: string };

const KIND_L: Record<string, string> = { doc: 'Document', file: 'Document text', record: 'Record', criterion: 'Scorecard', gate: 'Gate decision' };
const STARTERS = ['What is this project about?', 'What documents are filed?', 'What is still needed for the next gate?', 'Who is involved?'];

/** Ask about one project: answered on this machine from its documents and record, every line with its source. */
export function DocAsk({ esh, docs, onTab }: { esh: string; docs: number; onTab: (t: string) => void }) {
  const [q, setQ] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const ask = async (text: string) => {
    const t = text.trim();
    if (t.length < 2 || busy) return;
    setQ(''); setBusy(true);
    setTurns(ts => [...ts, { q: t }]);
    try {
      const a = await api<any>(`/projects/${esh}/ask`, { method: 'POST', body: { q: t } });
      setTurns(ts => ts.map((x, i) => (i === ts.length - 1 ? { ...x, a } : x)));
    } catch (e: any) {
      setTurns(ts => ts.map((x, i) => (i === ts.length - 1 ? { ...x, err: e.message } : x)));
    } finally {
      setBusy(false);
      setTimeout(() => end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 30);
    }
  };
  const last = turns[turns.length - 1]?.a;

  return (
    <Card title="Ask about this project" right={<span className="fine" title="Answers come from this project's documents and record. Nothing is sent outside the Hub.">Runs in the Hub · {docs} document{docs === 1 ? '' : 's'}</span>}>
      {turns.length === 0 && <div className="da-intro">Ask a question to get up to speed quickly. Answers quote this project’s documents and record, and every line shows where it came from.</div>}
      <div className="da-thread" aria-live="polite">
        {turns.map((t, i) => (
          <div key={i} className="da-turn">
            <div className="da-q">{t.q}</div>
            {!t.a && !t.err && <div className="da-a muted">Reading the documents…</div>}
            {t.err && <div className="da-a err">{t.err}</div>}
            {t.a && <div className="da-a">
              {t.a.lead && <p className="da-lead">{t.a.lead}</p>}
              {t.a.parts.map((p, k) => (
                <div key={k} className="da-part">
                  <p>{p.text}</p>
                  <button className="da-src" onClick={() => onTab(p.source.tab)} title={`Open the ${p.source.tab} tab`}>
                    <i>{KIND_L[p.source.kind] ?? 'Source'}</i>{p.source.label}{p.source.synthetic && <em>demo data</em>} →
                  </button>
                </div>
              ))}
            </div>}
          </div>
        ))}
        <div ref={end} />
      </div>
      {last && <div className="da-scope">{last.scope}</div>}
      <div className="da-chips">
        {(turns.length ? STARTERS.filter(s => !turns.some(t => t.q === s)).slice(0, 3) : STARTERS).map(s => <button key={s} className="chip" onClick={() => ask(s)} disabled={busy}>{s}</button>)}
      </div>
      <form className="da-form" onSubmit={e => { e.preventDefault(); ask(q); }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Ask about the documents, gates, people or transition…" aria-label="Question about this project" maxLength={500} />
        <button className="btn sm" disabled={busy || q.trim().length < 2}>Ask</button>
        {turns.length > 0 && <button type="button" className="link" onClick={() => setTurns([])}>Clear</button>}
      </form>
    </Card>
  );
}
