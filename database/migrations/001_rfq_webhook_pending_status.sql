-- Allow a PENDING webhook status: the approval is committed (and checked by the
-- HITL trigger) before the Sample-RFQ webhook is sent, then the result is recorded.
alter table public.rfq_dispatches
  drop constraint if exists rfq_dispatches_webhook_status_check;
alter table public.rfq_dispatches
  add constraint rfq_dispatches_webhook_status_check
  check (webhook_status in ('PENDING', 'SENT', 'SANDBOX_LOGGED', 'FAILED'));
