export const APP_TIME_ZONE = "Asia/Jakarta";

export function jakartaDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function jakartaMinutes(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: APP_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const value = (type: string) => Number(parts.find(part => part.type === type)?.value || 0);
  return value("hour") * 60 + value("minute");
}

export function formatTime(value: string | null | undefined) {
  if (!value) return undefined;
  return new Intl.DateTimeFormat("id-ID", { timeZone: APP_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat("id-ID", { timeZone: APP_TIME_ZONE, day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${value}T12:00:00+07:00`));
}

export function monthRange(date = new Date()) {
  const [year, month] = jakartaDate(date).split("-").map(Number);
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  return { start, nextMonth };
}

function utcDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

function addDays(value: string, days: number) {
  const date = utcDate(value)!;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function weekRange(date = new Date()) {
  const today = jakartaDate(date);
  const day = utcDate(today)!.getUTCDay();
  const start = addDays(today, -(day === 0 ? 6 : day - 1));
  return { start, end: addDays(start, 6) };
}

export function weekRangeFromStart(value: string | undefined, now = new Date()) {
  const current = weekRange(now);
  const candidate = value && utcDate(value);
  if (!candidate || candidate.getUTCDay() !== 1 || value! > current.start) return current;
  return { start: value!, end: addDays(value!, 6) };
}

export function previousWeek(start: string) {
  return addDays(start, -7);
}

export function nextWeek(start: string) {
  return addDays(start, 7);
}
