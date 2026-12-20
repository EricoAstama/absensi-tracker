# Break slot boundaries

All times are WIB (Asia/Jakarta); the final minute includes all seconds and fractions.

| Approved leave coverage | Required slots | Slot 2 | Slot 3 |
| --- | --- | --- | --- |
| None | 1, 2, 3, 4 | 09:31–12:45 | 12:46–14:30 |
| Afternoon Half-Day | 1, 2 | 09:31–12:45 | Exempt |
| Morning Half-Day | 3, 4 | Exempt | 11:30–14:30 |

Slot 1 and 4 windows, targets (including 12:00 and 13:00), grace periods,
status evaluation and stored historical attendance are unchanged. The shared
`getDaySlots` schedule drives active-slot selection, labels and daily summaries;
an incomplete afternoon work session now finishes after the whole 12:45 minute.

## Read-only production audit

Audited Supabase project `kaqbhxocqbfckaqmnvhs` (`absensi-tracker`) in this Cloud
session. The fetched GitHub main base was `debc0ff69fcb43af4d5b39246a8e959ca9c80a89`.

- `pg_get_functiondef` confirms the existing three-argument `record_attendance`
  RPC already implements approved Half-Day coverage, employee locking, geofence,
  evidence validation, server time, slot overwrite prevention and grace rules.
- Its body matches migration `0016_contextual_attendance.sql` exactly after CRLF
  normalization (body MD5 `7c6fe2ce96b9bd04eaad7b15d57f2e29`, used as a content
  comparison). The current cutoffs are 735 for normal Slot 2 and 750 for
  afternoon Half-Day. Morning Half-Day opens Slot 3 at minute 690 (11:30).
- The `duration` and `session` columns, `lock_leave_attendance` trigger and
  `attendance_private.lock_employee` function exist.
- Production migration history contains `0001`–`0009` and
  `20261209114637_add_overtime_status`. It does **not** match the repo's numbered
  `0010`–`0016` files, despite the existing contextual RPC.
- New version `20261220032554` was absent from production history.
- Production reports EXECUTE for both `anon` and `authenticated`, whereas the
  repository revokes PUBLIC access. The existing RPC still checks authenticated
  employee identity first. This boundary change preserves existing privileges;
  permission reconciliation is outside this change.

## Migration and review

`20261220032554_extend_break_slot_boundaries.sql` replaces only the existing RPC.
Its body changes exactly three minute bounds to 765; no other objects, grants,
policies, data updates or historical backfills are included. Integration tests
compare the before/after function definitions and historical attendance rows.
No old migration was edited or applied to production.

Production was only inspected using read-only catalog queries. No production
RPC tests, migration, migration-history repair, `db push`, deploy, merge or push
were performed. No staging target was identified; database tests use disposable
local PostgreSQL 17 containers without network or published ports.

Before release, review the migration-history discrepancy and agree a controlled
application of only the new migration. Do not replay the old numbered migrations
or use an unreviewed `db push`. Recheck the live RPC definition before applying
this migration if production changes after this audit. The UI and database
cutoffs must be released together after approval.

## Validation in this Cloud checkout

- `npm run lint`: passed.
- `npm test`: 16 files, 132 tests passed.
- `npm run test:db:attendance`: 55 passed, 0 failed/skipped (local PostgreSQL 17).
- `npm run test:db:leave`: 27 passed, 0 failed/skipped (local PostgreSQL 17).
- `npm run build`: passed, including TypeScript checking and page generation.
- `git diff --check`: passed.

Initial database runs timed out while downloading the PostgreSQL image. After a
separate successful image pull, both suites were rerun and passed. Application
regression tests were also confirmed to fail against the old schedule before
the implementation (15 failed, 46 passed in the targeted run).

Staging, browser camera/GPS on a real device and production write behavior were
not tested. UI coverage uses jsdom; database integration exercises the real RPC
with a deterministic clock only in disposable test databases. The migration
ships no test clock override.
