import { DEPARTMENTS, ShiftTemplate } from '../data/timelyData';
import { shiftBounds } from './shifts';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/** People in this department make the hourly check-in. */
export const GUARD_DEPARTMENT: string = DEPARTMENTS[0];

/** A check-in can be sent from this long before the hour. firestore.rules has the same limit. */
export const OPENS_BEFORE_MS = 5 * MINUTE_MS;
export const OVERDUE_AFTER_MS = 5 * MINUTE_MS;
export const MISSED_AFTER_MS = 15 * MINUTE_MS;
/** No check-in is asked for this soon after clocking in. */
const FIRST_GAP_MS = 30 * MINUTE_MS;

/** A clock-in older than this is a forgotten clock-out, not a shift. */
export const MAX_SHIFT_MS = 16 * HOUR_MS;

export const MAX_RECORDING_MS = 20 * 1000;
/** Recordings are deleted after this many days. firestore.rules has the same limit. */
export const AUDIO_RETENTION_DAYS = 90;

export type CheckinState = 'answered' | 'answeredLate' | 'due' | 'overdue' | 'missed';

export interface CheckinTimes {
  clockInMs: number;
  workDate: string;
  shift: ShiftTemplate | null;
}

/** The check-in at the moment the shift ends is replaced by the clock-out. */
function isShiftEnd(slotMs: number, { clockInMs, workDate, shift }: CheckinTimes): boolean {
  if (!shift) return false;
  const { endMs } = shiftBounds(workDate, shift);
  return clockInMs < endMs && slotMs === endMs;
}

function firstSlot(clockInMs: number): number {
  return Math.ceil((clockInMs + FIRST_GAP_MS) / HOUR_MS) * HOUR_MS;
}

/** Every full hour since clock-in whose check-in has opened, oldest first. */
export function openedSlots(times: CheckinTimes, nowMs: number): number[] {
  const slots: number[] = [];
  for (let s = firstSlot(times.clockInMs); s - OPENS_BEFORE_MS <= nowMs; s += HOUR_MS) {
    if (!isShiftEnd(s, times)) slots.push(s);
  }
  return slots;
}

export function nextSlot(times: CheckinTimes, nowMs: number): number {
  let slot = firstSlot(times.clockInMs);
  while (slot - OPENS_BEFORE_MS <= nowMs || isShiftEnd(slot, times)) slot += HOUR_MS;
  return slot;
}

/** The slot a check-in sent now belongs to, or null when none is open. */
export function currentSlot(times: CheckinTimes, nowMs: number): number | null {
  const slot = openedSlots(times, nowMs).at(-1);
  return slot !== undefined && nowMs < slot + HOUR_MS - OPENS_BEFORE_MS ? slot : null;
}

export function slotState(
  slotMs: number,
  answeredAtMs: number | null,
  nowMs: number,
): CheckinState {
  if (answeredAtMs !== null) {
    return answeredAtMs < slotMs + MISSED_AFTER_MS ? 'answered' : 'answeredLate';
  }
  if (nowMs < slotMs + OVERDUE_AFTER_MS) return 'due';
  return nowMs < slotMs + MISSED_AFTER_MS ? 'overdue' : 'missed';
}

/** One document per guard, shift and hour, so an hour cannot be answered twice. */
export function checkinId(attendanceId: string, slotMs: number): string {
  return `${attendanceId}_${slotMs}`;
}
