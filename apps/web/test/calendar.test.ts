import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarDate, isDate, todayIn } from '../src/calendar/dates.ts';

test('calendar deep links reject rollover and accept leap and year boundaries', () => {
  for (const day of ['2028-02-29', '2026-12-31', '2027-01-01']) {
    assert.equal(isDate(day), true);
    assert.equal(calendarDate(new Date(day + 'T00:00:00Z')), day);
  }
  for (const day of ['2027-02-29', '2027-04-31', '2027-13-01', '2027-1-01', '2027-01-01T00:00:00Z']) {
    assert.equal(isDate(day), false);
  }
});

test('today follows the account time zone at a year boundary', () => {
  const instant = new Date('2026-12-31T20:30:00Z');
  assert.equal(todayIn('Asia/Karachi', instant), '2027-01-01');
  assert.equal(todayIn('America/Chicago', instant), '2026-12-31');
});
