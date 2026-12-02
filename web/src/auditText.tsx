import type { ReactNode } from 'react';
import type { Meta } from './App';
import { PH_SHORT, STATUS, VP, d10, money } from './ui';

const PATH_L: Record<string, string> = { A_WCF: 'Path A — WCF', B_POM: 'Path B — POM' };
const FIELD_L: Record<string, string> = {
  description: 'Description', status_code: 'Status', pop_start: 'PoP start', pop_end: 'PoP end', transition_phase: 'Transition phase',
  transition_type: 'Transition type', environment: 'Environment', charter: 'Charter', okrs: 'OKRs',
};
const val = (k: string, v: unknown) => (v == null || v === '' ? '—' : k === 'status_code' ? `${v} · ${STATUS[String(v)] ?? ''}` : String(v).slice(0, 10).match(/^\d{4}-\d{2}-\d{2}$/) ? d10(String(v).slice(0, 10)) : String(v));

/** Turns an audit_event row into a readable headline + detail line. Anything without its own wording falls back to its fields in plain words. */
export function auditText(a: any, meta: Meta): { head: ReactNode; detail?: ReactNode } {
  const x = a.after ?? {}, b = a.before ?? {};
  const crit = (gate: number, ord?: number, text?: string) => {
    const d = ord != null ? meta.criteria.find(c => c.gate === gate && c.ord === ord) : meta.criteria.find(c => c.gate === gate && c.text === text);
    return `${d ? d.ord + '. ' : ''}${d?.text ?? text ?? 'criterion'}`;
  };
  switch (a.action) {
    case 'CRITERION':
      return { head: <>Gate {x.gate} · {crit(x.gate, x.ord, x.criterion)} → <b>{x.status}</b>{b.status && b.status !== x.status ? <span className="muted"> (was {b.status})</span> : null}</>,
        detail: x.evidence ? <>{x.status === 'WAIVED' ? 'Reason' : 'Evidence'}: {x.evidence}</> : undefined };
    case 'GATE_DECISION':
      return { head: <>Gate {x.gate} decision: <b>{x.outcome}</b>{x.esf_phase != null && x.outcome === 'PASS' ? <> → {PH_SHORT[x.esf_phase]}</> : null}</>, detail: x.rationale };
    case 'ESF_TRIAGE':
      return { head: <>ESF phase confirmed: <b>{PH_SHORT[x.phase]} · {x.status}</b>{b.esf_phase != null ? <span className="muted"> (suggested {PH_SHORT[b.esf_phase]} · {b.esf_status})</span> : null}</>, detail: x.note };
    case 'FUNDING_ADD':
      return { head: <>Funding line added: <b>{money(x.amount)}</b> FY{String(x.fy).slice(2)} {x.appropriation}</>, detail: <>Source: {x.source}{x.pop_end ? ` · PoP end ${d10(String(x.pop_end).slice(0, 10))}` : ''}</> };
    case 'VALUE_CASE_ADD':
      return { head: <>Value case added: <b>{VP[x.path]?.l ?? x.path}</b>{x.annual_value ? ` · ${money(x.annual_value)}/yr` : ''}</>, detail: x.metric };
    case 'PATHWAY_DECLARE':
      return { head: <>Transition pathway declared: <b>{PATH_L[x.path] ?? x.path}</b></>, detail: x.mechanism };
    case 'PATHWAY_ADVANCE':
      return { head: <>Transition pathway {b.status ?? ''} → <b>{x.status}</b></> };
    case 'EDIT':
      return { head: <>Data-call fields updated</>, detail: Object.keys(x).map(k => `${FIELD_L[k] ?? k}: ${val(k, b[k])} → ${val(k, x[k])}`).join(' · ') };
    case 'IMPORT':
      return { head: <>Workbook imported: <b>{x.projects}</b> projects</> };
    case 'DOCUMENT_ADD':
      return { head: <>Document filed: <b>{x.title ?? x.file_name}</b></>, detail: [doc(x.doc_type), x.file_name, x.size ? kb(x.size) : null].filter(Boolean).join(' · ') };
    case 'DOCUMENT_REMOVE':
      return { head: <>Document removed: <b>{b.title ?? 'untitled'}</b></>, detail: doc(b.doc_type) || undefined };
    case 'LINK':
      return { head: <>Marked as <b>{KIND_L[x.kind] ?? x.kind}</b> with {x.with}{b.kind && b.kind !== x.kind ? <span className="muted"> (was {KIND_L[b.kind] ?? b.kind})</span> : null}</>, detail: x.note };
    case 'UNLINK':
      return { head: <>Overlap judgement removed{b.kind ? <span className="muted"> (was {KIND_L[b.kind] ?? b.kind})</span> : null}</> };
    case 'CHANGE_SCREEN':
      return { head: <>Change-impact screen {a.before ? 'updated' : 'completed'}</>,
        detail: [x.works_differently && `works differently: ${YN(x.works_differently)}`, x.people_band && `people affected: ${BAND[x.people_band] ?? x.people_band}`, x.who].filter(Boolean).join(' · ') };
    case 'J1_EARLY_LOOK':
      return { head: <>J1 early look: <b>{J1_READ[x.j1_read] ?? x.j1_read}</b></>, detail: x.j1_note };
    case 'COST_TO_COMPLETE':
      return { head: <>Cost to complete: <b>{x.cost_to_complete != null ? money(x.cost_to_complete) : '—'}</b>{b.cost_to_complete != null ? <span className="muted"> (was {money(b.cost_to_complete)})</span> : null}</> };
    case 'PATHWAY_DETAIL':
      return { head: <>Transition pathway details updated</>, detail: [x.funding_line && `funding line: ${x.funding_line}`, x.pom_fy && `POM FY${String(x.pom_fy).slice(2)}`].filter(Boolean).join(' · ') || undefined };
    case 'BENEFIT_REPORT':
      return { head: <>Benefit reported for {mon(x.period)}: <b>{money(x.realized)}</b>{x.planned ? <span className="muted"> of {money(x.planned)} planned</span> : null}</>, detail: x.method === 'SYSTEM' ? 'From system data' : x.method === 'SPONSOR' ? 'Sponsor estimate' : undefined };
    case 'BENEFIT_VALIDATE':
      return { head: <>J8 validated the benefit for {mon(x.period)}</> };
    case 'REALIZATION_REVIEW':
      return { head: <>{x.months}-month realization review held: <b>{OUTCOME_L[x.outcome] ?? x.outcome}</b></>, detail: x.actions ? `${x.actions} action${x.actions === 1 ? '' : 's'} assigned` : undefined };
    case 'REALIZATION_ACTION_DONE':
      return { head: <>Review action done</>, detail: x.action };
    case 'DATACALL_APPLY':
      return { head: <>Data-call update applied</>, detail: Object.keys(x).map(k => `${FIELD_L[k] ?? k}: ${val(k, b[k])} → ${val(k, x[k])}`).join(' · ') };
    case 'ADOPT_LANE':
      return { head: <>Adopt lane requested: <b>{meta.adoptBasis?.[x.basis] ?? x.basis}</b></>, detail: [x.basis_note, x.pilot_months && `pilot time box ${x.pilot_months} months`].filter(Boolean).join(' · ') || undefined };
    case 'ADOPT_LANE_WITHDRAW':
      return { head: <>Adopt-lane request withdrawn; back on the standard path</> };
    case 'OUTSIDE_CUSTOMER':
      return { head: <>Outside customer recorded: <b>{x.customer}</b></>, detail: x.instrument };
    case 'OUTSIDE_CUSTOMER_REMOVE':
      return { head: <>Outside customer removed</> };
  }
  // anything without its own wording: the action and its fields in plain words, never raw JSON
  return { head: <>{sentence(a.action)}</>, detail: Object.keys(x).length ? Object.entries(x).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => `${sentence(k)}: ${val(k, v)}`).join(' · ') : undefined };

  function doc(t?: string) { return t ? (meta as any).docTypes?.[t]?.l ?? sentence(t) : ''; }
}

const KIND_L: Record<string, string> = { FOLLOW_ON: 'a follow-on', DUPLICATE: 'a duplicate', RELATED: 'related', PLANNED: 'planned together', NOT_RELATED: 'not related' };
const BAND: Record<string, string> = { UNDER_10: 'under 10', '10_99': '10–99', '100_999': '100–999', '1000_PLUS': '1,000 or more', UNKNOWN: 'not known' };
const J1_READ: Record<string, string> = { NONE: 'no J1 action needed', MONITOR: 'monitor', ENGAGE: 'engage early' };
const OUTCOME_L: Record<string, string> = { ON_TRACK: 'on track', CORRECTIVE_ACTION: 'corrective action', REBASELINE: 'rebaseline', CLOSE_TRACKING: 'close tracking' };
const YN = (v: string) => ({ YES: 'yes', NO: 'no', UNSURE: 'unsure' } as Record<string, string>)[v] ?? v;
const kb = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const mon = (p?: string) => (p ? new Date(String(p).slice(0, 7) + '-15T00:00:00Z').toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
/** "DOCUMENT_ADD" or "doc_type" → "Document add" / "Doc type": a readable last resort for anything without its own wording. */
const sentence = (s: string) => { const t = String(s).replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
