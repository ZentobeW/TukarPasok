-- Approval may only move a run out of WAITING_APPROVAL. Blocks approving a run that
-- is INFEASIBLE, has no domestic substitute, or was already approved/dispatched.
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
