-- ==============================================================================
-- TukarPasok v2.1 — PostgreSQL 16 / Supabase Schema
-- Upgrades addressing Tab 5 Hard Product Critique:
--   * Per-session sandbox isolation (session_id) for concurrent Preliminary judges
--   * Buyer-nominated material lock (is_buyer_nominated) preventing illegal swaps
--   * Private-factory mill metrics (otd_rate_pct, defect_rate_pct, spec_aliases)
--   * Persistent approver policy memory (approver_policies)
--   * Separation of duties enforced at DB trigger level (approved_by_role = 'APPROVER')
--   * Prompt-injection audit flag on procurement_runs
-- ==============================================================================

create table if not exists public.fx_snapshots (
  id bigint generated always as identity primary key,
  pair text not null default 'USD_IDR',
  rate_idr numeric(14,2) not null check (rate_idr > 0),
  breach_threshold_idr numeric(14,2) not null default 18350.00 check (breach_threshold_idr > 0),
  source text not null,
  captured_at timestamptz not null default now()
);

create index if not exists idx_fx_snapshots_pair_captured
  on public.fx_snapshots (pair, captured_at desc);

create table if not exists public.boms (
  id bigint generated always as identity primary key,
  bom_code text not null unique,
  factory_name text not null,
  factory_region text not null,
  product_name text not null,
  vertical text not null check (vertical in ('GARMENT', 'FOOTWEAR', 'PACKAGED_FNB')),
  batch_units integer not null check (batch_units > 0),
  selling_price_per_unit_idr numeric(14,2) not null check (selling_price_per_unit_idr > 0),
  baseline_fx_idr numeric(14,2) not null check (baseline_fx_idr > 0),
  target_margin_floor_pct numeric(6,2) not null default 14.00,
  ship_deadline_days integer not null check (ship_deadline_days > 0),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.bom_items (
  id bigint generated always as identity primary key,
  bom_id bigint not null references public.boms(id) on delete cascade,
  sku_code text not null,
  material_name text not null,
  material_category text not null,
  origin_type text not null check (origin_type in ('IMPORTED', 'LOCAL')),
  is_buyer_nominated boolean not null default false,
  nomination_note text,
  unit_of_measure text not null,
  qty_per_batch numeric(12,2) not null check (qty_per_batch > 0),
  unit_cost_usd numeric(12,4) check (unit_cost_usd is null or unit_cost_usd > 0),
  unit_cost_idr numeric(14,2) check (unit_cost_idr is null or unit_cost_idr > 0),
  spec_metric_name text not null,
  spec_target_value numeric(10,2) not null,
  spec_unit text not null,
  import_lead_days integer not null default 14 check (import_lead_days > 0),
  constraint chk_bom_items_cost_present check (
    (origin_type = 'IMPORTED' and unit_cost_usd is not null)
    or (origin_type = 'LOCAL' and unit_cost_idr is not null)
  )
);

create index if not exists idx_bom_items_bom_id on public.bom_items (bom_id);
create index if not exists idx_bom_items_category on public.bom_items (material_category);

create table if not exists public.domestic_suppliers (
  id bigint generated always as identity primary key,
  supplier_code text not null unique,
  supplier_name text not null,
  region text not null,
  material_category text not null,
  material_label text not null,
  spec_aliases text[] not null default '{}'::text[],
  unit_of_measure text not null,
  unit_price_idr numeric(14,2) not null check (unit_price_idr > 0),
  moq_qty numeric(12,2) not null check (moq_qty > 0),
  max_capacity_qty numeric(12,2) not null check (max_capacity_qty >= moq_qty),
  lead_days integer not null check (lead_days > 0),
  spec_metric_name text not null,
  spec_value numeric(10,2) not null,
  spec_unit text not null,
  otd_rate_pct numeric(5,2) not null check (otd_rate_pct >= 0 and otd_rate_pct <= 100),
  defect_rate_pct numeric(5,2) not null check (defect_rate_pct >= 0 and defect_rate_pct <= 100),
  has_tkdn_cert boolean not null default false,
  sample_lead_days integer not null default 2 check (sample_lead_days > 0),
  webhook_channel text not null default 'TELEGRAM_SANDBOX',
  is_active boolean not null default true,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_suppliers_category_active_lead
  on public.domestic_suppliers (material_category, is_active, lead_days);

create table if not exists public.approver_policies (
  id bigint generated always as identity primary key,
  session_id text not null default 'default',
  rule_label text not null,
  rule_type text not null check (
    rule_type in ('EXCLUDE_SUPPLIER', 'MAX_SPEC_DELTA', 'MAX_LEAD_DAYS', 'PREFERRED_REGION', 'MARGIN_FLOOR')
  ),
  rule_value_json jsonb not null,
  created_by text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_approver_policies_session_active
  on public.approver_policies (session_id, is_active);

create table if not exists public.procurement_runs (
  id bigint generated always as identity primary key,
  session_id text not null default 'default',
  run_code text not null unique,
  bom_id bigint not null references public.boms(id) on delete cascade,
  submitted_by text not null default 'PPIC Operator',
  submitted_by_role text not null default 'OPERATOR' check (submitted_by_role in ('OPERATOR', 'APPROVER')),
  trigger_type text not null check (trigger_type in ('FX_SHOCK', 'SUPPLIER_NOTICE', 'COMBINED')),
  raw_signal_text text not null,
  prompt_injection_detected boolean not null default false,
  fx_rate_idr numeric(14,2) not null check (fx_rate_idr > 0),
  supplier_price_hike_pct numeric(6,2) not null default 0.00,
  import_delay_days integer not null default 0,
  status text not null default 'CREATED' check (
    status in (
      'CREATED',
      'ANALYZING',
      'WAITING_APPROVAL',
      'REPLANNING',
      'NO_DOMESTIC_SUBSTITUTE',
      'INFEASIBLE',
      'APPROVED_BY_HUMAN',
      'DISPATCHED',
      'CANCELLED'
    )
  ),
  lifecycle_stage text not null default 'AUDIT_PENDING' check (
    lifecycle_stage in (
      'AUDIT_PENDING',
      'AWAITING_HITL',
      'RENEGOTIATION_ESCALATED',
      'SAMPLE_REQUESTED',
      'SAMPLE_CONFIRMED',
      'BULK_PO_READY'
    )
  ),
  replan_iteration integer not null default 0,
  baseline_cogs_per_unit_idr numeric(14,2),
  shocked_cogs_per_unit_idr numeric(14,2),
  proposed_cogs_per_unit_idr numeric(14,2),
  baseline_margin_pct numeric(6,2),
  shocked_margin_pct numeric(6,2),
  proposed_margin_pct numeric(6,2),
  active_constraints_json jsonb not null default '{}'::jsonb,
  agent_summary text,
  hitl_decision text check (
    hitl_decision is null
    or hitl_decision in ('APPROVED', 'APPROVED_WITH_EDIT', 'REJECTED_WITH_CONSTRAINT')
  ),
  hitl_notes text,
  approved_by text,
  approved_by_role text check (approved_by_role is null or approved_by_role in ('OPERATOR', 'APPROVER')),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_procurement_runs_session_bom
  on public.procurement_runs (session_id, bom_id);
create index if not exists idx_procurement_runs_bom_id
  on public.procurement_runs (bom_id);
create index if not exists idx_procurement_runs_status
  on public.procurement_runs (status);

create table if not exists public.allocation_plans (
  id bigint generated always as identity primary key,
  run_id bigint not null references public.procurement_runs(id) on delete cascade,
  iteration integer not null default 0,
  supplier_id bigint not null references public.domestic_suppliers(id),
  allocated_qty numeric(12,2) not null check (allocated_qty > 0),
  unit_price_idr numeric(14,2) not null check (unit_price_idr > 0),
  subtotal_idr numeric(16,2) not null check (subtotal_idr > 0),
  spec_delta_pct numeric(6,2) not null,
  lead_days integer not null check (lead_days > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_allocation_plans_run_id on public.allocation_plans (run_id);
create index if not exists idx_allocation_plans_supplier_id on public.allocation_plans (supplier_id);

create table if not exists public.agent_trace_steps (
  id bigint generated always as identity primary key,
  run_id bigint not null references public.procurement_runs(id) on delete cascade,
  step_order integer not null,
  step_type text not null check (
    step_type in (
      'REASONING',
      'SECURITY_GUARD',
      'TOOL_CALL',
      'TOOL_RESULT',
      'HITL_LOCK',
      'HUMAN_DECISION',
      'DISPATCH',
      'VENDOR_REPLY'
    )
  ),
  tool_name text,
  summary text not null,
  payload_json jsonb not null default '{}'::jsonb,
  latency_ms integer not null default 0 check (latency_ms >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_agent_trace_steps_run_order
  on public.agent_trace_steps (run_id, step_order);

create table if not exists public.rfq_dispatches (
  id bigint generated always as identity primary key,
  run_id bigint not null references public.procurement_runs(id) on delete cascade,
  rfq_code text not null unique,
  pdf_path text not null,
  webhook_target text not null,
  webhook_status text not null check (webhook_status in ('PENDING', 'SENT', 'SANDBOX_LOGGED', 'FAILED')),
  vendor_payload_json jsonb not null default '{}'::jsonb,
  vendor_reply_json jsonb,
  dispatched_at timestamptz not null default now()
);

create index if not exists idx_rfq_dispatches_run_id on public.rfq_dispatches (run_id);

-- Hard database-enforced HITL + separation-of-duties trigger.
-- Physically blocks DISPATCHED unless an APPROVER role recorded approval after APPROVED_BY_HUMAN.
-- Uses SECURITY INVOKER (default) and pinned search_path for Supabase Security Advisor compliance.
create or replace function public.enforce_hitl_before_dispatch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();

  if new.status = 'APPROVED_BY_HUMAN' and old.status is distinct from 'WAITING_APPROVAL' then
    raise exception using
      errcode = 'P0001',
      message = pg_catalog.format('HITL_VIOLATION: Only a run in WAITING_APPROVAL can be approved (current status %s).', old.status);
  end if;

  if new.status = 'APPROVED_BY_HUMAN' and new.approved_by is not distinct from old.submitted_by then
    raise exception using
      errcode = 'P0001',
      message = 'HITL_VIOLATION: Separation of duties. The person who submitted a run cannot approve it.';
  end if;

  if new.status = 'DISPATCHED' then
    if new.hitl_decision not in ('APPROVED', 'APPROVED_WITH_EDIT')
       or new.approved_by is null
       or pg_catalog.length(pg_catalog.btrim(new.approved_by)) = 0
       or new.approved_by_role is distinct from 'APPROVER'
       or new.approved_at is null then
      raise exception using
        errcode = 'P0001',
        message = 'HITL_VIOLATION: DISPATCHED requires an APPROVER role signature (approved_by, approved_by_role=APPROVER, approved_at, hitl_decision).';
    end if;

    if old.status not in ('APPROVED_BY_HUMAN', 'DISPATCHED') then
      raise exception using
        errcode = 'P0001',
        message = pg_catalog.format('HITL_VIOLATION: Invalid transition from %s directly to DISPATCHED. Must pass APPROVED_BY_HUMAN first.', old.status);
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_hitl_before_dispatch on public.procurement_runs;

create trigger trg_enforce_hitl_before_dispatch
before update on public.procurement_runs
for each row
execute function public.enforce_hitl_before_dispatch();

-- ==============================================================================
-- Supabase Row Level Security (RLS)
-- Enable RLS on every table in public so anon/authenticated PostgREST traffic
-- cannot read or mutate procurement tables directly. FastAPI connects via the
-- server-side Postgres connection string (DATABASE_URL) and enforces session_id
-- scoping plus the trg_enforce_hitl_before_dispatch trigger.
-- ==============================================================================
alter table public.fx_snapshots enable row level security;
alter table public.boms enable row level security;
alter table public.bom_items enable row level security;
alter table public.domestic_suppliers enable row level security;
alter table public.approver_policies enable row level security;
alter table public.procurement_runs enable row level security;
alter table public.allocation_plans enable row level security;
alter table public.agent_trace_steps enable row level security;
alter table public.rfq_dispatches enable row level security;
