// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import Employee from "./page";
import Attendance from "./attendance/page";

const { from, router } = vi.hoisted(() => ({ from: vi.fn(), router: { refresh: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/auth", () => ({ getSessionProfile: async () => ({ user: { id: "employee" }, profile: { full_name: "Employee" } }) }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from }) }));
vi.mock("@/components/AttendanceFlow", () => ({ AttendanceFlow: ({ coverage }: { coverage: string }) => <p>Form {coverage}</p> }));
vi.mock("@/components/Topbar", () => ({ Topbar: () => null }));

const date = "2026-12-03";
const evidence = { date, slot_2_time: date + "T11:45:00+07:00", slot_2_photo_url: "https://example.org/selfie", slot_2_status: "early_out" };
function mockQueries(sessions: string[]) {
  from.mockImplementation((table: string) => {
    const data = table === "attendances" ? [evidence] : table === "leave_requests"
      ? sessions.map(session => ({ status: "approved", duration: "half_day", session, start_date: date, end_date: date })) : [];
    const query = {
      select: () => query, eq: () => query, gte: () => query, lt: () => query, lte: () => query, order: () => query,
      maybeSingle: async () => ({ data: data[0] }),
      then: (resolve: (value: unknown) => void) => resolve({ data }),
    };
    return query;
  });
}

afterEach(() => vi.useRealTimers());
it.each([
  [["morning"], "0 / 2", 2, true],
  [["morning","afternoon"], "0 / 0", 4, false],
] as const)("keeps exempt evidence on both pages for %j", async (sessions, count, exempt, showForm) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(evidence.slot_2_time));
  mockQueries([...sessions]);
  const dashboard = document.createElement("div");
  dashboard.innerHTML = renderToStaticMarkup(await Employee());
  expect(dashboard.textContent).toContain(count);
  const card = dashboard.querySelectorAll("article")[1];
  expect(card.textContent).toContain("Slot dibebaskan");
  expect(card.textContent).not.toContain("Istirahat lebih awal");
  expect(card.querySelector("a")?.href).toBe(evidence.slot_2_photo_url);
  expect(dashboard.textContent).toContain("0Hari hadir");
  const attendance = document.createElement("div");
  attendance.innerHTML = renderToStaticMarkup(await Attendance());
  expect(attendance.textContent?.match(/Slot dibebaskan/g)).toHaveLength(exempt);
  expect(attendance.querySelector("a")?.href).toBe(evidence.slot_2_photo_url);
  expect(attendance.textContent?.includes("Form ")).toBe(showForm);
});

it.each([
  [[], ["morning"], "Form none", "Form morning"],
  [["morning","afternoon"], [], "Semua slot dibebaskan", "Form none"],
] as const)("refreshes the open attendance page once at Jakarta midnight from %j to %j", async (before, after, previous, next) => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(new Date("2026-12-03T23:59:59+07:00"));
  mockQueries([...before]);
  const host = document.createElement("div");
  const root = createRoot(host);
  router.refresh.mockReset();
  try {
    await act(async () => root.render(await Attendance()));
    expect(host.textContent).toContain(previous);
    mockQueries([...after]);
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(router.refresh).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await act(async () => root.render(await Attendance()));
    expect(host.textContent).toContain(next);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
