// Isolated PostgreSQL integration tests: no remote URL, credentials or published port.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const container = `absensi-attendance-test-${process.pid}`;
const dockerArgs = ["--host=unix:///var/run/docker.sock"];
const dockerEnv = { ...process.env };
for (const key of ["DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) delete dockerEnv[key];
function docker(args, input) {
  return execFileSync("docker", [...dockerArgs, ...args], { env: dockerEnv, input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 60000 }).trim();
}
const psqlArgs = ["exec", "-i", container, "psql", "-X", "-U", "postgres", "-d", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"];
const sql = query => docker(psqlArgs, query);
const employee = "00000000-0000-4000-8000-000000000001";
const hc = "00000000-0000-4000-8000-000000000002";
const admin = "00000000-0000-4000-8000-000000000003";
const photo = `https://res.cloudinary.com/demo/image/upload/v123/absensi/${employee}/selfie.jpg`;
const rpc = (lat = "-6.2", lng = "106.8", url = `'${photo}'`) => `public.record_attendance(${lat}, ${lng}, ${url})`;
const settings = (time = "07:30:00", user = employee) => `set local role authenticated; set local "request.jwt.claim.sub" = '${user}'; set local "test.attendance_time" = '2026-12-03T${time}+07:00';`;
const signature = "public.record_attendance(double precision,double precision,text)";
const policySnapshot = () => sql("select jsonb_agg(to_jsonb(p) order by policyname) from pg_policies p where schemaname = 'public' and tablename = 'attendances'");
let originalFunction, testFunction, legacyBefore, policiesBefore, priorBreakFunction;

function rejects(query, code, message) {
  assert.throws(() => sql(query), error => {
    assert.match(String(error.stderr), new RegExp(`ERROR: +${code}:`));
    if (message) assert.ok(String(error.stderr).includes(message), String(error.stderr));
    return true;
  });
}

before(async () => {
  docker(["run", "--rm", "-d", "--name", container, "--network", "none", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:17", "-c", "wal_level=logical"]);
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { docker(["exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]); ready = true; break; } catch { await delay(100); }
  }
  assert.ok(ready, "local PostgreSQL must become ready");
  sql(`create role authenticated nologin; create role anon nologin;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    grant usage on schema auth to authenticated, anon;
    create publication supabase_realtime;`);
  const files = readdirSync(`${root}supabase/migrations`).filter(name => name.endsWith(".sql")).sort();
  for (const name of files.filter(name => name <= "0014_half_day_leave.sql")) sql(readFileSync(`${root}supabase/migrations/${name}`, "utf8"));
  sql(`insert into auth.users values ('${employee}'), ('${hc}'), ('${admin}');
    insert into public.profiles(id, full_name, role) values
      ('${employee}', 'Employee', 'employee'), ('${hc}', 'HC Admin', 'hc_admin'), ('${admin}', 'Super Admin', 'superadmin');
    grant usage on schema public to authenticated, anon;
    grant select, insert, update, delete on public.attendances to authenticated, anon;
    insert into public.company_locations(name, latitude, longitude, radius_meters) values ('Office', -6.2, 106.8, 100);
    insert into public.attendances(user_id, date, slot_1_time, slot_1_photo_url, slot_1_status)
      values ('${employee}', '2026-11-16', '2026-11-16T07:35:00+07:00', '${photo}', 'late');`);
  legacyBefore = sql("select to_jsonb(a) from public.attendances a where date = '2026-11-16'");
  policiesBefore = policySnapshot();
  for (const name of files.filter(name => name >= "0015")) {
    if (name.endsWith("_extend_break_slot_boundaries.sql")) priorBreakFunction = sql(`select pg_get_functiondef('${signature}'::regprocedure)`);
    sql(`begin; ${readFileSync(`${root}supabase/migrations/${name}`, "utf8")} commit;`);
  }
  originalFunction = sql(`select pg_get_functiondef('${signature}'::regprocedure)`);
  // Deterministic boundary tests instrument ONLY this disposable database.
  // No clock parameter, override, setting or test function ships in migrations.
  assert.equal((originalFunction.match(/clock_timestamp\(\)/g) || []).length, 1);
  sql(`create schema test_clock;
    create function test_clock.now() returns timestamptz language sql volatile as
      $$select current_setting('test.attendance_time')::timestamptz$$;`);
  testFunction = originalFunction.replace("clock_timestamp()", "test_clock.now()");
  sql(testFunction);
}, { timeout: 60000 });
after(() => { docker(["rm", "-f", container]); });
beforeEach(() => { sql("delete from public.attendances where date <> '2026-11-16'; delete from public.leave_requests;"); });

test("break migration changes only the three minute bounds of the existing RPC", () => {
  assert.ok(priorBreakFunction);
  assert.equal(originalFunction, priorBreakFunction
    .replace("v_minutes > 750", "v_minutes > 765")
    .replace("between 571 and 750", "between 571 and 765")
    .replace("v_minutes <= 735", "v_minutes <= 765"));
});

test("migration preserves every historical attendance value and RLS policy", () => {
  assert.equal(sql("select to_jsonb(a) from public.attendances a where date = '2026-11-16'"), legacyBefore);
  assert.equal(policySnapshot(), policiesBefore);
});

for (const time of ["00:00:00", "04:59:59.999999"]) {
  test(`RPC rejects ${time} WIB without creating attendance`, () => {
    rejects(`begin; ${settings(time)} select ${rpc()}; commit;`, "23514", "attendance_outside_window");
    assert.equal(sql("select count(*) from public.attendances where date = '2026-12-03'"), "0");
  });
}

for (const [time, slot, status, late] of [
  ["05:00:00", 1, "on_time", 0], ["07:30:00", 1, "on_time", 0],
  ["07:40:59.999999", 1, "on_time", 0], ["07:41:00", 1, "late", 11],
  ["07:45:59", 1, "late", 15], ["09:30:59.999999", 1, "late", 120],
  ["09:31:00", 2, "early_out", 0], ["11:59:59.999999", 2, "early_out", 0],
  ["12:00:00", 2, "on_time", 0], ["12:15:59.999999", 2, "on_time", 0],
  ["12:16:00", 2, "on_time", 0], ["12:30:00", 2, "on_time", 0],
  ["12:45:59", 2, "on_time", 0], ["12:45:59.999999", 2, "on_time", 0],
  ["12:46:00", 3, "on_time", 0], ["13:00:00", 3, "on_time", 0],
  ["13:10:59.999999", 3, "on_time", 0], ["13:11:00", 3, "late", 11],
  ["13:25:59", 3, "late", 25], ["14:30:59.999999", 3, "late", 90],
  ["14:31:00", 4, "early_out", 0], ["16:29:59.999999", 4, "early_out", 0],
  ["16:30:00", 4, "on_time", 0], ["16:30:59.999999", 4, "on_time", 0],
  ["16:31:00", 4, "overtime", 0], ["23:59:59.999999", 4, "overtime", 0],
]) {
  test(`${time} WIB: slot ${slot}, ${status}, ${late} minutes late`, () => {
    const [response, stored] = sql(`begin; set local timezone = 'America/New_York'; ${settings(time)}
      select ${rpc()};
      select jsonb_build_object('time', slot_${slot}_time, 'status', slot_${slot}_status,
        'photo', slot_${slot}_photo_url, 'date', date) from public.attendances where date = '2026-12-03'; commit;`).split("\n").map(JSON.parse);
    assert.equal(response.slot, slot);
    assert.equal(response.status, status);
    assert.equal(response.late_minutes, late);
    assert.equal(stored.status, status);
    assert.equal(stored.photo, photo);
    assert.equal(stored.date, "2026-12-03");
    assert.equal(stored.time, response.time);
    assert.equal(new Date(response.time).getTime(), new Date(`2026-12-03T${time}+07:00`).getTime());
  });
}

test("overtime never rewrites a late arrival or its evidence", () => {
  sql(`begin; ${settings("07:41:00")} select ${rpc()}; commit;`);
  const before = sql("select jsonb_build_array(slot_1_time, slot_1_status, slot_1_photo_url, slot_1_lat, slot_1_lng) from public.attendances where date = '2026-12-03'");
  sql(`begin; ${settings("17:00:00")} select ${rpc()}; commit;`);
  assert.equal(sql("select jsonb_build_array(slot_1_time, slot_1_status, slot_1_photo_url, slot_1_lat, slot_1_lng) from public.attendances where date = '2026-12-03'"), before);
  assert.equal(sql("select slot_4_status from public.attendances where date = '2026-12-03'"), "overtime");
});

test("duplicate taps cannot overwrite any recorded slot evidence", () => {
  sql(`begin; ${settings()} select ${rpc()}; commit;`);
  const before = sql("select to_jsonb(a) from public.attendances a where date = '2026-12-03'");
  rejects(`begin; ${settings("08:00:00")} select ${rpc("-6.20001", "106.80001", `'${photo.replace("selfie", "different")}'`)}; commit;`, "23514", "attendance_slot_already_recorded");
  assert.equal(sql("select to_jsonb(a) from public.attendances a where date = '2026-12-03'"), before);
});

for (const [args, code, message] of [
  [["null", "106.8"], "22023", "invalid_coordinates"],
  [["91", "106.8"], "22023", "invalid_coordinates"],
  [["-6.2", "181"], "22023", "invalid_coordinates"],
  [["0", "0"], "22023", "outside_geofence"],
  [["-6.2", "106.8", "null"], "22023", "invalid_photo_url"],
  [["-6.2", "106.8", "'https://example.test/selfie.jpg'"], "22023", "invalid_photo_url"],
  [["-6.2", "106.8", `'${photo.replace(employee, hc)}'`], "22023", "invalid_photo_url"],
]) {
  test(`retains ${message}: ${args.join(",")}`, () => {
    rejects(`begin; ${settings()} select ${rpc(...args)}; commit;`, code, message);
    assert.equal(sql("select count(*) from public.attendances where date = '2026-12-03'"), "0");
  });
}

test("authorization, function permissions and employee direct-write restrictions remain", () => {
  for (const user of [hc, admin, ""]) rejects(`begin; ${settings("07:30:00", user)} select ${rpc()}; commit;`, "42501", "attendance_employee_only");
  rejects(`set role anon; select ${rpc()};`, "42501");
  rejects(`begin; ${settings()} insert into public.attendances(user_id, date) values ('${employee}', '2026-12-03'); commit;`, "42501");
  sql(`begin; ${settings()} select ${rpc()}; commit;`);
  sql(`begin; ${settings()} update public.attendances set slot_1_time = now(), slot_1_status = 'on_time'; commit;`);
  assert.equal(sql("select slot_1_time = '2026-12-03T07:30:00+07:00'::timestamptz from public.attendances where date = '2026-12-03'"), "t");
  assert.equal(sql(`select proargnames::text from pg_proc where oid = '${signature}'::regprocedure`), "{p_latitude,p_longitude,p_photo_url}");
});

test("approved full-day leave still exempts attendance; pending/rejected do not", () => {
  for (const status of ["pending", "rejected", "approved"]) {
    sql(`delete from public.leave_requests; delete from public.attendances where date = '2026-12-03';
      insert into public.leave_requests(user_id, type, start_date, end_date, reason, attachment_url, status)
      values ('${employee}', 'leave', '2026-12-02', '2026-12-04', 'Family appointment', '${photo}', '${status}');`);
    if (status === "approved") rejects(`begin; ${settings()} select ${rpc()}; commit;`, "23514", "attendance_exempt_approved_leave");
    else sql(`begin; ${settings()} select ${rpc()}; commit;`);
  }
});

test("uninstrumented production RPC ignores a client-provided clock setting", () => {
  sql(originalFunction);
  try {
    // In one transaction, trap only the expected closed-window error. The
    // returned instant must come from the real server, not the fake setting.
    const result = JSON.parse(sql(`begin; ${settings("00:00:00")}
      do $$declare r jsonb; begin
        begin r := ${rpc()}; exception when check_violation then
          if sqlerrm <> 'attendance_outside_window' then raise; end if;
          r := jsonb_build_object('closed', true);
        end;
        perform set_config('test.result', r::text, true);
      end$$;
      select jsonb_build_object('result', current_setting('test.result')::jsonb,
        'before', transaction_timestamp(), 'after', clock_timestamp()); rollback;`));
    if (result.result.closed) {
      const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", hourCycle: "h23" }).format(new Date(result.after)));
      assert.ok(hour < 5);
    } else {
      assert.ok(new Date(result.result.time) >= new Date(result.before));
      assert.ok(new Date(result.result.time) <= new Date(result.after));
    }
  } finally { sql(testFunction); }
});

function connection() {
  const child = spawn("docker", [...dockerArgs, ...psqlArgs], { env: dockerEnv, stdio: ["pipe", "pipe", "pipe"] });
  let output = "", error = "";
  child.stdout.on("data", data => { output += data; }); child.stderr.on("data", data => { error += data; });
  const done = new Promise((resolve, reject) => { child.on("error", reject); child.on("close", code => resolve({ code, output, error })); });
  return { child, done, output: () => output };
}
async function until(predicate, message) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) { if (predicate()) return; await delay(30); }
  assert.fail(message);
}

test("two concurrent taps for the same slot cannot both succeed", async () => {
  const first = connection(), second = connection();
  try {
    first.child.stdin.write(`begin; ${settings()} select ${rpc()}; select 'first_ready';\n`);
    await until(() => first.output().includes("first_ready"), "first RPC must hold its write");
    second.child.stdin.end(`set application_name = 'attendance_race_second'; begin; ${settings()} select ${rpc()}; commit;`);
    await until(() => sql("select count(*) from pg_stat_activity where application_name = 'attendance_race_second' and wait_event_type = 'Lock'") === "1", "second RPC must wait");
    first.child.stdin.end("commit;");
    const [a, b] = await Promise.all([first.done, second.done]);
    assert.equal(a.code, 0, a.error);
    assert.notEqual(b.code, 0); assert.match(b.error, /attendance_slot_already_recorded/);
    assert.equal(sql("select count(*) from public.attendances where date = '2026-12-03' and slot_1_time is not null"), "1");
  } finally { first.child.stdin.end(); second.child.stdin.end(); first.child.kill(); second.child.kill(); }
});

const halfLeave = (session, status = "approved") => `insert into public.leave_requests
  (user_id,type,start_date,end_date,reason,attachment_url,status,duration,session)
  values ('${employee}','leave','2026-12-03','2026-12-03','Family appointment','${photo}','${status}','half_day','${session}')`;
for (const [session, time, slot] of [
  ["morning","11:29:59",null], ["morning","11:30:00",3], ["morning","11:45:00",3],
  ["afternoon","12:20:00",2], ["afternoon","12:45:59",2], ["afternoon","12:46:00",null],
]) {
  test(`${session} leave at ${time} resolves to ${slot}`, () => {
    sql(halfLeave(session));
    const query = `begin; ${settings(time)} select ${rpc()}; commit;`;
    if (slot === null) rejects(query, "23514", "attendance_exempt_approved_leave");
    else assert.equal(JSON.parse(sql(query)).slot, slot);
  });
}
test("approval preserves all original evidence and two approvals exempt every slot", () => {
  sql(halfLeave("morning","pending"));
  sql(`begin; ${settings("11:45:00")} select ${rpc()}; commit;`);
  const row = () => sql("select to_jsonb(a) from public.attendances a where date = '2026-12-03'");
  const before = row();
  sql("update public.leave_requests set status = 'approved'");
  sql(halfLeave("afternoon"));
  rejects(`begin; ${settings("13:00:00")} select ${rpc()}; commit;`, "23514", "attendance_exempt_approved_leave");
  assert.equal(row(), before);
});
for (const isolation of ["read committed","repeatable read","serializable"]) {
  test(`tap waits for an in-flight approval under ${isolation}`, async () => {
    sql(halfLeave("morning","pending"));
    const a = connection(), b = connection();
    try {
      a.child.stdin.write("begin; update public.leave_requests set status='approved'; select 'holding';\n");
      await until(() => a.output().includes("holding"), "approval holds transaction");
      b.child.stdin.end(`set application_name='context_wait'; begin isolation level ${isolation}; ${settings("11:45:00")} select ${rpc()}; commit;`);
      await until(() => sql("select count(*) from pg_stat_activity where application_name='context_wait' and wait_event_type='Lock'") === "1", "tap must wait for approval");
      a.child.stdin.end("commit;");
      const [first, second] = await Promise.all([a.done,b.done]);
      assert.equal(first.code, 0, first.error);
      if (isolation === "read committed") {
        assert.equal(second.code, 0, second.error);
        assert.equal(JSON.parse(second.output).slot, 3);
      } else assert.match(second.error, /40001/);
    } finally { a.child.kill(); b.child.kill(); }
  });
}

test("approval waits for a tap and leaves its recorded slot untouched", async () => {
  sql(halfLeave("morning","pending"));
  const a = connection(), b = connection();
  try {
    a.child.stdin.write(`begin; ${settings("11:45:00")} select ${rpc()}; select 'holding';\n`);
    await until(() => a.output().includes("holding"), "tap holds transaction");
    b.child.stdin.end("set application_name='approval_wait'; update public.leave_requests set status='approved';");
    await until(() => sql("select count(*) from pg_stat_activity where application_name='approval_wait' and wait_event_type='Lock'") === "1", "approval must wait for tap");
    a.child.stdin.end("commit;");
    for (const result of await Promise.all([a.done,b.done])) assert.equal(result.code, 0, result.error);
    assert.equal(sql(`select slot_2_photo_url = '${photo}' and slot_2_time = '2026-12-03T11:45:00+07:00'
      and slot_2_status='early_out' and slot_3_time is null from public.attendances where date='2026-12-03'`), "t");
  } finally { a.child.kill(); b.child.kill(); }
});

test("account deletion cleans up its guard and cascading leaves", () => {
  sql(halfLeave("morning"));
  assert.equal(sql(`begin; delete from public.profiles where id='${employee}';
    select (select count(*) from attendance_private.employee_guards where user_id='${employee}')
      + (select count(*) from public.leave_requests where user_id='${employee}'); rollback;`), "0");
  rejects(`set role authenticated; select attendance_private.lock_employee('${employee}');`, "42501");
});
