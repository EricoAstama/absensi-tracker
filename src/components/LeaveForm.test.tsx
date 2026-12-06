// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LeaveForm } from "./LeaveForm";
import { AdminLeaveList } from "./AdminLeaveList";

const { insert, refresh, update } = vi.hoisted(() => ({ insert: vi.fn(), refresh: vi.fn(), update: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({
  auth: { getUser: async () => ({ data: { user: { id: "employee" } } }) },
  from: () => ({ insert, update }),
}) }));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  refresh.mockClear();
  update.mockReset();
  insert.mockReset().mockResolvedValue({ error: null });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function field(name: string) {
  const element = host.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="${name}"]`);
  expect(element, name).toBeTruthy();
  return element!;
}
async function change(name: string, value: string) {
  const element = field(name);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!;
  await act(async () => {
    setter.call(element, value);
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
it.each(["full_day", "morning", "afternoon"])("submits %s with required watermarked evidence and pending status", async choice => {
  await act(async () => root.render(<LeaveForm employeeName="Rina"/>));
  expect(field("duration").value).toBe("full_day");
  expect(host.querySelector('[name="session"]')).toBeNull();
  await change("type", "sick");
  await change("start_date", "2026-12-04");
  await change("end_date", "2026-12-07");
  if (choice !== "full_day") {
    await change("duration", "half_day");
    expect(field("end_date").value).toBe("2026-12-04");
    expect(field("session").required).toBe(true);
    await change("session", choice);
    await change("start_date", "2026-12-05");
    expect(field("end_date").value).toBe("2026-12-05");
  } else {
    await change("duration", "half_day");
    await change("session", "morning");
    await change("duration", "full_day");
    expect(host.querySelector('[name="session"]')).toBeNull();
    await change("end_date", "2026-12-07");
  }
  await change("reason", "Kontrol kesehatan");
  const photo = field("attachment");
  expect(photo.required).toBe(true);
  Object.defineProperty(photo, "files", { value: [new File(["source"], "photo.jpg", { type: "image/jpeg" })] });
  URL.createObjectURL = vi.fn(() => "blob:photo"); URL.revokeObjectURL = vi.fn();
  vi.stubGlobal("Image", class {
    naturalWidth = 300; naturalHeight = 300; onload?: () => void;
    set src(_url: string) { queueMicrotask(() => this.onload?.()); }
  });
  const fillText = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage() {}, fillRect() {}, fillText, createLinearGradient: () => ({ addColorStop() {} }),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(new Blob(["marked"])));
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, json: async () => url.startsWith("/") ?
    { timestamp: 1, cloudName: "demo" } : { secure_url: "https://example.test/marked.jpg" } })));
  await act(async () => photo.dispatchEvent(new Event("change", { bubbles: true })));
  // jsdom does not populate the native file selection when setting FileList in tests.
  vi.spyOn(HTMLFormElement.prototype, "reportValidity").mockReturnValue(true);
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(fillText.mock.calls.map(call => call[0])).toContain("Rina");
  expect(insert).toHaveBeenCalledWith({
    user_id: "employee", status: "pending", type: "sick", reason: "Kontrol kesehatan",
    attachment_url: "https://example.test/marked.jpg", duration: choice === "full_day" ? "full_day" : "half_day",
    session: choice === "full_day" ? null : choice, start_date: choice === "full_day" ? "2026-12-04" : "2026-12-05",
    end_date: choice === "full_day" ? "2026-12-07" : "2026-12-05",
  });
  await act(async () => host.querySelector("button")!.click());
  expect(field("duration").value).toBe("full_day");
  expect(field("start_date").value).toBe("");
});
it("renders HC decision details for an afternoon request", async () => {
  await act(async () => root.render(<AdminLeaveList items={[{
    id: "request", type: "leave", duration: "half_day", session: "afternoon", status: "pending",
    start_date: "2026-12-04", end_date: "2026-12-04", reason: "Family appointment", rejection_note: null,
    attachment_url: "https://example.test/evidence.jpg", profile: { full_name: "Rina", department: "IT" },
  }]}/>));
  for (const text of ["Cuti", "Half-Day", "Siang", "2026-12-04", "Family appointment", "Tolak", "Setujui"]) expect(host.textContent).toContain(text);
  expect(host.querySelector("a")?.href).toBe("https://example.test/evidence.jpg");
});

it.each(["approved", "rejected"] as const)("sends a conditional HC %s decision and reports a stale request", async status => {
  const eq = vi.fn().mockReturnThis();
  update.mockReturnValue({ eq, select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) });
  vi.spyOn(window, "prompt").mockReturnValue("Jadwal tidak sesuai");
  await act(async () => root.render(<AdminLeaveList items={[{
    id: "request", type: "permission", duration: "full_day", session: null, status: "pending",
    start_date: "2026-12-04", end_date: "2026-12-08", reason: "Family appointment", rejection_note: null,
    attachment_url: null, profile: null,
  }]}/>));
  expect(host.textContent).toContain("Full-Day");
  const label = status === "approved" ? "Setujui" : "Tolak";
  const button = [...host.querySelectorAll("button")].find(element => element.textContent === label)!;
  await act(async () => button.click());
  expect(update).toHaveBeenCalledWith({ status, approved_by: "employee", rejection_note: status === "approved" ? null : "Jadwal tidak sesuai" });
  expect(eq.mock.calls).toEqual([["id", "request"], ["status", "pending"]]);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("sudah diproses");
  expect(refresh).toHaveBeenCalledOnce();
});
