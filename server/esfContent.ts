import { FORUM } from './config.js';
/* Reference content for the Enterprise Scaling Framework:
   the Stakeholder Obligation Matrix and the 11 Senior Leader Decisions. */

export type Code = 'K' | 'R' | 'O' | 'O*' | '—';
/** Who owes what at each gate. cells index: Gate 0..4, then Stage 5 annual review.
    `crit` maps a gate to the Hub's gate criteria (by ord) that evidence the obligation, so it can be tracked per project.
    `decides` = the obligation is met by recording the gate decision itself. */
/** `post`: a Hub proposal for the actor's obligation after Gate 4 (Stage 5), tracked from realization data (`postTrack`) instead of the ESF's Stage 5 cell. */
export type PostTrack = 'REVIEWS' | 'RD_ACTIONS' | 'REPORTING' | 'J8_VALIDATE' | 'ADOPTION';
export const MATRIX: { key: string; actor: string; cells: [Code, string][]; crit?: Record<number, number[]>; decides?: boolean; hub?: boolean; post?: [Code, string]; postTrack?: PostTrack }[] = [
  { key: 'J68_DIR', actor: 'J68 Director', decides: true, postTrack: 'REVIEWS',
    post: ['R', 'Hub proposal: J68 co-chairs each realization review with the operational owner at 6, 12 and 24 months after transition. R&D stays engaged until the value is proven.'], cells: [
    ['K', 'J68 Director must personally approve Gate 0 passage and sign the co-sponsor LOI acceptance.'],
    ['K', 'J68 Director chairs Gate 1 review and makes advance/project exit decision based on TRA findings.'],
    ['K', 'J68 Director must certify ROI model and confirm financial path before Gate 2 passage.'],
    ['K', 'J68 Director must co-sign Gate 3 commitment document alongside functional directorate SES. Should not be delegated.'],
    ['R', 'J68 Director confirms J68 has zero remaining obligations and formally closes the portfolio entry.'],
    ['—', 'J68 is fully closed out at Stage 5. No ongoing role.']] },
  { key: 'PM', actor: 'J68 Project Manager', postTrack: 'RD_ACTIONS',
    post: ['R', 'Hub proposal: R&D owns the corrective actions assigned to it at realization reviews (fixes, retraining material, follow-on scoping) until the owner closes tracking.'], crit: { 0: [2, 3, 4, 5], 1: [4], 2: [1, 3], 3: [2], 4: [5] }, cells: [
    ['R', 'PM owns Gate 0 package: problem statement, co-sponsor LOI, value path declaration, ROM estimate.'],
    ['R', 'PM manages TRA coordination, site visits, and Final S&T Report. Accountable for all Phase I deliverables.'],
    ['R', 'PM owns all SE milestone reviews, ROI quantification, and financial path documentation through PRR.'],
    ['R', 'PM prepares Gate 3 commitment package and coordinates all signatories. Accountable for PPBE calendar alignment.'],
    ['R', 'PM delivers technical handoff package, completes lessons learned, and confirms J68 obligation closeout.'],
    ['—', 'PM role ends at Gate 4. No Stage 5 obligations.']] },
  { key: 'COSPONSOR', actor: 'Functional Co-Sponsor (SES)', postTrack: 'REPORTING',
    post: ['K', 'Hub proposal: the operational owner reports benefit monthly against the Gate 4 baseline (not annually against Gate 0), and hosts the realization reviews.'], crit: { 0: [1], 1: [5], 2: [4], 3: [1], 4: [1, 3, 4] }, cells: [
    ['K', 'SES must sign LOI — not delegate it. Verbal support is insufficient. LOI commits them to monthly engagement and eventual value path commitment.'],
    ['R', 'Co-sponsor facilitates vendor site visit, provides operational input to CONOPS review, and attends Gate 1 review.'],
    ['R', 'Co-sponsor must reaffirm commitment at Gate 2 and declare which financial path (A or B) they intend to pursue.'],
    ['K', 'The most critical co-sponsor obligation: sign the funding commitment document. Path A = AOB inclusion. Path B = POM submission. No signature = no Gate 3 passage.'],
    ['R', 'Co-sponsor formally accepts all program documentation and sustainment responsibility at Gate 4.'],
    ['R', 'Operational owner submits annual performance data to J68 portfolio knowledge base against Gate 0 value declaration.']] },
  { key: 'JHUAPL', actor: 'JHU-APL (Independent TRA)', crit: { 1: [1] }, cells: [
    ['—', 'JHU-APL is not engaged at Gate 0.'],
    ['K', 'JHU-APL conducts independent TRA covering all 5 components. Results are the primary Gate 1 evidence base.'],
    ['O', 'JHU-APL may conduct a follow-on assessment if Phase II scope changed significantly from Phase I. Not always required.'],
    ['—', 'JHU-APL role ends at Phase II unless specifically engaged for Phase III validation.'],
    ['—', 'Not applicable.'], ['—', 'Not applicable.']] },
  { key: 'J8', actor: 'J8 Finance / Resource Mgmt', postTrack: 'J8_VALIDATE',
    post: ['R', 'Hub proposal: J8 validates reported benefit each quarter, so realized ROI rests on checked numbers.'], crit: { 2: [2], 4: [3] }, cells: [
    ['—', 'J8 is not engaged at Gate 0.'],
    ['—', 'J8 is not a required participant at Gate 1.'],
    ['R', 'J8 Finance must certify the ROI quantification model before Gate 2 passage. This is an essential requirement — PM cannot self-certify.'],
    ['K', 'J8 must confirm Path A rate methodology OR validate Path B POM submission. Gate 3 cannot open without J8 Finance sign-off on the financial mechanism.'],
    ['R', 'J8 confirms WCF rate is active OR POM program line is in execution before Gate 4 closeout.'],
    ['O', 'J8 may participate in annual WCF rate reviews if the solution is Path A.']] },
  { key: 'J6', actor: 'J6 (IT / ATO)', crit: { 2: [5], 3: [3, 4] }, cells: [
    ['—', 'J6 is not required at Gate 0.'],
    ['O', 'J6 should be notified at Gate 1 so ATO planning can begin. Not required but strongly recommended given 12–18 month ATO timelines.'],
    ['R', 'J6 must produce an ATO plan and confirm DLA Cloud Sandbox integration feasibility before Gate 2. Late J6 engagement is the most common cause of Gate 3 failures.'],
    ['R', 'J6 sandbox/production mirror must be active before Gate 3 opens. ATO approval (or approved plan) required.'],
    ['R', 'J6 confirms production ATO is in place before Gate 4 closeout.'],
    ['O', 'J6 participates in annual cybersecurity reviews for the deployed solution.']] },
  { key: 'J7', actor: 'Contracting (J7)', crit: { 2: [5], 3: [5], 4: [2] }, cells: [
    ['—', 'Not required at Gate 0.'],
    ['R', 'J7 awards Phase I contract. Must confirm RDT&E color of money compliance.'],
    ['R', 'J7 awards Phase II contract and monitors SE milestone reviews from a contract performance perspective.'],
    ['R', 'J7 must confirm Phase III contracting strategy is consistent with the financial path (WCF service contract vs. procurement).'],
    ['R', 'J7 executes any final contract modifications for enterprise transition.'],
    ['—', 'Contract performance monitoring transfers to operational owner.']] },
  { key: 'J1', actor: 'J1 Human Capital (Hub addition)', hub: true, postTrack: 'ADOPTION',
    post: ['R', 'Hub proposal: J1 measures adoption at 30, 90 and 180 days after go-live, and owns workforce actions from realization reviews.'], crit: { 0: [6], 2: [6], 3: [6], 4: [6] }, cells: [
    ['R', 'J1 screens the staffing plan and the workforce the project will touch.'],
    ['—', 'Not required at Gate 1.'],
    ['R', 'J1 runs the Change Management Impact Assessment — the workforce readiness check.'],
    ['R', `J1 adds the change management statement to the ${FORUM} brief.`],
    ['R', 'J1 confirms the workforce has absorbed the change.'],
    ['—', 'Adoption is tracked on the Workforce & change page.']] },
  { key: 'DLA_DIR', actor: 'DLA Director / Deputy', cells: [
    ['—', 'Not required at Gate 0 unless the framework is Director-chartered — in which case the Director-level policy must specify any intake notification requirements.'],
    ['—', 'Not required.'],
    ['—', 'Not required, though high-value projects may be briefed at this stage.'],
    ['O*', 'If the co-sponsor declines to commit at Gate 3, only the Director level can compel commitment or formally authorize termination. This is a Senior Leader policy decision.'],
    ['—', 'Not required.'],
    ['O', 'Annual portfolio review to the Director is recommended but a Senior Leader policy decision.']] },
];

export type Decision = { ord: number; category: string; title: string; tags: string; severity: 'Critical' | 'High' | 'Medium'; body: string; options: { k: string; text: string }[]; stakes: string };
export const DECISIONS: Decision[] = [
  { ord: 1, category: 'Governance & Authority', title: 'Who has gate review authority — and can they veto a peer directorate?', tags: 'Governance · Authority · Binding decisions', severity: 'Critical',
    body: 'The framework requires a gate review body with genuine authority to stop projects at each gate. Can the J68 Director unilaterally terminate a project that a peer directorate wants to continue? Can J68 compel a directorate to accept co-ownership? Without clear authority architecture, gate reviews become advisory briefings — the current state the framework is designed to replace.',
    options: [{ k: 'A', text: 'Establish a formal J68 Portfolio Review Board chaired by the DLA Deputy Director, with SES representation from each functional directorate. Gate decisions are binding at the 2-star equivalent level.' },
      { k: 'B', text: 'J68 Director retains sole gate authority for Gates 0–2; a cross-directorate Senior Investment Review Board governs Gates 3–5 where funding commitments are required.' },
      { k: 'C', text: 'Gate reviews remain advisory; framework operates on consensus. Lowest friction but highest risk of pilot trap recurrence.' }],
    stakes: 'Without binding gate authority, the project exit mechanism is meaningless. Projects stall indefinitely rather than receive documented termination.' },
  { ord: 2, category: 'Governance & Authority', title: 'Does the DLA Director need to formally charter this framework?', tags: 'Authority · Policy · Charter', severity: 'Critical',
    body: "The framework's most powerful mechanisms require other directorates to do things they are not currently required to do — co-sponsor LOIs, mandatory Gate 3 commitment documents, binding project exit decisions. J68 cannot mandate this behavior unilaterally. A Director-level charter or policy memo is likely required to give the framework teeth across the enterprise.",
    options: [{ k: 'A', text: 'DLA Director issues a policy directive establishing this as the governing process for all J68-funded R&D projects, requiring directorate participation at each gate.' },
      { k: 'B', text: 'J68 implements for new projects only using existing authorities. Participation is voluntary but incentivized through preferential access to J68 funding.' },
      { k: 'C', text: 'Pilot the framework with 3–5 selected projects and build the evidence base before seeking Director-level charter in Year 2.' }],
    stakes: 'The enforceability of every co-sponsor commitment mechanism in the framework. Option B and C are lower risk but may produce a two-tier portfolio.' },
  { ord: 3, category: 'Governance & Authority', title: 'What legal standing do co-sponsor commitment documents have?', tags: 'Legal authority · Fiscal law · OGC review required', severity: 'High',
    body: 'Gate 3 requires a signed funding commitment from the operational directorate. The legal question is whether J68 can condition continued R&D funding on this commitment, and whether the commitment instrument has any legal standing. DLA OGC should review whether the co-sponsor LOI and Gate 3 commitment documents constitute enforceable instruments under fiscal law.',
    options: [{ k: 'A', text: 'DLA OGC reviews and approves a standard commitment instrument that creates a documented management obligation — not a legal contract, but a formal record informing future budget decisions.' },
      { k: 'B', text: 'Commitment letters are management documents only. Rely on leadership culture and portfolio transparency for accountability rather than legal instruments.' }],
    stakes: 'If a directorate can sign a Gate 3 commitment and walk away without consequence, the entire gate structure is undermined. This requires an OGC opinion before formal charter.' },
  { ord: 4, category: 'Financial Policy & Resource Decisions', title: 'Who has authority to establish a new WCF stabilized rate for a scaled J68 solution?', tags: 'WCF · Rate-setting · J8 Finance authority', severity: 'Critical',
    body: 'Path A solutions require a new stabilized WCF rate. Rate-setting is a formal budget process involving OSD Comptroller, DLA J8, and the relevant activity group manager. J68 cannot set rates unilaterally. The question is who initiates the process, what timeline it requires (typically 18 months before execution year), and whether J68 has a role in the cost methodology.',
    options: [{ k: 'A', text: 'Operational directorate adopting the solution owns rate-setting. J68 provides Phase II cost documentation as an input but has no ongoing rate authority.' },
      { k: 'B', text: 'J68 and operational directorate jointly develop rate methodology in Phase III, with J8 Finance as approving authority. Rate finalized before Gate 4.' }],
    stakes: "If rate-setting is left entirely to the adopting directorate post-Gate 4, the timeline may not reflect J68's cost documentation, creating a gap between projected and actual sustainability." },
  { ord: 5, category: 'Financial Policy & Resource Decisions', title: 'Can J68 legally use RDT&E bridge funding in Phase III — and for how long?', tags: 'Color of money · Fiscal law · Antideficiency Act risk', severity: 'Critical',
    body: 'Using RDT&E appropriations to fund what is increasingly an operational deployment in Phase III creates fiscal law risk. The question is what Phase III activities remain RDT&E-eligible (integration testing, validation) vs. those that require O&M or WCF funding. This is not a PM-level judgment — it requires an OGC and J8 Finance opinion.',
    options: [{ k: 'A', text: 'DLA OGC and J8 Finance define a clear list of Phase III activities that remain RDT&E-eligible. Bridge capped at 12 months. Operational activities must shift to co-funding immediately.' },
      { k: 'B', text: 'J68 bridge funding prohibited in Phase III. Operational directorate must begin funding before Phase III opens — creating a harder but legally cleaner transition.' }],
    stakes: 'Potential Antideficiency Act exposure. This requires a legal opinion before the framework is chartered. Non-negotiable.' },
  { ord: 6, category: 'Financial Policy & Resource Decisions', title: 'How does J68 triage 200+ active projects under this framework?', tags: 'Portfolio management · Prioritization · Resource allocation', severity: 'High',
    body: 'Not all 200+ active projects can receive equal gate review attention or bridge funding eligibility. The framework requires a portfolio scoring and triage strategy — which projects get expedited gate reviews, which receive Phase III bridge funding, and which are administratively closed if they cannot find co-sponsors within a defined window.',
    options: [{ k: 'A', text: 'Weighted scoring rubric at Gate 0: strategic alignment to DLA Director priorities, co-sponsor probability, strength of value case, time-to-enterprise. Top quartile receives priority review and bridge funding eligibility.' },
      { k: 'B', text: 'All projects receive identical gate treatment. First-come, first-served within each gate queue. Simple, fair, but may not align scarce bridge funding to highest-value projects.' },
      { k: 'C', text: 'Apply the framework only to new projects. Existing 200+ are grandfathered and managed under current approaches, avoiding disruptive retroactive reclassification.' }],
    stakes: 'Whether the framework becomes an enterprise operating model or a boutique process for a few high-visibility projects. Enterprise scope requires significant governance overhead investment.' },
  { ord: 7, category: 'Organizational Design & Incentives', title: 'How does DLA prevent the WCF perverse incentive at Gate 3?', tags: 'Incentives · WCF structure · Accountability mechanism', severity: 'Critical',
    body: 'WCF directorates have a rational incentive to engage enthusiastically in Phases I–II (J68 pays) and decline ownership at Gate 3 (they would have to pay). Leadership culture alone is insufficient. The incentive structure must be redesigned. This is a senior leadership policy decision — no PM can solve this.',
    options: [{ k: 'A', text: 'Require directorates to cost-share Phase II funding (even 10–20%) as a skin-in-the-game mechanism. A directorate that has already spent money has stronger incentive to see it scale.' },
      { k: 'B', text: 'Establish a "decline penalty": any directorate that formally declines ownership at Gate 3 for a project they co-sponsored at Gate 0 is disqualified from co-sponsoring new J68 projects for one cycle.' },
      { k: 'C', text: 'DLA Director publicly reviews Gate 3 commitment decisions annually. Transparency to senior leadership creates social accountability without formal penalties.' }],
    stakes: 'The entire Phase III mechanism. Routinely co-sponsoring at Gate 0 and walking away at Gate 3 turns J68 into an expensive feasibility study factory with no enterprise impact.' },
  { ord: 8, category: 'Organizational Design & Incentives', title: 'Should J68 retain any post-Gate 4 role — and how is it funded?', tags: 'Post-closeout · Knowledge management · Technical advisor', severity: 'Medium',
    body: "J68 holds institutional knowledge of the solution's development history, technical risks, and design decisions. If the operational owner encounters problems post-scale, there is no defined mechanism to re-engage J68 expertise. Additionally, J68's Stage 5 annual portfolio reporting requires ongoing data from operational owners — which needs a formal information-sharing agreement.",
    options: [{ k: 'A', text: 'J68 retains a "technical advisor" role for 24 months post-Gate 4, funded by the operational owner at a negotiated rate.' },
      { k: 'B', text: 'Clean break at Gate 4. Comprehensive handoff package. Post-closeout questions handled through normal DLA support channels.' }],
    stakes: "Post-scale solution quality and the risk that operational owners, lacking J68's technical context, make changes that undermine solution effectiveness." },
  { ord: 9, category: 'Organizational Design & Incentives', title: 'How does this framework interact with J6 ATO and DITAP governance?', tags: 'IT governance · ATO · DITAP · Cybersecurity', severity: 'High',
    body: "DLA's IT governance — J6 ATO process, DITAP, cybersecurity requirements — must be formally integrated. ATO timelines (12–18 months) mean J6 must be engaged in Phase I or early Phase II for any technology-dependent solution. The framework currently treats J6 sandbox as a Phase III requirement — a potential mismatch.",
    options: [{ k: 'A', text: 'J6 is added as a required gate participant beginning at Gate 1. ATO timeline is incorporated into the project schedule. No project advances to Phase III without an ATO plan approved by J6.' },
      { k: 'B', text: 'J6 engagement remains a Phase III entry requirement. Projects that cannot obtain ATO are project exit at Gate 3. Keeps early gates lean but accepts late-stage failure risk.' }],
    stakes: "The most common late-stage failure mode in DLA technology projects is J6 or cybersecurity blockers that weren't anticipated early enough. Option A adds process burden but dramatically reduces Gate 3 failures." },
  { ord: 10, category: 'Implementation & Change Management', title: 'Does this framework apply retroactively to the existing 200+ project portfolio?', tags: 'Implementation · Transition · Existing portfolio', severity: 'High',
    body: 'Applying retroactively requires gate-mapping every project, identifying co-sponsors for projects that never had them, and potentially cutting bait on a large cohort simultaneously — creating organizational turbulence. New intake only delays enterprise-wide impact by years.',
    options: [{ k: 'A', text: 'New intake only. Framework governs all projects initiated after a defined go-live date.' },
      { k: 'B', text: 'Retroactive with 6-month grace period. All existing projects must identify co-sponsor and declare value path or be administratively closed. High disruption, high impact.' },
      { k: 'C', text: 'Tiered: apply to existing projects approaching their next natural gate (next 12 months) and all new intake. Balances continuity with enterprise adoption.' }],
    stakes: 'The pace of portfolio rationalization and the political capital required for implementation.' },
  { ord: 11, category: 'Implementation & Change Management', title: 'What metrics prove this framework is working — and who reports to whom?', tags: 'Metrics · Accountability · POM defense', severity: 'Medium',
    body: 'Candidate metrics: % of projects reaching Gate 3 with locked funding commitment; average time Gate 0 to enterprise scale; dollar value of WCF revenue or cost avoidance per dollar of RDT&E invested; project exit rate by gate; and number of enterprise deployments achieved annually. Without agreed metrics, the framework cannot be defended in future POM cycles.',
    options: [{ k: 'A', text: "J68 publishes an annual Portfolio Performance Report to the DLA Director, tracking all metrics across the full portfolio. Reviewed in Director's annual performance cycle." },
      { k: 'B', text: 'Metrics tracked internally by J68 and reported quarterly to co-sponsors of active projects. Less visibility but lower overhead.' }],
    stakes: "J68's ability to demonstrate return on the $250M portfolio in future POM cycles. Option A creates the strongest basis for budget defense." },
];

/** Subject-matter categories for documents, so a reader can pull every financial (or human capital, …) document at once. */
export const DOC_TAGS = ['PROGRAMMATIC', 'TECHNICAL', 'FINANCIAL', 'HUMAN_CAPITAL', 'CONTRACTING'] as const;
export type DocTag = typeof DOC_TAGS[number];

/** Document types the gates require, which gate criterion each one evidences (gate:ord), and its categories. */
export const DOC_TYPES: Record<string, { l: string; gate: number | null; crit: [number, number][]; tags: DocTag[] }> = {
  LOI: { l: 'Letter of Intent (co-sponsor)', gate: 0, crit: [[0, 1]], tags: ['PROGRAMMATIC'] },
  PROBLEM: { l: 'Problem statement', gate: 0, crit: [[0, 2]], tags: ['PROGRAMMATIC'] },
  STAFFING: { l: 'Staffing plan (J1 screening)', gate: 0, crit: [[0, 6]], tags: ['HUMAN_CAPITAL'] },
  TRA: { l: 'JHU-APL Technology Readiness Assessment', gate: 1, crit: [[1, 1]], tags: ['TECHNICAL'] },
  ST_REPORT: { l: 'Final Scientific & Technical Report', gate: 1, crit: [[1, 4]], tags: ['TECHNICAL'] },
  PRR: { l: 'PRR minutes', gate: 2, crit: [[2, 1]], tags: ['TECHNICAL'] },
  ROI_CERT: { l: 'J8 ROI certification memo', gate: 2, crit: [[2, 2]], tags: ['FINANCIAL'] },
  TRANSITION_PLAN: { l: 'Transition plan (Path A / B)', gate: 2, crit: [[2, 3]], tags: ['PROGRAMMATIC', 'FINANCIAL'] },
  TRANSITION_ROADMAP: { l: 'Transition roadmap', gate: null, crit: [], tags: ['PROGRAMMATIC'] },
  CM_IMPACT: { l: 'Change Management Impact Assessment', gate: 2, crit: [[2, 6]], tags: ['HUMAN_CAPITAL'] },
  GATE3_COMMIT: { l: 'Gate 3 funding commitment (SES-signed)', gate: 3, crit: [[3, 1]], tags: ['FINANCIAL'] },
  ATO: { l: 'J6 ATO plan / ATO', gate: 3, crit: [[3, 3]], tags: ['TECHNICAL'] },
  CM_STATEMENT: { l: `Change management statement (${FORUM} brief)`, gate: 3, crit: [[3, 6]], tags: ['HUMAN_CAPITAL'] },
  ACCEPTANCE: { l: 'Operational owner acceptance memo', gate: 4, crit: [[4, 1]], tags: ['PROGRAMMATIC'] },
  CLOSEOUT: { l: 'J7 closeout / novation confirmation', gate: 4, crit: [[4, 2]], tags: ['CONTRACTING'] },
  LESSONS: { l: 'Lessons learned report', gate: 4, crit: [[4, 5]], tags: ['PROGRAMMATIC'] },
  OTHER: { l: 'Other', gate: null, crit: [], tags: [] },
};
