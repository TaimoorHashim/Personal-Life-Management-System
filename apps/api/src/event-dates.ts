import { Temporal } from '@js-temporal/polyfill';
import { HttpError } from './http.ts';

export type Schedule = {
  startLocal: string;
  endLocal: string;
  timeZone: string;
  recurrence: 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  repeatUntil?: string | null;
};

const steps = { DAILY: 'days', WEEKLY: 'weeks', MONTHLY: 'months', YEARLY: 'years' } as const;

export function expandOccurrences(schedule: Schedule) {
  try {
    const start = Temporal.PlainDateTime.from(schedule.startLocal);
    const end = Temporal.PlainDateTime.from(schedule.endLocal);
    const first = start.toPlainDate();
    const endDays = first.until(end.toPlainDate()).days;
    if (endDays < 0 || endDays > 31 || Temporal.PlainDateTime.compare(end, start) <= 0) throw new RangeError();
    const step = schedule.recurrence === 'NONE' ? null : steps[schedule.recurrence];
    if (Boolean(step) !== Boolean(schedule.repeatUntil)) throw new RangeError();
    const until = schedule.repeatUntil ? Temporal.PlainDate.from(schedule.repeatUntil) : first;
    if (Temporal.PlainDate.compare(until, first) < 0 || Temporal.PlainDate.compare(until, first.add({ years: 2 })) > 0) {
      throw new RangeError();
    }
    const occurrences = [];
    for (let index = 0; ; index++) {
      let day = first;
      if (step) {
        const constrained = first.add({ [step]: index });
        if (Temporal.PlainDate.compare(constrained, until) > 0) break;
        try {
          day = first.add({ [step]: index }, { overflow: 'reject' });
        } catch {
          continue;
        }
      }
      const timeZone = schedule.timeZone;
      const localStart = day.toPlainDateTime(start.toPlainTime());
      const localEnd = day.add({ days: endDays }).toPlainDateTime(end.toPlainTime());
      const startsAt = new Date(localStart.toZonedDateTime(timeZone).epochMilliseconds);
      const endsAt = new Date(localEnd.toZonedDateTime(timeZone).epochMilliseconds);
      if (endsAt <= startsAt) throw new RangeError();
      occurrences.push({ startsAt, endsAt });
      if (!step) break;
    }
    return occurrences;
  } catch {
    throw new HttpError(400, 'INVALID_EVENT_SCHEDULE');
  }
}

export function eventRange(start: string, end: string, timeZone: string) {
  const first = Temporal.PlainDate.from(start);
  const last = Temporal.PlainDate.from(end);
  const days = first.until(last).days;
  if (days <= 0 || days > 370) throw new HttpError(400, 'INVALID_INPUT');
  return {
    start: new Date(first.toZonedDateTime(timeZone).epochMilliseconds),
    end: new Date(last.toZonedDateTime(timeZone).epochMilliseconds),
  };
}
