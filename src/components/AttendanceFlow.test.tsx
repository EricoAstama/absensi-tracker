// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaveCoverage } from "@/lib/leave";
import { AttendanceFlow } from "./AttendanceFlow";

const { rpc, refresh, from } = vi.hoisted(() => ({ rpc: vi.fn(), refresh: vi.fn(), from: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({
  auth: { getUser: async () => ({ data: { user: { id: "employee" } } }) }, from, rpc,
}) }));

let host: HTMLDivElement, root: Root;
let finishUpload: (response: unknown) => void;
const at = (time: string) => new Date(`2026-12-03T${time}+07:00`);
const photoUrl = "https://res.cloudinary.com/demo/image/upload/absensi/employee/selfie.jpg";

async function click(text: string) {
  const button = [...host.querySelectorAll("button")].find(button => button.textContent?.includes(text));
  expect(button, `button ${text}`).toBeDefined();
  await act(async () => { button!.click(); });
}

async function mount(initialAttendance = {}, coverage: LeaveCoverage = "none") {
  await act(async () => { root.render(<AttendanceFlow initialAttendance={initialAttendance} initialDate="2026-12-03" coverage={coverage} />); });
}

async function prepareSelfie() {
  await click("Verifikasi lokasi");
  await click("Aktifkan kamera");
  const video = host.querySelector("video")!;
  Object.defineProperty(video, "videoWidth", { value: 640 });
  Object.defineProperty(video, "videoHeight", { value: 480 });
  await act(async () => { video.dispatchEvent(new Event("loadedmetadata")); });
  await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="Ambil foto"]')!.click(); });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(at("09:30:58"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  rpc.mockReset(); refresh.mockReset(); from.mockReset();
  from.mockImplementation((table: string) => {
    const query = {
      select: () => query, eq: () => query, lte: () => query, gte: () => query, limit: () => query,
      maybeSingle: async () => ({ data: null, error: null }),
      order: async () => ({ data: table === "company_locations" ? [
        { id: "office", name: "Kantor", latitude: -6.2, longitude: 106.8, radius_meters: 100 },
      ] : [], error: null }),
    };
    return query;
  });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/cloudinary-sign") return { ok: true, json: async () => ({ apiKey: "key", timestamp: 1, signature: "sig", folder: "absensi/employee", cloudName: "demo" }) };
    return new Promise(resolve => { finishUpload = resolve; });
  }));
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
    getCurrentPosition: (success: PositionCallback) => success({ coords: { latitude: -6.2, longitude: 106.8, accuracy: 5 } } as GeolocationPosition),
  } });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
    getUserMedia: async () => ({ getTracks: () => [{ stop: vi.fn() }] }),
  } });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ translate() {}, scale() {}, drawImage() {} } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(new Blob(["selfie"], { type: "image/jpeg" })));
  URL.createObjectURL = vi.fn(() => "blob:selfie");
  URL.revokeObjectURL = vi.fn();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
});

describe("attendance window and server confirmation", () => {
  it("does not guess a normal slot while waiting for new-date coverage", async () => {
    vi.setSystemTime(new Date("2026-12-04T11:45:00+07:00"));
    await mount();
    expect(host.textContent).not.toContain("Keluar istirahat");
    expect(host.textContent).toContain("Menunggu jadwal dari server");
    expect(host.textContent).toContain("Aktifkan kamera");
    await act(async () => {
      root.render(<AttendanceFlow initialAttendance={{}} initialDate="2026-12-04" coverage="morning"/>);
    });
    expect(host.textContent).toContain("Masuk setelah istirahat");
  });

  it.each([
    ["none", "12:30:00", "Keluar istirahat", "09:31–12:45"],
    ["none", "12:45:59", "Keluar istirahat", "09:31–12:45"],
    ["none", "12:46:00", "Masuk setelah istirahat", "12:46–14:30"],
    ["morning", "11:30:00", "Masuk setelah istirahat", "11:30–14:30"],
    ["afternoon", "12:45:59", "Keluar istirahat", "09:31–12:45"],
  ] as const)("shows the %s contextual estimate", async (coverage, time, name, window) => {
    vi.setSystemTime(at(time));
    await mount({}, coverage);
    expect(host.textContent).toContain(name);
    expect(host.textContent).toContain(window);
  });

  it("does not estimate Slot 3 for afternoon leave after 12:45:59", async () => {
    vi.setSystemTime(at("12:46:00"));
    await mount({}, "afternoon");
    expect(host.textContent).toContain("Tidak ada slot aktif");
    expect(host.textContent).toContain("05:00–12:45 WIB");
    expect(host.textContent).not.toContain("Masuk setelah istirahat");
  });

  it("updates the informational closed-window estimate automatically at 05:00", async () => {
    vi.setSystemTime(at("04:59:59"));
    await mount();
    expect(host.textContent).toContain("05:00");
    expect(host.querySelector("video")).toBeNull();
    expect([...host.querySelectorAll("button")].some(button => button.textContent?.includes("Aktifkan kamera") && !button.disabled)).toBe(true);
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(host.textContent).toContain("Masuk pagi");
    expect([...host.querySelectorAll("button")].some(button => button.textContent?.includes("Aktifkan kamera") && !button.disabled)).toBe(true);
  });

  it("allows the server to accept a tap when the device clock is before opening", async () => {
    vi.setSystemTime(at("04:59:00"));
    await mount(); await prepareSelfie();
    rpc.mockResolvedValue({ data: { slot: 1, time: at("05:01:00").toISOString(), status: "on_time", late_minutes: 0 }, error: null });
    await click("Kirim presensi");
    await act(async () => { finishUpload({ ok: true, json: async () => ({ secure_url: photoUrl }) }); });
    expect(host.textContent).toContain("Presensi berhasil");
    expect(host.textContent).toContain("05.01");
  });

  it("does not block the server's next slot because the device estimates a recorded slot", async () => {
    await mount({ slot_1_time: at("07:30:00").toISOString() });
    await prepareSelfie();
    rpc.mockResolvedValue({ data: { slot: 2, time: at("09:31:00").toISOString(), status: "early_out", late_minutes: 0 }, error: null });
    await click("Kirim presensi");
    await act(async () => { finishUpload({ ok: true, json: async () => ({ secure_url: photoUrl }) }); });
    expect(host.textContent).toContain("Presensi berhasil");
    expect(host.textContent).toContain("Keluar istirahat");
  });

  it("moves from a locked slot to the next slot without a page reload", async () => {
    await mount({ slot_1_time: at("07:30:00").toISOString() });
    expect(host.textContent).toContain("Slot sudah tercatat");
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(host.textContent).toContain("Keluar istirahat");
    expect(host.textContent).not.toContain("Slot sudah tercatat");
  });

  it("uses the RPC slot and status when upload crosses a slot boundary", async () => {
    await mount(); await prepareSelfie();
    rpc.mockResolvedValue({ data: { slot: 2, time: at("09:31:01").toISOString(), status: "early_out", late_minutes: 0 }, error: null });
    await click("Kirim presensi");
    await act(async () => {
      vi.advanceTimersByTime(3000);
      finishUpload({ ok: true, json: async () => ({ secure_url: photoUrl }) });
    });
    expect(host.textContent).toContain("Keluar istirahat");
    expect(host.textContent).toContain("Istirahat lebih awal");
    expect(host.textContent).toContain("Presensi berhasil");
    expect(rpc).toHaveBeenCalledWith("record_attendance", { p_latitude: -6.2, p_longitude: 106.8, p_photo_url: photoUrl });
  });

  it("displays server lateness even if the browser estimates another slot", async () => {
    await mount(); await prepareSelfie();
    rpc.mockResolvedValue({ data: { slot: 3, time: at("13:11:00").toISOString(), status: "late", late_minutes: 11 }, error: null });
    await click("Kirim presensi");
    await act(async () => { finishUpload({ ok: true, json: async () => ({ secure_url: photoUrl }) }); });
    expect(host.textContent).toContain("Masuk setelah istirahat");
    expect(host.textContent).toContain("Terlambat");
    expect(host.textContent).toContain("11 menit");
  });

  it("explains a server rejection if upload ends outside the allowed window", async () => {
    vi.setSystemTime(at("23:59:59"));
    await mount(); await prepareSelfie();
    rpc.mockResolvedValue({ data: null, error: { message: "attendance_outside_window" } });
    await click("Kirim presensi");
    await act(async () => {
      vi.advanceTimersByTime(2000);
      finishUpload({ ok: true, json: async () => ({ secure_url: photoUrl }) });
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("05:00");
    expect(host.textContent).not.toContain("Presensi berhasil");
  });
});
