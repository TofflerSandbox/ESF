import { useState } from 'react';
import { api } from '../api';
import { useMeta } from '../App';
import { useSort } from '../sort';
import { Card, ErrorBox, Help, Loading, PH_COL, Syn, d10, go, useAsync } from '../ui';

const kb = (n: number | null) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
export const fileUrl = (id: number) => `/api/documents/${id}/file`;

/** Document categories: one color each, text always printed so color is never the only cue. */
export const DOC_TAG: Record<string, { l: string; c: string; bg: string }> = {
  PROGRAMMATIC: { l: 'Programmatic', c: '#7A5600', bg: '#F7EDD3' },
  TECHNICAL: { l: 'Technical', c: '#1D5592', bg: '#E2EDF9' },
  FINANCIAL: { l: 'Financial', c: '#1B6646', bg: '#DFF1E7' },
  HUMAN_CAPITAL: { l: 'Human capital', c: '#66379C', bg: '#EFE6FA' },
  CONTRACTING: { l: 'Contracting', c: '#0D6A6A', bg: '#DDF1F0' },
};
export const DocTags = ({ tags }: { tags?: string[] }) => (
  <>{(tags ?? []).map(t => DOC_TAG[t] && <span key={t} className="dtag" style={{ color: DOC_TAG[t].c, background: DOC_TAG[t].bg }}>{DOC_TAG[t].l}</span>)}</>
);

/** Documents & evidence: the documents each gate requires, filed against the criterion they close. */
export function Documents() {
  const { data: d, error } = useAsync(() => api('/documents'), []);
  const [type, setType] = useState<string | null>(null);
  const [gate, setGate] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const rows = (d?.rows ?? []).filter((r: any) => (!type || r.doc_type === type) && (gate == null || d.docTypes[r.doc_type]?.gate === gate)
    && (!tag || (d.docTypes[r.doc_type]?.tags ?? []).includes(tag))
    && (!q || `${r.title} ${r.esh_id} ${r.project_title} ${r.file_name ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const { sorted, Th } = useSort<any>(rows, { key: 'uploaded_at', dir: -1 }, { uploaded_at: r => new Date(r.uploaded_at).getTime(), doc_type: r => d?.docTypes[r.doc_type]?.l });
  if (error) return <ErrorBox msg={error} />;
  if (!d) return <Loading />;
  const shown = all || q ? sorted : sorted.slice(0, 50);
  const typeMax = Math.max(...d.types.map((t: any) => t.n), 1);

  return (
    <div className="home">
      <div className="vhead">
        <div><h2 className="vt">Documents &amp; evidence</h2>
          <div className="vsub">The documents the gates require — LOI, TRA, S&T report, PRR, J8 ROI certification, the Gate 3 commitment, ATO, owner acceptance — each filed against the criterion it closes. Upload from any project's page.</div></div>
      </div>

      <div className="hk-grid">
        <div className="hk"><span className="hk-l">Documents on file</span><span className="hk-v">{d.rows.length.toLocaleString()}</span><span className="hk-s">{d.rows.filter((r: any) => r.has_file).length} with an uploaded file</span></div>
        {d.completeness.filter((c: any) => c.passed > 0).slice(1, 5).map((c: any) => (
          <div key={c.gate} className={'hk click' + (gate === c.gate ? ' sel' : '')} onClick={() => setGate(gate === c.gate ? null : c.gate)}>
            <span className="hk-l">Gate {c.gate} files complete</span><span className="hk-v" style={{ color: (c.pct ?? 0) >= 80 ? 'var(--spon)' : (c.pct ?? 0) >= 50 ? 'var(--goldD)' : 'var(--red)' }}>{c.pct}%</span>
            <span className="hk-s">{c.complete} of {c.passed} projects that passed have every required document</span></div>
        ))}
      </div>
      <div className="fine dm">Document records in this demo are synthetic (no file attached; opening one shows a placeholder). Files you upload are stored locally.</div>

      <div className="grid2">
        <Card title={<>Required documents by gate <Help title="Required documents">Each gate's criteria call for documents: the LOI at Gate 0, the TRA and S&T report at Gate 1, PRR minutes and the J8 ROI certification at Gate 2, the SES-signed funding commitment and ATO at Gate 3, and owner acceptance, closeout and lessons learned at Gate 4. A file is complete when every required document is on file for a project that passed that gate. Waived criteria need no document.</Help></>} pad={false}>
          {d.completeness.map((c: any) => (
            <div key={c.gate} className="req-g">
              <div className="req-h" style={{ borderLeftColor: PH_COL[c.gate] }}><b>{c.name}</b><span className="sub">{c.complete}/{c.passed} complete</span></div>
              {c.required.map((r: any) => (
                <div key={r.key} className="obar click" onClick={() => setType(type === r.key ? null : r.key)}>
                  <span className="on wide">{r.label}</span>
                  <span className="track"><span style={{ width: `${r.due ? 100 * r.have / r.due : 0}%`, background: r.due && r.have / r.due >= 0.8 ? '#2F7D5C' : '#C9A961' }} /></span>
                  <span className="ov" style={{ width: 70 }}>{r.have}<small className="muted">/{r.due}</small></span>
                </div>
              ))}
            </div>
          ))}
        </Card>
        <Card title="Missing from passed gates" pad={false} right={<span className="hint">projects that passed without every required document</span>}>
          <div className="mini-list" style={{ maxHeight: 520, overflowY: 'auto', margin: 0 }}>
            {d.completeness.flatMap((c: any) => c.missing.map((m: any) => ({ ...m, gate: c.gate }))).slice(0, 60).map((m: any) => (
              <div key={m.esh_id + m.gate} className="alert-row" onClick={() => go('#/p/' + m.esh_id)}>
                <span className="tag" style={{ color: '#fff', background: PH_COL[m.gate] }}>G{m.gate}</span>
                <span><b>{m.title}</b><br /><span className="sub">Missing: {m.missing.join(', ')}</span></span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card title="Library" pad={false} right={<span className="tabs">
        <input type="search" placeholder="Search title, project, file…" value={q} onChange={e => setQ(e.target.value)} style={{ width: 220 }} />
        <select value={type ?? ''} onChange={e => setType(e.target.value || null)}><option value="">All types</option>{d.types.filter((t: any) => t.n > 0).map((t: any) => <option key={t.key} value={t.key}>{t.label} ({t.n})</option>)}</select>
        <select value={tag ?? ''} onChange={e => setTag(e.target.value || null)} aria-label="Category"><option value="">All categories</option>{Object.entries(DOC_TAG).map(([k, v]) => <option key={k} value={k}>{v.l}</option>)}</select>
        {(type || gate != null || q || tag) && <button onClick={() => { setType(null); setGate(null); setQ(''); setTag(null); }}>Clear</button>}
        <span className="hint">{sorted.length.toLocaleString()} documents</span></span>}>
        <div style={{ overflowX: 'auto' }}>
          <table className="list flat rows">
            <thead><tr><Th k="title">Document</Th><Th k="doc_type">Type</Th><Th k="project_title">Project</Th><Th k="gate">Criterion</Th><Th k="uploaded_by">Filed by</Th><Th k="uploaded_at">Date</Th><Th k="size" num>Size</Th></tr></thead>
            <tbody>{shown.map((r: any) => (
              <tr key={r.id} onClick={() => window.open(fileUrl(r.id), '_blank')}>
                <td className="ttl">{r.title}<div className="sub mono">{r.file_name}{r.synthetic && <> <Syn /></>}</div></td>
                <td className="sm">{d.docTypes[r.doc_type]?.l ?? r.doc_type}<div><DocTags tags={d.docTypes[r.doc_type]?.tags} /></div></td>
                <td className="sm"><a href={'#/p/' + r.esh_id} onClick={e => e.stopPropagation()}>{r.project_title}</a></td>
                <td className="sm">{r.gate != null ? `G${r.gate} · #${r.ord}` : '—'}</td>
                <td className="sm">{r.uploaded_by}</td>
                <td className="mono sm nowrap">{d10(r.uploaded_at)}</td>
                <td className="num mono sm">{kb(r.size)}</td>
              </tr>
            ))}</tbody>
          </table>
          {!q && sorted.length > 50 && <div style={{ padding: '10px 16px' }}><button className="link" onClick={() => setAll(!all)}>{all ? 'Show the latest 50' : `Show all ${sorted.length.toLocaleString()}`}</button></div>}
        </div>
      </Card>
      <div className="lbl" style={{ marginTop: 12 }}>Documents by type</div>
      <div className="obars">{d.types.filter((t: any) => t.n > 0).sort((a: any, b: any) => b.n - a.n).map((t: any) => (
        <div key={t.key} className="obar click" onClick={() => setType(type === t.key ? null : t.key)}><span className="on wide">{t.label}</span>
          <span className="track"><span style={{ width: `${100 * t.n / typeMax}%`, background: t.gate != null ? PH_COL[t.gate] : '#8A8378' }} /></span><span className="ov">{t.n}</span></div>
      ))}</div>
    </div>
  );
}

const GATE_L = ['Intake', 'Phase I exit', 'Phase II exit', 'Commitment gate', 'Handoff'];

/** One filed document. */
function DocRow({ x, label, tags }: { x: any; label?: string; tags?: string[] }) {
  return (
    <div className="pd-doc">
      {label && <div className="pd-type">{label} <DocTags tags={tags} /></div>}
      <div><a href={fileUrl(x.id)} target="_blank" rel="noreferrer"><b>{x.title}</b></a> {x.synthetic && <Syn />}</div>
      <div className="mono sub">{x.file_name} · {kb(x.size)} · {x.uploaded_by} · {d10(x.uploaded_at)}</div>
    </div>
  );
}

/** The documents card on a project record, with upload. Organized by gate, in process order: each gate lists the documents
    its criteria call for, filed or not, so what is missing is as visible as what is on file. */
export function ProjectDocuments({ r, onChange }: { r: any; onChange: (t: string, ok?: boolean) => void }) {
  const meta = useMeta();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState('LOI');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'gate' | 'date'>('gate');
  const [shut, setShut] = useState<Set<number> | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const types: Record<string, { l: string; gate: number | null; crit: [number, number][]; tags: string[] }> = meta.docTypes ?? {};
  const hasTag = (k: string) => !tag || (types[k]?.tags ?? []).includes(tag);
  // an office seat (J6, J7, J8, OGC) files only its own result types
  const officeTypes: string[] = r.officeDocs ?? [];
  const canUpload = r.canEdit || r.canJ1 || officeTypes.length > 0;
  const pickable = Object.entries(types).filter(([k]) => r.canEdit || r.canJ1 || officeTypes.includes(k));
  const p = r.project;
  const atScale = p.esf_status === 'AT_SCALE' || (p.esf_phase ?? 0) >= 5;
  const cur = atScale ? 5 : Math.min(p.esf_phase ?? 0, 4);
  const stateOf = (g: number) => (g < cur ? 'passed' : g === cur ? 'current' : 'upcoming');
  // upcoming gates start folded; passed and current gates start open
  const folded = shut ?? new Set([0, 1, 2, 3, 4].filter(g => stateOf(g) === 'upcoming'));
  const toggle = (g: number) => { const n = new Set(folded); n.has(g) ? n.delete(g) : n.add(g); setShut(n); };
  const critOf = (k: string) => { const c = types[k]?.crit?.[0]; return c ? r.criteria.find((x: any) => x.gate === c[0] && x.ord === c[1]) : null; };
  const startUpload = (k: string) => { setType(k); setOpen(true); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const byType = (k: string) => r.documents.filter((x: any) => x.doc_type === k);
  const gates = [0, 1, 2, 3, 4].map(g => {
    const keys = Object.keys(types).filter(k => types[k].gate === g && hasTag(k));
    const slots = keys.map(k => ({ k, docs: byType(k), crit: critOf(k) }));
    const needed = slots.filter(s => s.crit?.status !== 'WAIVED');
    return { g, slots, have: needed.filter(s => s.docs.length).length, need: needed.length };
  }).filter(x => x.slots.length);
  const other = r.documents.filter((x: any) => types[x.doc_type]?.gate == null && hasTag(x.doc_type));
  const dated = r.documents.filter((x: any) => hasTag(x.doc_type));
  // documents on file per category, for the filter chips
  const tagCount = (t: string) => r.documents.filter((x: any) => (types[x.doc_type]?.tags ?? []).includes(t)).length;
  const upload = async () => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { onChange('Files are limited to 10 MB', false); return; }
    setBusy(true);
    try {
      const data = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] ?? ''); fr.onerror = rej; fr.readAsDataURL(file); });
      await api(`/projects/${r.project.esh_id}/documents`, { method: 'POST', body: { doc_type: type, title: title || file.name, file_name: file.name, mime: file.type || 'application/octet-stream', data } });
      setOpen(false); setTitle(''); setFile(null); onChange('Document uploaded');
    } catch (e: any) { onChange(e.message, false); } finally { setBusy(false); }
  };
  return (
    <Card title={`Documents (${r.documents.length})`} right={<span className="pd-right">
      <span className="ob-toggle" role="group" aria-label="Organize documents">
        <button aria-pressed={view === 'gate'} className={view === 'gate' ? 'on' : ''} onClick={() => setView('gate')}>By gate</button>
        <button aria-pressed={view === 'date'} className={view === 'date' ? 'on' : ''} onClick={() => setView('date')}>By date</button>
      </span>
      {canUpload && <button className="link" onClick={() => { if (!pickable.some(([k]) => k === type)) setType(pickable[0]?.[0] ?? 'OTHER'); setOpen(!open); }}>{open ? 'cancel' : '+ upload'}</button>}</span>}>
      {open && (
        <div className="form" style={{ marginBottom: 10 }}>
          <select value={type} onChange={e => setType(e.target.value)}>{pickable.map(([k, v]: any) => <option key={k} value={k}>{v.l}</option>)}</select>
          <input placeholder="Title (defaults to the file name)" value={title} onChange={e => setTitle(e.target.value)} />
          <input type="file" onChange={e => setFile(e.target.files?.[0] ?? null)} />
          <div><button className="btn sm" disabled={!file || busy} onClick={upload}>{busy ? 'Uploading…' : 'Upload'}</button></div>
          <div className="note">Up to 10 MB. The document is filed against the gate criterion for its type and recorded in the audit log.</div>
        </div>
      )}
      <div className="pd-tags" role="group" aria-label="Show documents by category">
        <button aria-pressed={!tag} className={'pd-tf' + (!tag ? ' on' : '')} onClick={() => setTag(null)}>All <span>{r.documents.length}</span></button>
        {Object.entries(DOC_TAG).map(([k, v]) => (
          <button key={k} aria-pressed={tag === k} className={'pd-tf' + (tag === k ? ' on' : '')} onClick={() => setTag(tag === k ? null : k)}
            style={{ color: v.c, background: tag === k ? v.bg : '#fff', borderColor: tag === k ? v.c : v.bg }}>
            <i style={{ background: v.c }} aria-hidden="true" />{v.l} <span>{tagCount(k)}</span></button>
        ))}
      </div>
      {view === 'date' ? (<>
        {dated.length === 0 && <div className="note">{tag ? `No ${DOC_TAG[tag].l.toLowerCase()} documents on file.` : 'No documents on file.'}</div>}
        <div className="pd-flat">{dated.map((x: any) => <DocRow key={x.id} x={x} tags={types[x.doc_type]?.tags} label={`${types[x.doc_type]?.l ?? x.doc_type}${types[x.doc_type]?.gate != null ? ` · Gate ${types[x.doc_type].gate}` : ''}`} />)}</div>
      </>) : (
        <div className="pd-gates">
          {gates.map(({ g, slots, have, need }) => {
            const st = stateOf(g), isOpen = !folded.has(g), done = have === need;
            return (
              <section key={g} className={'pd-g ' + st}>
                <button className="pd-gh" aria-expanded={isOpen} onClick={() => toggle(g)}>
                  <span className="pd-car" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                  <b>Gate {g}</b><span className="pd-gl">{GATE_L[g]}</span>
                  <span className={'pd-st ' + st}>{st === 'passed' ? 'Passed' : st === 'current' ? 'Current gate' : 'Upcoming'}</span>
                  <span className={'pd-cnt' + (st !== 'upcoming' && !done ? ' short' : '')}>{have} of {need} required on file</span>
                </button>
                {isOpen && <div className="pd-slots">{slots.map(s => (
                  <div key={s.k} className="pd-slot">
                    <div className="pd-type">{types[s.k].l}{s.crit && <span className="muted"> · criterion {g}.{s.crit.ord}</span>} <DocTags tags={types[s.k].tags} /></div>
                    {s.docs.length ? s.docs.map((x: any) => <DocRow key={x.id} x={x} />)
                      : s.crit?.status === 'WAIVED' ? <div className="pd-empty waived">Criterion waived · no document needed</div>
                      : <div className={'pd-empty ' + st}>
                          {st === 'passed' ? 'Not on file: the gate passed without it' : st === 'current' ? 'Due for this gate' : `Due at Gate ${g}`}
                          {canUpload && st !== 'upcoming' && pickable.some(([k]) => k === s.k) && <button className="link" onClick={() => startUpload(s.k)}>upload</button>}
                        </div>}
                  </div>
                ))}</div>}
              </section>
            );
          })}
          {other.length > 0 && (
            <section className="pd-g passed">
              <div className="pd-gh static"><b>Other documents</b><span className="pd-cnt">{other.length}</span></div>
              <div className="pd-slots">{other.map((x: any) => <DocRow key={x.id} x={x} tags={types[x.doc_type]?.tags} label={types[x.doc_type]?.l ?? x.doc_type} />)}</div>
            </section>
          )}
        </div>
      )}
    </Card>
  );
}
