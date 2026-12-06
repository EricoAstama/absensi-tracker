-- Phase 1 only. Existing rows and legacy INSERTs are full-day with no session.
-- Apply transactionally. If active legacy requests already overlap, the
-- exclusion constraint fails the migration; resolve them explicitly first.
-- Never delete/rewrite historical requests or attendance to make it pass.
create extension if not exists btree_gist;

alter table public.leave_requests
  add column duration text not null default 'full_day',
  add column session text,
  add constraint leave_requests_duration_session_check check (
    (duration = 'full_day' and session is null)
    or
    (duration = 'half_day' and session is not null
      and session in ('morning', 'afternoon') and start_date = end_date)
  );

-- Full-day occupies [0,2), morning [0,1), afternoon [1,2).
-- Inclusive date ranges also detect conflicts at multi-day boundaries.
-- PostgreSQL enforces this for INSERT, UPDATE (including status changes),
-- bulk writes and concurrent transactions, independently of caller/RLS.
-- No RPC/trigger bypass path or per-session allocation table is needed.
alter table public.leave_requests
  add constraint leave_requests_no_active_overlap
  exclude using gist (
    user_id with =,
    daterange(start_date, end_date, '[]') with &&,
    (case
      when duration = 'full_day' then int4range(0, 2, '[)')
      when session = 'morning' then int4range(0, 1, '[)')
      else int4range(1, 2, '[)')
    end) with &&
  ) where (status in ('pending', 'approved'));

-- All existing grants, RLS policies, evidence/reason constraints and
-- record_attendance() remain unchanged.
