import assert from 'node:assert/strict';
import test from 'node:test';
import { eventRange, expandOccurrences } from '../src/event-dates.ts';
import { isPushEndpoint } from '../src/delivery-config.ts';

test('weekly recurrence preserves wall-clock time across daylight saving', () => {
  const occurrences = expandOccurrences({
    startLocal: '2027-03-07T09:00', endLocal: '2027-03-07T10:00',
    recurrence: 'WEEKLY', repeatUntil: '2027-03-14', timeZone: 'America/Chicago',
  });
  assert.deepEqual(occurrences.map((event) => event.startsAt.toISOString()), [
    '2027-03-07T15:00:00.000Z', '2027-03-14T14:00:00.000Z',
  ]);
  const range = eventRange('2027-03-14', '2027-03-15', 'America/Chicago');
  assert.equal(range.end.getTime() - range.start.getTime(), 23 * 3_600_000);
});

test('month-end dates skip missing dates and invalid schedules fail', () => {
  const schedule = {
    startLocal: '2028-01-31T09:00', endLocal: '2028-01-31T10:00',
    recurrence: 'MONTHLY' as const, repeatUntil: '2028-03-31', timeZone: 'Asia/Karachi',
  };
  assert.deepEqual(expandOccurrences(schedule).map(({ startsAt }) => startsAt.toISOString().slice(0, 10)),
    ['2028-01-31', '2028-03-31']);
  assert.throws(() => expandOccurrences({ ...schedule, repeatUntil: '2032-01-01' }), /INVALID_EVENT_SCHEDULE/);
  assert.throws(() => expandOccurrences({ ...schedule, endLocal: '2028-01-31T08:00' }), /INVALID_EVENT_SCHEDULE/);
});

test('push destinations are limited to provider hosts and standard HTTPS', () => {
  assert.equal(isPushEndpoint('https://fcm.googleapis.com/fcm/send/test'), true);
  assert.equal(isPushEndpoint('https://fcm.googleapis.com.evil.example/test'), false);
  assert.equal(isPushEndpoint('https://fcm.googleapis.com:444/test'), false);
  assert.equal(isPushEndpoint('https://127.0.0.1/test'), false);
});
