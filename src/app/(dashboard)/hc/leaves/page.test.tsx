import { beforeEach, expect, it, vi } from "vitest";
import Leaves from "./page";

const { query, from } = vi.hoisted(() => {
  const query = {
    select: vi.fn(), eq: vi.fn(), in: vi.fn(), lte: vi.fn(), gte: vi.fn(),
    order: vi.fn(), range: vi.fn(),
  };
  const from = vi.fn(() => query);
  return { query, from };
});
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from }) }));
vi.mock("@/components/DashboardRefresh", () => ({ DashboardRefresh: () => null }));
vi.mock("@/components/Topbar", () => ({ Topbar: () => null }));
vi.mock("@/components/AdminLeaveList", () => ({ AdminLeaveList: () => null }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T00:00:00Z"));
  for (const method of ["select", "eq", "in", "lte", "gte", "order"]) query[method].mockReset().mockReturnValue(query);
  query.range.mockReset().mockResolvedValue({ data: [], count: 0, error: null });
  from.mockClear();
});

it("loads pending requests regardless of leave week and paginates beyond the old 100-row limit", async () => {
  await Leaves({ searchParams: Promise.resolve({ page: "5" }) });
  expect(from).toHaveBeenCalledWith("leave_requests");
  expect(query.eq).toHaveBeenCalledWith("status", "pending");
  expect(query.lte).not.toHaveBeenCalled();
  expect(query.gte).not.toHaveBeenCalled();
  expect(query.order).toHaveBeenNthCalledWith(1, "created_at", { ascending: false });
  expect(query.range).toHaveBeenCalledWith(100, 124);
  vi.useRealTimers();
});

it("includes a decided leave spanning two weeks in each history query", async () => {
  await Leaves({ searchParams: Promise.resolve({ tab: "history", week: "2026-11-30" }) });
  expect(query.in).toHaveBeenCalledWith("status", ["approved", "rejected"]);
  expect(query.lte).toHaveBeenCalledWith("start_date", "2026-12-06");
  expect(query.gte).toHaveBeenCalledWith("end_date", "2026-11-30");
  await Leaves({ searchParams: Promise.resolve({ tab: "history", week: "2026-12-07" }) });
  expect(query.lte).toHaveBeenLastCalledWith("start_date", "2026-12-13");
  expect(query.gte).toHaveBeenLastCalledWith("end_date", "2026-12-07");
  vi.useRealTimers();
});
