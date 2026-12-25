import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AttendanceRecord, INITIAL_SHIFTS } from '../data/timelyData';
import {
  currentAttendance,
  earlyLeaveMinutes,
  findShift,
  lateMinutes,
  scheduledWorkMinutes,
  shiftBounds,
  shiftWorkDate,
} from './shifts';

const [day, night] = INITIAL_SHIFTS;
const ub = (date: string, time: string) => Date.parse(`${date}T${time}:00+08:00`);

test('unknown or missing shift ids are unassigned', () => {
  assert.equal(findShift(INITIAL_SHIFTS, null), null);
  assert.equal(findShift(INITIAL_SHIFTS, 'other'), null);
  assert.equal(findShift(INITIAL_SHIFTS, 'shift-night'), night);
});

test('a night shift keeps its start date after midnight', () => {
  assert.equal(shiftWorkDate(ub('2026-12-25', '21:55'), night), '2026-12-25');
  assert.equal(shiftWorkDate(ub('2026-12-26', '00:30'), night), '2026-12-25');
  assert.equal(shiftWorkDate(ub('2027-01-01', '00:30'), night), '2026-12-31');
  assert.equal(shiftWorkDate(ub('2026-12-26', '00:30'), day), '2026-12-26');
  assert.equal(shiftWorkDate(ub('2026-12-26', '00:30'), null), '2026-12-26');
});

test('night shift bounds end the next morning', () => {
  const { startMs, endMs } = shiftBounds('2026-12-25', night);
  assert.equal(startMs, ub('2026-12-25', '22:00'));
  assert.equal(endMs, ub('2026-12-26', '06:00'));
  assert.equal(scheduledWorkMinutes(day), 480);
  assert.equal(scheduledWorkMinutes(night), 435);
});

test('lateness starts after the grace period and counts from the shift start', () => {
  assert.equal(lateMinutes(ub('2026-12-25', '08:50'), '2026-12-25', day, 10), 0);
  assert.equal(lateMinutes(ub('2026-12-25', '09:10'), '2026-12-25', day, 10), 0);
  assert.equal(lateMinutes(ub('2026-12-25', '09:11'), '2026-12-25', day, 10), 11);
  assert.equal(lateMinutes(ub('2026-12-26', '00:30'), '2026-12-25', night, 10), 150);
});

test('lateness is 0 without an assigned shift or after the shift ended', () => {
  assert.equal(lateMinutes(ub('2026-12-25', '12:00'), '2026-12-25', null, 10), 0);
  assert.equal(lateMinutes(ub('2026-12-25', '22:00'), '2026-12-25', day, 10), 0);
});

test('early leave is measured to the end of the shift', () => {
  const start = ub('2026-12-25', '22:00');
  const leave = (time: string) =>
    earlyLeaveMinutes(start, ub('2026-12-26', time), '2026-12-25', night);
  assert.equal(leave('05:30'), 30);
  assert.equal(leave('06:00'), 0);
  assert.equal(leave('07:00'), 0);
});

test('an open night shift still counts as current after midnight', () => {
  const record = (id: string, workDate: string, clockOutUtc: string | null) =>
    ({ id, userId: id, workDate, clockOutUtc }) as AttendanceRecord;
  const records = [
    record('night-open', '2026-12-25', null),
    record('night-closed', '2026-12-25', '2026-12-25T15:00:00Z'),
    record('day-forgot', '2026-12-25', null),
    record('day-today', '2026-12-26', null),
  ];
  const shiftOf = (id: string) => (id.startsWith('night') ? night : day);
  const ids = (nowMs: number) => currentAttendance(records, nowMs, shiftOf).map((r) => r.id);
  assert.deepEqual(ids(ub('2026-12-26', '02:00')), ['night-open', 'day-today']);
  assert.deepEqual(ids(ub('2026-12-26', '13:00')), ['day-today']);
});
