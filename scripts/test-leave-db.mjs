// Runs ONLY against a disposable local Docker database. Never reads database URLs
// or Supabase credentials, and never publishes a port.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const container = `absensi-leave-test-${process.pid}`;
const dockerArgs = ["--host=unix:///var/run/docker.sock"];
const dockerEnv = { ...process.env };
for (const key of ["DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) delete dockerEnv[key];
const employee = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const hc = "00000000-0000-4000-8000-000000000003";
const admin = "00000000-0000-4000-8000-000000000004";
const legacyId = "00000000-0000-4000-8000-000000000005";
let legacyBefore;
let policiesBefore;
let migration;

function docker(args, input) {
  return execFileSync("docker", [...dockerArgs, ...args], {
    env: dockerEnv, input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 60000,
  }).trim();
}
const psqlArgs = ["exec", "-i", container, "psql", "-X", "-U", "postgres", "-d", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"];
const sql = query => docker(psqlArgs, query);
const quote = value => value === null ? "null" : `'${String(value).replaceAll("'", "''")}'`;
function insert(overrides = {}) {
  const row = {
    user_id: employee, type: "leave", start_date: "2026-12-03", end_date: "2026-12-03",
    reason: "Family appointment", attachment_url: "https://example.test/evidence.jpg", ...overrides,
  };
  return `insert into public.leave_requests (${Object.keys(row).join(",")}) values (${Object.values(row).map(quote).join(",")});`;
}
function rejects(query, code) {
  assert.throws(() => sql(query), error => {
    assert.match(String(error.stderr), new RegExp(`ERROR: +${code}:`));
    return true;
  });
}
const asUser = (id, query) => `begin; set local role authenticated; set local "request.jwt.claim.sub" = '${id}'; ${query} commit;`;
const policySnapshot = () => sql("select jsonb_agg(to_jsonb(p) order by policyname) from pg_policies p where schemaname = 'public' and tablename = 'leave_requests'");

before(async () => {
  docker(["run", "--rm", "-d", "--name", container, "--network", "none", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:17", "-c", "wal_level=logical"]);
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    // The image's initialization server listens only on a Unix socket. Wait
    // for TCP readiness so bootstrap cannot race its shutdown/restart.
    try { docker(["exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]); ready = true; break; } catch { await delay(100); }
  }
  assert.ok(ready, "local PostgreSQL must become ready");
  // Minimal Supabase auth/publication bootstrap; application tables, functions,
  // policies and constraints below all come from the real repository migrations.
  sql(`create role authenticated nologin; create role anon nologin;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    grant usage on schema auth to authenticated, anon;
    create publication supabase_realtime;`);
  const files = readdirSync(`${root}supabase/migrations`).filter(name => name.endsWith(".sql")).sort();
  for (const name of files.filter(name => name <= "0013_exempt_approved_leave_from_attendance.sql")) {
    sql(readFileSync(`${root}supabase/migrations/${name}`, "utf8"));
  }
  sql(`insert into auth.users values ('${employee}'), ('${other}'), ('${hc}'), ('${admin}');
    insert into public.profiles (id, full_name, role) values
      ('${employee}', 'Employee One', 'employee'), ('${other}', 'Employee Two', 'employee'),
      ('${hc}', 'HC Admin', 'hc_admin'), ('${admin}', 'Super Admin', 'superadmin');
    grant usage on schema public to authenticated, anon;
    grant select, insert, update, delete on public.leave_requests to authenticated, anon;
    grant select on public.profiles to authenticated;
    ${insert({ id: legacyId, start_date: "2026-11-01", end_date: "2026-11-05", status: "approved" })}`);
  legacyBefore = sql(`select to_jsonb(l) from public.leave_requests l where id = '${legacyId}'`);
  policiesBefore = policySnapshot();
  // The empty list before implementation lets the new behavior tests run RED.
  migration = files.filter(name => name.endsWith("_half_day_leave.sql"))
    .map(name => readFileSync(`${root}supabase/migrations/${name}`, "utf8")).join("\n");
  if (migration) sql(`begin; ${migration} commit;`);
  for (const name of files.filter(name => name >= "0015")) sql(`begin; ${readFileSync(`${root}supabase/migrations/${name}`, "utf8")} commit;`);
}, { timeout: 60000 });

after(() => { docker(["rm", "-f", container]); });
beforeEach(() => { sql(`delete from public.leave_requests where id <> '${legacyId}'`); });

test("migration preserves every legacy value and adds full-day defaults", () => {
  assert.equal(sql(`select to_jsonb(l) - 'duration' - 'session' from public.leave_requests l where id = '${legacyId}'`), legacyBefore);
  assert.equal(sql(`select duration || ':' || coalesce(session, 'NULL') from public.leave_requests where id = '${legacyId}'`), "full_day:NULL");
});

test("legacy full-day inserts still allow multiple dates and default to pending", () => {
  sql(asUser(employee, insert({ end_date: "2026-12-07" })));
  assert.equal(sql("select duration || ':' || coalesce(session, 'NULL') || ':' || status from public.leave_requests where start_date = '2026-12-03'"), "full_day:NULL:pending");
});

for (const type of ["leave", "sick", "permission"]) {
  test(`${type}: morning and afternoon can coexist on one date`, () => {
    sql(asUser(employee, insert({ type, duration: "half_day", session: "morning" }) + insert({ type, duration: "half_day", session: "afternoon" })));
    assert.equal(sql("select count(*) from public.leave_requests where start_date = '2026-12-03'"), "2");
  });
}

for (const invalid of [
  { duration: "full_day", session: "morning" },
  { duration: "half_day" },
  { duration: "half_day", session: null },
  { duration: "half_day", session: "evening" },
  { duration: "half_day", session: "morning", end_date: "2026-12-04" },
  { duration: "hourly" },
  { end_date: "2026-12-02" },
]) {
  test(`database rejects malformed duration/session/dates: ${JSON.stringify(invalid)}`, () => rejects(insert(invalid), "23514"));
}
test("explicit null duration cannot bypass validation", () => rejects(insert({ duration: null }), "23502"));

for (const status of ["pending", "approved"]) {
  test(`${status}: full-day blocks both half-day sessions at inclusive range boundaries`, () => {
    sql(insert({ status, end_date: "2026-12-07" }));
    for (const date of ["2026-12-03", "2026-12-05", "2026-12-07"]) {
      for (const session of ["morning", "afternoon"]) rejects(insert({ start_date: date, end_date: date, duration: "half_day", session }), "23P01");
    }
    rejects(insert({ start_date: "2026-12-02", end_date: "2026-12-08" }), "23P01");
    sql(insert({ start_date: "2026-12-08", end_date: "2026-12-09" }));
    sql(insert({ user_id: other }));
  });
  test(`${status}: half-day blocks same session and full-day`, () => {
    sql(insert({ status, duration: "half_day", session: "afternoon" }));
    rejects(insert({ duration: "half_day", session: "afternoon" }), "23P01");
    rejects(insert({ start_date: "2026-12-01", end_date: "2026-12-05" }), "23P01");
    sql(insert({ duration: "half_day", session: "morning" }));
  });
}

test("rejected requests do not block; reactivation is checked for both active statuses", () => {
  const id = "00000000-0000-4000-8000-000000000006";
  sql(insert({ id, status: "rejected" }) + insert());
  for (const status of ["pending", "approved"]) rejects(asUser(hc, `update public.leave_requests set status = '${status}' where id = '${id}';`), "23P01");
  sql(asUser(hc, `update public.leave_requests set status = 'rejected' where status = 'pending';`));
  sql(asUser(hc, `update public.leave_requests set status = 'approved' where id = '${id}';`));
});

test("UPDATE cannot bypass overlap by changing date, user, duration or session", () => {
  const id = "00000000-0000-4000-8000-000000000006";
  sql(insert({ duration: "half_day", session: "morning" }));
  sql(insert({ id, duration: "half_day", session: "afternoon" }));
  rejects(asUser(hc, `update public.leave_requests set session = 'morning' where id = '${id}';`), "23P01");
  rejects(asUser(hc, `update public.leave_requests set duration = 'full_day', session = null where id = '${id}';`), "23P01");
  sql(`delete from public.leave_requests where id = '${id}';` + insert({ id, start_date: "2026-12-04", end_date: "2026-12-04" }));
  rejects(asUser(hc, `update public.leave_requests set start_date = '2026-12-03' where id = '${id}';`), "23P01");
  sql(`delete from public.leave_requests where id = '${id}';` + insert({ id, user_id: other }));
  rejects(asUser(hc, `update public.leave_requests set user_id = '${employee}' where id = '${id}';`), "23P01");
});

test("existing RLS and evidence/reason constraints remain enforced", () => {
  assert.equal(policySnapshot(), policiesBefore);
  assert.equal(sql("select relrowsecurity from pg_class where oid = 'public.leave_requests'::regclass"), "t");
  rejects(asUser(employee, insert({ user_id: other })), "42501");
  rejects(asUser(employee, insert({ status: "approved" })), "42501");
  rejects(`set role anon; ${insert()}`, "42501");
  rejects(asUser(employee, insert({ reason: "short" })), "23514");
  rejects(asUser(employee, insert({ attachment_url: null })), "23514");
  sql(asUser(employee, insert()));
  assert.equal(sql(asUser(other, "select count(*) from public.leave_requests;")), "0");
  sql(asUser(employee, "update public.leave_requests set status = 'approved'; delete from public.leave_requests;"));
  assert.equal(sql("select status from public.leave_requests where start_date = '2026-12-03'"), "pending");
  sql(asUser(hc, "update public.leave_requests set status = 'approved' where start_date = '2026-12-03';"));
  sql(asUser(admin, "delete from public.leave_requests where start_date = '2026-12-03';"));
  assert.equal(sql("select count(*) from public.leave_requests where start_date = '2026-12-03'"), "0");
});

function connection() {
  const child = spawn("docker", [...dockerArgs, ...psqlArgs], { env: dockerEnv, stdio: ["pipe", "pipe", "pipe"] });
  let output = "", error = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { error += chunk; });
  const done = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", code => resolve({ code, output, error }));
  });
  return { child, done, output: () => output };
}

async function until(predicate, message) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(30);
  }
  assert.fail(message);
}

async function race(firstQuery, secondQuery, rollback = false, isolation = "read committed") {
  const first = connection(), second = connection();
  try {
    first.child.stdin.write(`begin isolation level ${isolation}; ${asUserSettings(employee)} ${firstQuery} select 'first_ready';\n`);
    await until(() => first.output().includes("first_ready"), "first transaction must hold its uncommitted write");
    second.child.stdin.end(`set application_name = 'leave_race_second'; begin isolation level ${isolation}; ${asUserSettings(hc)} ${secondQuery} commit;`);
    await until(() => sql("select count(*) from pg_stat_activity where application_name = 'leave_race_second' and wait_event_type = 'Lock'") === "1", "competing write must wait on the first transaction");
    first.child.stdin.end(rollback ? "rollback;" : "commit;");
    const [a, b] = await Promise.all([first.done, second.done]);
    assert.equal(a.code, 0, a.error);
    if (rollback) assert.equal(b.code, 0, b.error);
    else { assert.notEqual(b.code, 0); assert.match(b.error, isolation === "repeatable read" ? /40001/ : /23P01/); }
    assert.equal(sql("select count(*) from public.leave_requests where start_date = '2026-12-03' and status in ('pending', 'approved')"), "1");
  } finally {
    first.child.stdin.end("rollback;");
    second.child.stdin.end();
    first.child.kill(); second.child.kill();
  }
}
const asUserSettings = id => `set local role authenticated; set local "request.jwt.claim.sub" = '${id}';`;

for (const isolation of ["read committed", "repeatable read"]) {
  test(`concurrent same-session inserts cannot both commit (${isolation})`, async () => {
    // HC may submit only for itself under the existing INSERT policy, so set
    // identity back to the employee for this direct-insert competitor.
    const query = insert({ duration: "half_day", session: "morning" });
    await race(query, `${asUserSettings(employee)} ${query}`, false, isolation);
  });
}
test("concurrent full-day vs half-day cannot both commit", async () => {
  await race(insert(), `${asUserSettings(employee)} ${insert({ duration: "half_day", session: "afternoon" })}`);
});
test("competing insert succeeds if the first transaction rolls back", async () => {
  await race(insert(), `${asUserSettings(employee)} ${insert()}`, true);
});
test("concurrent rejected-to-approved UPDATE vs INSERT cannot both commit", async () => {
  const id = "00000000-0000-4000-8000-000000000006";
  sql(insert({ id, status: "rejected" }));
  await race(insert(), `update public.leave_requests set status = 'approved' where id = '${id}';`);
});

test("migration refuses existing active overlaps without changing historical rows", () => {
  assert.ok(migration, "new migration must exist");
  // Roll the destructive setup back even when the migration fails. The actual
  // application migration is applied twice: clean upgrade above, conflict here.
  rejects(`begin;
    alter table public.leave_requests drop constraint leave_requests_no_active_overlap;
    alter table public.leave_requests drop column duration cascade;
    alter table public.leave_requests drop column session cascade;
    ${insert()} ${insert()}
    ${migration}
    commit;`, "23P01");
  assert.equal(sql(`select to_jsonb(l) - 'duration' - 'session' from public.leave_requests l where id = '${legacyId}'`), legacyBefore);
  assert.equal(sql(`select count(*) from public.leave_requests where id <> '${legacyId}'`), "0");
});

test("HC decision on pending half-day preserves the other session and guards stale decisions", () => {
  const id = "00000000-0000-4000-8000-000000000006";
  sql(asUser(employee, insert({ id, duration: "half_day", session: "morning" }) +
    insert({ duration: "half_day", session: "afternoon" })));
  const pending = `where id = '${id}' and status = 'pending'`;
  const approve = `update public.leave_requests set status = 'approved', approved_by = '${hc}' ${pending} returning id;`;
  assert.equal(sql(asUser(employee, approve)), "");
  assert.equal(sql(asUser(hc, approve)), id);
  assert.equal(sql(asUser(hc, `update public.leave_requests set status = 'rejected' ${pending} returning id;`)), "");
  rejects(asUser(employee, insert({ duration: "half_day", session: "morning" })), "23P01");
  assert.equal(sql("select string_agg(session || ':' || status, ',' order by session) from public.leave_requests where start_date = '2026-12-03'"), "afternoon:pending,morning:approved");
});
