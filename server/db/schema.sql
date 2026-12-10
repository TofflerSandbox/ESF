-- ESH schema v0.1 — PostgreSQL (runs on embedded PGlite for the local demo; portable to managed Postgres)

-- ───────────── reference data ─────────────
CREATE TABLE IF NOT EXISTS element (
  code text PRIMARY KEY,                 -- LOG R&D | MANTECH | SBIR
  name text NOT NULL
);

CREATE TABLE IF NOT EXISTS program (
  code text PRIMARY KEY,                 -- AM, AME, AMTR, ... SM, SBIR
  name text NOT NULL,
  element_code text REFERENCES element(code)
);

CREATE TABLE IF NOT EXISTS org (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,             -- canonical
  kind text NOT NULL DEFAULT 'OTHER'     -- DLA_MSC | DLA_JCODE | SERVICE | ACADEMIA | INDUSTRY | OSD | OTHER
);

CREATE TABLE IF NOT EXISTS org_alias (
  alias_key text PRIMARY KEY,            -- normalized raw spelling
  raw text NOT NULL,
  org_id int NOT NULL REFERENCES org(id)
);

CREATE TABLE IF NOT EXISTS person (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE
);

-- ───────────── portfolio (system of record) ─────────────
CREATE TABLE IF NOT EXISTS project (
  id serial PRIMARY KEY,
  esh_id text NOT NULL UNIQUE,           -- generated stable key (workbooks have none)
  title text NOT NULL,
  title_key text NOT NULL,               -- normalized title used for cross-year matching
  description text,
  element_code text REFERENCES element(code),
  program_code text REFERENCES program(code),
  pm_id int REFERENCES person(id),
  is_it boolean,
  in_artet boolean,
  environment text,
  charter text,
  status_code text,                      -- A..E (latest data call)
  pop_start date,
  pop_end date,
  okrs text,
  transition_phase text,
  transition_type text,
  dbx_type text,
  taxonomy text,
  capability text,
  first_fy int NOT NULL,
  last_fy int NOT NULL,
  -- ESF lifecycle state (captured going forward; initial value is a suggestion until confirmed)
  esf_phase int CHECK (esf_phase BETWEEN 0 AND 5),
  esf_status text CHECK (esf_status IN ('ACTIVE','HOLD','AT_SCALE','SUNSET','DESCOPED')),
  esf_source text CHECK (esf_source IN ('SUGGESTED','CONFIRMED')),
  esf_reason text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_title_key ON project(title_key);
CREATE INDEX IF NOT EXISTS project_program ON project(program_code);

CREATE TABLE IF NOT EXISTS project_external_id (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  system text NOT NULL,                  -- SPM | CATS
  value text NOT NULL,
  PRIMARY KEY (project_id, system, value)
);

CREATE TABLE IF NOT EXISTS project_contract (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  number text NOT NULL,
  PRIMARY KEY (project_id, number)
);

CREATE TABLE IF NOT EXISTS project_org (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  org_id int NOT NULL REFERENCES org(id),
  role text NOT NULL,                    -- SPONSOR | STAKEHOLDER | TRANSITION_PARTNER | ACADEMIA | MILITARY | OSD_MII | VENDOR
  PRIMARY KEY (project_id, org_id, role)
);

-- ───────────── annual data call ─────────────
CREATE TABLE IF NOT EXISTS data_call (
  fy int PRIMARY KEY,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'CLOSED'  -- OPEN | CLOSED
);

CREATE TABLE IF NOT EXISTS project_snapshot (
  id serial PRIMARY KEY,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  fy int NOT NULL REFERENCES data_call(fy),
  source_sheet text NOT NULL,
  source_row int NOT NULL,
  status_code text,
  transition_phase text,
  pm_name text,
  raw jsonb NOT NULL,                    -- the row exactly as reported
  UNIQUE (project_id, fy)
);

CREATE TABLE IF NOT EXISTS priority (
  id serial PRIMARY KEY,
  fy int NOT NULL,
  owner text NOT NULL,                   -- Disposition | Distribution | Energy | Troop Support | Weapon Support | J1 | J3 | J6 | J7 | J8 | D-Code
  label text NOT NULL,
  raw_header text NOT NULL,
  ord int NOT NULL,
  UNIQUE (fy, raw_header)
);

CREATE TABLE IF NOT EXISTS project_priority (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  priority_id int NOT NULL REFERENCES priority(id),
  PRIMARY KEY (project_id, priority_id)
);

-- ───────────── ESF lifecycle ─────────────
CREATE TABLE IF NOT EXISTS phase_record (
  id serial PRIMARY KEY,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  phase int NOT NULL CHECK (phase BETWEEN 0 AND 5),
  entered_at date NOT NULL,
  exited_at date
);

CREATE TABLE IF NOT EXISTS gate_decision (
  id serial PRIMARY KEY,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  gate int NOT NULL CHECK (gate BETWEEN 0 AND 4),
  outcome text NOT NULL CHECK (outcome IN ('PASS','SUNSET','DESCOPE','HOLD')),
  decided_at date NOT NULL,
  authority text NOT NULL,
  rationale text,
  recorded_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS criterion_def (
  id serial PRIMARY KEY,
  gate int NOT NULL,
  ord int NOT NULL,
  text text NOT NULL,
  non_waivable boolean NOT NULL DEFAULT false,
  UNIQUE (gate, ord)
);

CREATE TABLE IF NOT EXISTS criterion_status (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  criterion_id int NOT NULL REFERENCES criterion_def(id),
  status text NOT NULL CHECK (status IN ('MET','PENDING','WAIVED')),
  evidence text,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, criterion_id)
);

CREATE TABLE IF NOT EXISTS funding_line (
  id serial PRIMARY KEY,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  fy int NOT NULL,
  appropriation text NOT NULL,           -- RDT&E BA3 | RDT&E BA6 | O&M | WCF | Procurement
  source text NOT NULL,                  -- J68 R&D | sponsor org
  amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  pop_end date
);

CREATE TABLE IF NOT EXISTS value_case (
  id serial PRIMARY KEY,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  path text NOT NULL CHECK (path IN ('REVENUE','COST','RISK','PERFORMANCE')),
  is_primary boolean NOT NULL DEFAULT false,
  metric text NOT NULL,
  baseline text,
  projected text,
  annual_value numeric(14,2),
  narrative text,
  j8_certified boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS transition_pathway (
  id serial PRIMARY KEY,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  path text NOT NULL CHECK (path IN ('A_WCF','B_POM')),
  mechanism text NOT NULL,
  status text NOT NULL CHECK (status IN ('DECLARED','COMMITTED','ACTIVE')),
  committed_at date
);

-- ───────────── access & audit ─────────────
CREATE TABLE IF NOT EXISTS app_user (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('ADMIN','PM','AUTHORITY','VIEWER')),
  person_id int REFERENCES person(id)
);

CREATE TABLE IF NOT EXISTS audit_event (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  entity text NOT NULL,
  entity_id text NOT NULL,
  action text NOT NULL,
  before jsonb,
  after jsonb
);
CREATE INDEX IF NOT EXISTS audit_entity ON audit_event(entity, entity_id);

-- ───────────── synthetic demo data (npm run synth) ─────────────
-- Every generated row is flagged so the UI can label it and `npm run synth -- --remove` can delete it.
ALTER TABLE project            ADD COLUMN IF NOT EXISTS esf_synthetic boolean NOT NULL DEFAULT false;
ALTER TABLE phase_record       ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;
ALTER TABLE gate_decision      ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;
ALTER TABLE criterion_status   ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;
ALTER TABLE funding_line       ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;
ALTER TABLE value_case         ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;
ALTER TABLE transition_pathway ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;
ALTER TABLE audit_event        ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS demo_scenario (
  ord int PRIMARY KEY,
  esh_id text NOT NULL,
  title text NOT NULL,
  story text NOT NULL,
  look_for text NOT NULL
);

ALTER TABLE demo_scenario ADD COLUMN IF NOT EXISTS track text NOT NULL DEFAULT 'ESF';   -- ESF | J1

-- Why a project stopped (SUNSET / DESCOPE decisions): a reason category and whether it worked technically.
ALTER TABLE gate_decision ADD COLUMN IF NOT EXISTS exit_reason text;        -- see EXIT_REASONS in domain.ts
ALTER TABLE gate_decision ADD COLUMN IF NOT EXISTS technical_result text;   -- MET | PARTIAL | NOT_MET

-- ───────────── data call run in the Hub ─────────────
ALTER TABLE data_call ADD COLUMN IF NOT EXISTS opens_at date;
ALTER TABLE data_call ADD COLUMN IF NOT EXISTS due_at date;
ALTER TABLE data_call ADD COLUMN IF NOT EXISTS closed_at date;
ALTER TABLE data_call ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'WORKBOOK';   -- WORKBOOK | HUB
ALTER TABLE data_call ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS data_call_response (
  fy int NOT NULL REFERENCES data_call(fy) ON DELETE CASCADE,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'NOT_STARTED' CHECK (status IN ('NOT_STARTED','IN_PROGRESS','SUBMITTED','APPROVED','RETURNED')),
  payload jsonb NOT NULL DEFAULT '{}',   -- the PM's proposed values
  baseline jsonb NOT NULL DEFAULT '{}',  -- values when the call opened
  note text,                             -- reviewer's note when returned
  updated_by text, updated_at timestamptz,
  submitted_at timestamptz, reviewed_by text, reviewed_at timestamptz,
  synthetic boolean NOT NULL DEFAULT false,
  PRIMARY KEY (fy, project_id)
);

-- ───────────── gate boards ─────────────
CREATE TABLE IF NOT EXISTS gate_board (
  id serial PRIMARY KEY,
  title text NOT NULL,
  board_date date NOT NULL,
  authority text NOT NULL,
  location text,
  status text NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','HELD','CANCELLED')),
  minutes text,
  synthetic boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS gate_board_item (
  board_id int NOT NULL REFERENCES gate_board(id) ON DELETE CASCADE,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  gate int NOT NULL,
  ord int NOT NULL,
  outcome text,                          -- filled when decided in the meeting
  note text,
  PRIMARY KEY (board_id, project_id)
);
CREATE TABLE IF NOT EXISTS gate_board_action (
  id serial PRIMARY KEY,
  board_id int NOT NULL REFERENCES gate_board(id) ON DELETE CASCADE,
  project_id int REFERENCES project(id) ON DELETE CASCADE,
  text text NOT NULL,
  owner text NOT NULL,
  due date,
  done boolean NOT NULL DEFAULT false
);

-- ───────────── senior leader decisions ─────────────
CREATE TABLE IF NOT EXISTS senior_decision (
  ord int PRIMARY KEY,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_REVIEW','DECIDED','DEFERRED')),
  owner text,
  due date,
  decided_option text,
  decided_at date,
  rationale text,
  updated_by text, updated_at timestamptz,
  synthetic boolean NOT NULL DEFAULT false
);

-- ───────────── documents & evidence ─────────────
CREATE TABLE IF NOT EXISTS document (
  id serial PRIMARY KEY,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  doc_type text NOT NULL,
  title text NOT NULL,
  criterion_id int REFERENCES criterion_def(id),
  file_name text,
  mime text,
  size int,
  storage_key text,                      -- file under data/files; null = record only
  uploaded_by text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  synthetic boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS document_project ON document(project_id);

-- Gaps in the real inventory filled with synthetic values: one row per filled field, so the UI can tag it
-- and `npm run synth -- --remove` can put the blank back. Relationship fills carry their own synthetic flag.
CREATE TABLE IF NOT EXISTS project_fill (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  field text NOT NULL,                   -- a project column, or sponsor | stakeholder | transition_partner | contract | priority
  PRIMARY KEY (project_id, field)
);
ALTER TABLE project_org      ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;
ALTER TABLE project_contract ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;
ALTER TABLE project_priority ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;

-- ───────────── J1: workforce & change layer ─────────────
-- Production feeds (hypothesis): DCPDS (positions, series), LMS (training), DEOCS (climate),
-- the HCT Change Management Impact Assessment, and HCT's Enterprise Change Readiness Dashboard.
-- In the demo every row here is synthetic. People are pseudonymous: no names leave DCPDS.
ALTER TABLE criterion_def ADD COLUMN IF NOT EXISTS owner text NOT NULL DEFAULT 'J68';
ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_role_check;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS org_id int REFERENCES org(id);   -- SPONSOR users act for one organization
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check CHECK (role IN ('ADMIN','PM','AUTHORITY','VIEWER','J1','SPONSOR','J6','J7','J8','OGC'));
-- "What's new": when the user was last active, and where the previous visit ended (changes after it count as new)
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS seen_at timestamptz;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS prev_seen_at timestamptz;

-- individual staffing profiles were dropped from the prototype (too much detail for J1's use)
DROP TABLE IF EXISTS staff_assignment;
DROP TABLE IF EXISTS staff;

-- ───────────── organization contacts ─────────────
-- R&D focal points: the 1–5 people each organization declares as its R&D points of contact.
-- Project POCs: who speaks for each sponsor / co-sponsor / transition partner on a given project.
CREATE TABLE IF NOT EXISTS org_person (
  id serial PRIMARY KEY,
  org_id int NOT NULL REFERENCES org(id) ON DELETE CASCADE,
  name text NOT NULL,
  title text NOT NULL,
  office text,
  email text,
  phone text,
  focal_rank int,                        -- 1..5 when declared an R&D focal point, else null
  synthetic boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS org_person_org ON org_person(org_id);

CREATE TABLE IF NOT EXISTS project_contact (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  org_person_id int NOT NULL REFERENCES org_person(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('SPONSOR','CO_SPONSOR','TRANSITION_PARTNER','STAKEHOLDER')),
  synthetic boolean NOT NULL DEFAULT false,
  PRIMARY KEY (project_id, org_person_id, role)
);

CREATE TABLE IF NOT EXISTS workforce_impact (
  id serial PRIMARY KEY,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  org text NOT NULL,
  series text NOT NULL,
  series_title text NOT NULL,
  headcount int NOT NULL,
  change_type text NOT NULL CHECK (change_type IN ('NEW_TOOL','PROCESS','ROLE_REDESIGN')),
  training_course text,
  training_pct int,
  training_timing text CHECK (training_timing IN ('BEFORE_GO_LIVE','AT_GO_LIVE','AFTER_GO_LIVE')),
  union_notice text NOT NULL DEFAULT 'NOT_REQUIRED' CHECK (union_notice IN ('NOT_REQUIRED','PENDING','COMPLETE')),
  go_live date,
  synthetic boolean NOT NULL DEFAULT false
);

-- Change-impact screen at intake: the PM's first answer to "will anyone work differently, and who?", given when the project
-- is submitted (questions adapted from HCT's CM Impact Assessment). J1 reads it for its early look; the Gate 2 CM Impact
-- Assessment refines it into workforce_impact. Estimates only: no names, people in bands.
CREATE TABLE IF NOT EXISTS change_screen (
  project_id int PRIMARY KEY REFERENCES project(id) ON DELETE CASCADE,
  works_differently text NOT NULL CHECK (works_differently IN ('YES','NO','UNSURE')),
  change_types text[] NOT NULL DEFAULT '{}',
  who text,
  people_band text NOT NULL DEFAULT 'UNKNOWN' CHECK (people_band IN ('UNDER_10','10_99','100_999','1000_PLUS','UNKNOWN')),
  beyond_one_org text NOT NULL DEFAULT 'UNSURE' CHECK (beyond_one_org IN ('YES','NO','UNSURE')),
  training text NOT NULL DEFAULT 'UNSURE' CHECK (training IN ('YES','NO','UNSURE')),
  bargaining_unit text NOT NULL DEFAULT 'UNSURE' CHECK (bargaining_unit IN ('YES','NO','UNSURE')),
  notes text,
  screened_by text NOT NULL,
  screened_at date NOT NULL,
  j1_read text CHECK (j1_read IN ('NONE','MONITOR','ENGAGE')),
  j1_note text,
  j1_by text,
  j1_at date,
  synthetic boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS adoption_measure (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  day int NOT NULL,                      -- days after go-live: 30 | 90 | 180
  adoption_pct int NOT NULL,
  synthetic boolean NOT NULL DEFAULT false,
  PRIMARY KEY (project_id, day)
);

-- ───────────── realized return, after transition ─────────────
-- At Gate 4 the value case is frozen as the baseline; each month after, the sponsor reports the benefit
-- actually delivered and J8 validates it quarterly. Realized ROI = realized benefit to date ÷ everything the project cost.
CREATE TABLE IF NOT EXISTS benefit_baseline (
  project_id int PRIMARY KEY REFERENCES project(id) ON DELETE CASCADE,
  transitioned_on date NOT NULL,         -- the Gate 4 pass
  annual_value numeric(14,2) NOT NULL,   -- the promise, at full adoption
  path text NOT NULL,
  metric text,
  owner_org_id int REFERENCES org(id),   -- the sponsor who owns reporting
  synthetic boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS benefit_measure (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  period date NOT NULL,                  -- first day of the month reported
  planned numeric(14,2) NOT NULL,        -- the baseline for that month, on the planned adoption ramp
  realized numeric(14,2) NOT NULL,
  method text NOT NULL CHECK (method IN ('SYSTEM','SPONSOR','J8')),  -- system data | sponsor estimate | J8 validated
  note text,
  synthetic boolean NOT NULL DEFAULT false,
  PRIMARY KEY (project_id, period)
);

CREATE TABLE IF NOT EXISTS senior_leader (
  id serial PRIMARY KEY,
  position text NOT NULL UNIQUE,         -- a position, not a person
  org text NOT NULL,
  synthetic boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS leader_readiness (
  leader_id int NOT NULL REFERENCES senior_leader(id) ON DELETE CASCADE,
  accelerator int NOT NULL CHECK (accelerator BETWEEN 1 AND 8),
  score int NOT NULL CHECK (score BETWEEN 1 AND 5),
  prior_score int,
  assessed_at date NOT NULL,
  synthetic boolean NOT NULL DEFAULT false,
  PRIMARY KEY (leader_id, accelerator)
);

CREATE TABLE IF NOT EXISTS project_sponsor_leader (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  leader_id int NOT NULL REFERENCES senior_leader(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, leader_id)
);

CREATE TABLE IF NOT EXISTS import_run (
  id serial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL,
  report jsonb NOT NULL
);

-- ───────────── enterprise ownership ─────────────
-- Sponsors sign their own commitments (criteria owned by SPONSOR) and commit transition pathways.
-- Hub proposals are criteria the Hub adds to the ESF for DLA to accept or reject; they are flagged, and only a gate authority can waive one.
ALTER TABLE criterion_def ADD COLUMN IF NOT EXISTS proposal boolean NOT NULL DEFAULT false;
ALTER TABLE transition_pathway ADD COLUMN IF NOT EXISTS receiver_org_id int REFERENCES org(id);  -- who takes it on and pays to run it
ALTER TABLE transition_pathway ADD COLUMN IF NOT EXISTS funding_line text;                        -- the line that funds it after transition
ALTER TABLE transition_pathway ADD COLUMN IF NOT EXISTS pom_fy int;                               -- Path B: the POM year it is programmed in

-- ───────────── value from onset to delivery (Release B) ─────────────
-- Every gate decision freezes the value case and what the project has cost, so the promise can be traced from Gate 0 to delivery.
CREATE TABLE IF NOT EXISTS value_snapshot (
  id serial PRIMARY KEY,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  gate int NOT NULL,
  decision_id int REFERENCES gate_decision(id) ON DELETE SET NULL,
  outcome text,
  taken_at date NOT NULL,
  annual_value numeric(14,2),
  path text,
  metric text,
  j8_certified boolean NOT NULL DEFAULT false,
  cost_to_date numeric(14,2),
  cost_to_complete numeric(14,2),
  synthetic boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS value_snapshot_p ON value_snapshot(project_id);
ALTER TABLE project ADD COLUMN IF NOT EXISTS cost_to_complete numeric(14,2);           -- PM's estimate of what is left to spend, all sources
ALTER TABLE project ADD COLUMN IF NOT EXISTS cost_to_complete_synthetic boolean NOT NULL DEFAULT false;

-- After Gate 4: realization reviews at 6, 12 and 24 months (a Hub proposal), each with an outcome and owned actions.
CREATE TABLE IF NOT EXISTS realization_review (
  id serial PRIMARY KEY,
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  months int NOT NULL,
  due_on date NOT NULL,
  held_on date,
  status text NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','HELD')),
  outcome text CHECK (outcome IN ('ON_TRACK','CORRECTIVE_ACTION','REBASELINE','CLOSE_TRACKING')),
  realization numeric(6,3),
  summary text,
  recorded_by text,
  synthetic boolean NOT NULL DEFAULT false,
  UNIQUE (project_id, months)
);
CREATE TABLE IF NOT EXISTS realization_action (
  id serial PRIMARY KEY,
  review_id int NOT NULL REFERENCES realization_review(id) ON DELETE CASCADE,
  owner text NOT NULL CHECK (owner IN ('R&D','SPONSOR','J8','J1')),
  text text NOT NULL,
  due_on date NOT NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','DONE')),
  done_on date,
  synthetic boolean NOT NULL DEFAULT false
);

-- ───────────── duplication and lineage (Release C) ─────────────
-- How two projects relate: FOLLOW_ON (a = predecessor, b = successor), DUPLICATE (the same effort recorded twice),
-- RELATED (overlapping work, distinct efforts), NOT_RELATED (a similarity flag reviewed and dismissed).
CREATE TABLE IF NOT EXISTS project_link (
  id serial PRIMARY KEY,
  a_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  b_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('FOLLOW_ON','DUPLICATE','RELATED','NOT_RELATED')),
  note text,
  created_by text NOT NULL,
  created_at date NOT NULL DEFAULT CURRENT_DATE,
  synthetic boolean NOT NULL DEFAULT false,
  CHECK (a_id <> b_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS project_link_pair ON project_link (LEAST(a_id, b_id), GREATEST(a_id, b_id));
-- PLANNED: a deliberate overlap (parallel or complementary efforts by design), reviewed and kept
ALTER TABLE project_link DROP CONSTRAINT IF EXISTS project_link_kind_check;
ALTER TABLE project_link ADD CONSTRAINT project_link_kind_check CHECK (kind IN ('FOLLOW_ON','DUPLICATE','RELATED','PLANNED','NOT_RELATED'));

-- ───────────── the adopt lane and outside customers (governance straw man, Rev2; Hub proposals) ─────────────
-- A project on the adopt lane is proven at DLA rather than invented: Gate A (Gates 0 and 1 in one review), a pilot of up to
-- 6 months in Phase III, then the normal Gate 3. Criteria with lane = 'ADOPT' apply only to adopt-lane projects.
ALTER TABLE project       ADD COLUMN IF NOT EXISTS pathway text NOT NULL DEFAULT 'STANDARD';
ALTER TABLE criterion_def ADD COLUMN IF NOT EXISTS lane text NOT NULL DEFAULT 'ALL';
ALTER TABLE gate_decision ADD COLUMN IF NOT EXISTS lane text;
ALTER TABLE gate_decision DROP CONSTRAINT IF EXISTS gate_decision_outcome_check;
ALTER TABLE gate_decision ADD CONSTRAINT gate_decision_outcome_check CHECK (outcome IN ('PASS','SUNSET','DESCOPE','HOLD','REROUTE'));
CREATE TABLE IF NOT EXISTS project_lane (
  project_id int PRIMARY KEY REFERENCES project(id) ON DELETE CASCADE,
  basis text NOT NULL CHECK (basis IN ('PROVEN_PRODUCT','SCALE_OUT','URGENT_NEED')),
  basis_note text,                       -- the product, the organization it scales from, or the documented need
  pilot_months int NOT NULL DEFAULT 6 CHECK (pilot_months BETWEEN 1 AND 6),
  measures text,                         -- what the pilot must show, set at Gate A
  need_by date,                          -- urgent need: the date it must be met
  requested_by text NOT NULL,
  requested_at date NOT NULL,
  returned_at date,                      -- left the lane for the standard path
  returned_note text,
  synthetic boolean NOT NULL DEFAULT false
);
-- A Service (or other outside) customer behind a DLA sponsor: written demand at Gate 1, an order or funding commitment at Gate 3.
CREATE TABLE IF NOT EXISTS project_customer (
  project_id int PRIMARY KEY REFERENCES project(id) ON DELETE CASCADE,
  customer text NOT NULL,                -- e.g. a Service's requirement owner
  demand_on date,                        -- written demand received (Gate 1)
  order_on date,                         -- order or funding commitment received (Gate 3)
  instrument text,                       -- to confirm with OGC and J8
  synthetic boolean NOT NULL DEFAULT false
);

-- Senior leader discussions across the portfolio: topics are computed from the data; leaders' status and notes are kept by topic key
CREATE TABLE IF NOT EXISTS discussion_state (
  key text PRIMARY KEY,
  status text NOT NULL DEFAULT 'RAISE' CHECK (status IN ('RAISE','SCHEDULED','DISCUSSED','SETTLED')),
  forum_date date,
  note text,
  updated_by text, updated_at timestamptz
);

-- ───────────── office seats: J6, J7, J8 and OGC close their own criteria ─────────────
ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_role_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check CHECK (role IN ('ADMIN','PM','AUTHORITY','VIEWER','J1','SPONSOR','J6','J7','J8','OGC'));

-- ───────────── Enterprise Problem Statements (EPS) ─────────────
-- The taxonomy itself is customer data loaded from eps.local.json (never committed). Suggested alignments are computed from
-- project text on the fly; only people's decisions on them are stored here.
CREATE TABLE IF NOT EXISTS project_use (
  project_id int NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  use_id text NOT NULL,                  -- e.g. 2.1.3 (EPS.sub-problem.use case, as numbered in the taxonomy)
  status text NOT NULL CHECK (status IN ('CONFIRMED','REJECTED')),
  decided_by text NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, use_id)
);
