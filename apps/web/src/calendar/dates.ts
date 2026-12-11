export function isDate(value: string | null | undefined): value is string {
  if (!value || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function todayIn(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return [get('year'), get('month'), get('day')].join('-');
}

export function calendarDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function readableDate(date: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone: 'UTC' })
    .format(new Date(date + 'T00:00:00Z'));
}
