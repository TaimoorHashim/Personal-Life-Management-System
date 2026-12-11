import { authenticated } from '../api';

export type Category = { id: string; name: string; color: string; kind: string };
export type Mark = { id: string; date: string; label: string | null; categoryId: string };

export const calendarApi = {
  categories: () => authenticated<Category[]>('/categories'),
  range: (start: string, end: string, signal: AbortSignal) =>
    authenticated<{ marks: Mark[] }>('/calendar?' + new URLSearchParams({ start, end }), { signal }),
  addCategory: (name: string, color: string) =>
    authenticated<Category>('/categories', { method: 'POST', body: JSON.stringify({ name, color }) }),
  saveMark: (date: string, categoryId: string, label: string) =>
    authenticated<Mark>('/calendar/marks', { method: 'PUT', body: JSON.stringify({ date, categoryId, label }) }),
  deleteMark: (id: string) => authenticated<void>('/calendar/marks/' + id, { method: 'DELETE' }),
};
