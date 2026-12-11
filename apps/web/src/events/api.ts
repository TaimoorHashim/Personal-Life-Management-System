import { authenticated } from '../api';

export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type Recurrence = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type EventInput = {
  title: string; description: string; location: string; priority: Priority;
  categoryId: string | null; startLocal: string; endLocal: string;
  recurrence: Recurrence; repeatUntil: string | null; offsets: number[];
};
export type EventRecord = EventInput & { id: string; timeZone: string };
export type Occurrence = {
  id: string; eventId: string; title: string; categoryId: string | null;
  startsAt: string; endsAt: string; completedAt: string | null; priority: Priority;
};

const eventsPath = '/events';
export const eventApi = {
  list: (before?: string) => authenticated<{ events: EventRecord[]; next: string | null }>(
    eventsPath + (before ? '?before=' + encodeURIComponent(before) : ''),
  ),
  get: (id: string) => authenticated<EventRecord>(eventsPath + '/' + id),
  save: (data: EventInput, id?: string) => authenticated<EventRecord>(
    id ? eventsPath + '/' + id : eventsPath,
    { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) },
  ),
  remove: (id: string) => authenticated<void>(eventsPath + '/' + id, { method: 'DELETE' }),
  range: (start: string, end: string, signal: AbortSignal) => authenticated<{ occurrences: Occurrence[] }>(
    eventsPath + '/occurrences?' + new URLSearchParams({ start, end }), { signal },
  ),
  complete: (id: string, completed: boolean) => authenticated<void>(eventsPath + '/occurrences/' + id, {
    method: 'PATCH', body: JSON.stringify({ completed }),
  }),
};

export function localWallTime(value: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const get = (key: string) => parts.find(({ type }) => type === key)?.value;
  return get('year') + '-' + get('month') + '-' + get('day') + 'T' + get('hour') + ':' + get('minute');
}
