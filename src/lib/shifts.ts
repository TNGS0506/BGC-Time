import { AttendanceRecord, ShiftTemplate } from '../data/timelyData';

/** Asia/Ulaanbaatar is UTC+8 all year. */
const UB_OFFSET_MS = 8 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const MINUTE_MS = 60 * 1000;

function dateStr(ubMs: number): string {
  return new Date(ubMs).toISOString().slice(0, 10);
}

export function ubDateStr(utcMs: number): string {
  return dateStr(utcMs + UB_OFFSET_MS);
}

/** Returns null when nobody has assigned a (known) shift to the person yet. */
export function findShift(
  shifts: ShiftTemplate[],
  shiftId: string | null | undefined,
): ShiftTemplate | null {
  return shifts.find((s) => s.id === shiftId) ?? null;
}

/**
 * The date a shift belongs to is the date it started. A night guard who acts
 * between midnight and noon is still on the shift that began the evening before.
 */
export function shiftWorkDate(utcMs: number, shift: ShiftTemplate | null): string {
  const ubMs = utcMs + UB_OFFSET_MS;
  const isAfterMidnight = shift?.crossesMidnight && new Date(ubMs).getUTCHours() < 12;
  return dateStr(isAfterMidnight ? ubMs - DAY_MS : ubMs);
}

/** Scheduled start and end of the shift that starts on workDate, in UTC milliseconds. */
export function shiftBounds(
  workDate: string,
  shift: ShiftTemplate,
): { startMs: number; endMs: number } {
  const startMs = Date.parse(`${workDate}T${shift.startTime}:00+08:00`);
  let endMs = Date.parse(`${workDate}T${shift.endTime}:00+08:00`);
  if (endMs <= startMs) endMs += DAY_MS;
  return { startMs, endMs };
}

export function scheduledWorkMinutes(shift: ShiftTemplate): number {
  const { startMs, endMs } = shiftBounds('2026-01-01', shift);
  return Math.max(0, (endMs - startMs) / MINUTE_MS - shift.breakMinutes);
}

/**
 * Minutes late, counted from the shift start once the grace period has passed.
 * Late minutes reduce pay, so cases that cannot be judged count as 0: no assigned
 * shift, or a clock-in after the shift ended (the guard is covering another shift).
 */
export function lateMinutes(
  clockInMs: number,
  workDate: string,
  shift: ShiftTemplate | null,
  graceMinutes: number,
): number {
  if (!shift) return 0;
  const { startMs, endMs } = shiftBounds(workDate, shift);
  if (clockInMs >= endMs) return 0;
  const late = Math.floor((clockInMs - startMs) / MINUTE_MS);
  return late > graceMinutes ? late : 0;
}

/** Minutes left on the shift at clock-out. 0 when the shift is unknown or was not the one worked. */
export function earlyLeaveMinutes(
  clockInMs: number,
  clockOutMs: number,
  workDate: string,
  shift: ShiftTemplate | null,
): number {
  if (!shift) return 0;
  const { startMs, endMs } = shiftBounds(workDate, shift);
  if (clockInMs >= endMs || clockOutMs <= startMs || clockOutMs >= endMs) return 0;
  return Math.floor((endMs - clockOutMs) / MINUTE_MS);
}

/** Records for the current day, including night shifts from yesterday that are still open. */
export function currentAttendance(
  records: AttendanceRecord[],
  nowMs: number,
  shiftOf: (userId: string) => ShiftTemplate | null,
): AttendanceRecord[] {
  const today = ubDateStr(nowMs);
  return records.filter(
    (r) =>
      r.workDate === today ||
      (r.clockOutUtc === null && r.workDate === shiftWorkDate(nowMs, shiftOf(r.userId))),
  );
}
