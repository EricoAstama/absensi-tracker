import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { attendanceExportRows, createAttendanceWorkbook } from "./export-xlsx";
import { exportDates } from "./export-period";
import { approvedLeaveForDate, type LeaveRequest } from "./leave";
describe("XLSX export",()=>{it("includes department and summary columns",async()=>{const output=await createAttendanceWorkbook([{name:"User Test",department:"Mailroom",date:"2026-11-05",s1:"07:20",st1:"on_time",s2:"",st2:"absent",s3:"",st3:"absent",s4:"",st4:"absent"}]);expect(output.subarray(0,2).toString()).toBe("PK");const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(new Uint8Array(output).buffer as ArrayBuffer);const sheet=workbook.getWorksheet("Kehadiran");expect(sheet?.columnCount).toBe(15);expect(sheet?.getCell("A2").value).toBe("User Test");expect(sheet?.getCell("B2").value).toBe("Mailroom");expect(sheet?.getCell("L1").value).toBe("Porsi Hadir");expect(sheet?.autoFilter).toBe("A1:O1")})});

describe("period export", () => {
  it.each([ ["day", 1], ["week", 7], ["month", 30] ] as const)("writes every employee and date for %s", async (period, days) => {
    const dates = exportDates("2026-11-19", period);
    const rows = attendanceExportRows(
      [{ id: "a", full_name: "A" }, { id: "b", full_name: "B" }],
      [
        { user_id: "a", date: "2026-11-18", slot_1_time: "2026-11-18T00:15:00Z", slot_1_status: "on_time" },
        { user_id: "a", date: "2026-11-19", slot_1_time: "2026-11-19T01:00:00Z", slot_1_status: "late" },
      ], dates,
    );
    expect(rows).toHaveLength(days * 2);
    expect(rows[rows.length - 2]).toMatchObject({ name: "A", date: "2026-11-19", st1: "late", st2: "absent" });
    expect(rows[rows.length - 1]).toMatchObject({ name: "B", date: "2026-11-19", s1: "", st1: "absent", st2: "absent", st3: "absent", st4: "absent" });
    if (days > 1) expect(rows.find(row => row.name === "A" && row.date === "2026-11-18")?.st1).toBe("on_time");
    const workbook = new ExcelJS.Workbook();
    const output = await createAttendanceWorkbook(rows);
    await workbook.xlsx.load(new Uint8Array(output).buffer as ArrayBuffer);
    const sheet = workbook.getWorksheet("Kehadiran")!;
    expect(sheet.rowCount).toBe(days * 2 + 1);
    expect(sheet.getCell("C2").value).toBe(dates[0]);
    expect(sheet.getCell(`C${sheet.rowCount}`).value).toBe("2026-11-19");
  });
});

describe("approved leave in Excel", () => {
  const leaves: LeaveRequest[] = [
    { user_id: "a", type: "leave", status: "approved", start_date: "2026-11-18", end_date: "2026-11-20", reason: "Liburan" },
    { user_id: "b", type: "sick", status: "pending", start_date: "2026-11-19", end_date: "2026-11-19", reason: "Demam" },
  ];
  it("marks approved days by leave type without absent slot statuses", () => {
    const rows = attendanceExportRows([{ id: "a", full_name: "A" }, { id: "b", full_name: "B" }], [], ["2026-11-19"], leaves);
    expect(rows[0]).toMatchObject({ name: "A", st1: "Cuti", st2: "Cuti", st3: "Cuti", st4: "Cuti" });
    expect(rows[1]).toMatchObject({ name: "B", st1: "absent" });
    expect(approvedLeaveForDate(leaves, "a", "2026-11-19")?.type).toBe("leave");
    expect(approvedLeaveForDate(leaves, "a", "2026-11-18")?.type).toBe("leave");
    expect(approvedLeaveForDate(leaves, "a", "2026-11-20")?.type).toBe("leave");
    expect(approvedLeaveForDate(leaves, "a", "2026-11-21")).toBeUndefined();
    expect(approvedLeaveForDate(leaves, "b", "2026-11-19")).toBeUndefined();
  });
  it("keeps recorded times and labels an early lunch break correctly", () => {
    const rows = attendanceExportRows([{ id: "a", full_name: "A" }], [
      { user_id: "a", date: "2026-11-19", slot_2_time: "2026-11-19T04:50:00Z", slot_2_status: "early_out" },
    ], ["2026-11-19"], leaves);
    expect(rows[0]).toMatchObject({ s2: "11.50", st2: "Istirahat lebih awal", st1: "Cuti" });
  });
  it.each([["permission", "Izin"], ["sick", "Sakit"]] as const)("writes approved %s as %s", (type, label) => {
    const rows = attendanceExportRows([{ id: "a", full_name: "A" }], [], ["2026-11-19"], [
      { user_id: "a", type, status: "approved", start_date: "2026-11-19", end_date: "2026-11-19", reason: "Alasan" },
    ]);
    expect(rows[0].st1).toBe(label);
    expect(rows[0].st4).toBe(label);
  });
  it("adds an Izin & Cuti sheet with requests in the selected period", async () => {
    const workbook = new ExcelJS.Workbook();
    const output = await createAttendanceWorkbook([], [{ name: "A", department: "Pusat Arsip", type: "Cuti", start_date: "2026-11-18", end_date: "2026-11-20", status: "Disetujui", reason: "Liburan" }]);
    await workbook.xlsx.load(new Uint8Array(output).buffer as ArrayBuffer);
    const sheet = workbook.getWorksheet("Izin & Cuti");
    expect(sheet?.getCell("A2").value).toBe("A");
    expect(sheet?.getCell("B2").value).toBe("Pusat Arsip");
    expect(sheet?.getCell("C2").value).toBe("Cuti");
    expect(sheet?.getCell("F2").value).toBe("Disetujui");
    expect(sheet?.autoFilter).toBe("A1:I1");
  });
  it("exports half-day duration, session, and weighted daily summary", async () => {
    const halfDay: LeaveRequest = { user_id: "a", type: "permission", status: "approved", start_date: "2026-11-19", end_date: "2026-11-19", reason: "Urusan", duration: "half_day", session: "morning" };
    const rows = attendanceExportRows([{ id: "a", full_name: "A" }], [{ user_id: "a", date: "2026-11-19", slot_3_time: "2026-11-19T06:00:00Z", slot_4_time: "2026-11-19T10:00:00Z" }], ["2026-11-19"], [halfDay]);
    expect(rows[0]).toMatchObject({ present_portion: 0.5, leave_portion: 0.5, daily_status: "partial_present", st1: "Izin", st3: "on_time" });
    const output = await createAttendanceWorkbook([], [{ name: "A", department: "Head Office", type: "Izin", duration: "Half-Day", session: "Pagi", start_date: "2026-11-19", end_date: "2026-11-19", status: "Disetujui", reason: "Urusan" }]);
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(new Uint8Array(output).buffer as ArrayBuffer);
    const sheet = workbook.getWorksheet("Izin & Cuti")!;
    expect(sheet.getCell("H2").value).toBe("Half-Day");
    expect(sheet.getCell("I2").value).toBe("Pagi");
  });
});
