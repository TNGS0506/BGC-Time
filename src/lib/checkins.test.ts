import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INITIAL_SHIFTS } from '../data/timelyData';
import { currentSlot, nextSlot, openedSlots, slotState } from './checkins';

const night = INITIAL_SHIFTS[1];
const ub = (date: string, time: string) => Date.parse(`${date}T${time}:00+08:00`);
const shift = { clockInMs: ub('2026-12-25', '21:50'), workDate: '2026-12-25', shift: night };

test('a night shift has a check-in every hour except at clock-in and at the shift end', () => {
  const slots = openedSlots(shift, ub('2026-12-26', '06:10'));
  assert.equal(slots.length, 7);
  assert.equal(slots[0], ub('2026-12-25', '23:00'));
  assert.equal(slots[6], ub('2026-12-26', '05:00'));
});

test('check-ins continue when a guard stays on after the shift ends', () => {
  assert.equal(openedSlots(shift, ub('2026-12-26', '07:00')).at(-1), ub('2026-12-26', '07:00'));
  assert.equal(nextSlot(shift, ub('2026-12-26', '05:30')), ub('2026-12-26', '07:00'));
});

test('a check-in opens 5 minutes before the hour', () => {
  assert.equal(currentSlot(shift, ub('2026-12-25', '22:54')), null);
  assert.equal(currentSlot(shift, ub('2026-12-25', '22:55')), ub('2026-12-25', '23:00'));
  assert.equal(currentSlot(shift, ub('2026-12-25', '23:54')), ub('2026-12-25', '23:00'));
  assert.equal(currentSlot(shift, ub('2026-12-25', '23:55')), ub('2026-12-26', '00:00'));
  assert.equal(currentSlot(shift, ub('2026-12-26', '05:56')), null);
});

test('an unanswered check-in becomes overdue and then missed', () => {
  const slot = ub('2026-12-25', '23:00');
  assert.equal(slotState(slot, null, ub('2026-12-25', '23:04')), 'due');
  assert.equal(slotState(slot, null, ub('2026-12-25', '23:05')), 'overdue');
  assert.equal(slotState(slot, null, ub('2026-12-25', '23:15')), 'missed');
  assert.equal(slotState(slot, ub('2026-12-25', '23:14'), ub('2026-12-26', '01:00')), 'answered');
  assert.equal(slotState(slot, ub('2026-12-25', '23:20'), ub('2026-12-26', '01:00')), 'answeredLate');
});
