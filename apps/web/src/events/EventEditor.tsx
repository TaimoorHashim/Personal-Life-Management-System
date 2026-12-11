import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { errorMessage, isUnauthorized } from '../api';
import { calendarApi, type Category } from '../calendar/api';
import { isDate, todayIn } from '../calendar/dates';
import { useSession } from '../session';
import { eventApi, type EventRecord, type Priority, type Recurrence } from './api';
import './events.css';

const presets = [
  [0, 'At event time'], [5, '5 minutes'], [15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [1440, '1 day'],
] as const;

export function EventEditor() {
  const { id } = useParams();
  const [query] = useSearchParams();
  const navigate = useNavigate();
  const { user, setUser } = useSession();
  const [record, setRecord] = useState<EventRecord>();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setLoaded(false);
    setError('');
    Promise.all([calendarApi.categories(), id ? eventApi.get(id) : Promise.resolve(undefined)]).then(([items, event]) => {
      if (!active) return;
      setCategories(items);
      setRecord(event);
      setLoaded(true);
    }).catch((cause) => {
      if (!active) return;
      if (isUnauthorized(cause)) setUser(null);
      else setError(errorMessage(cause));
    });
    return () => { active = false; };
  }, [id, setUser]);

  const zone = record?.timeZone ?? user?.settings.timeZone ?? 'Asia/Karachi';
  const from = query.get('date');
  const date = isDate(from) ? from : todayIn(zone);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '');
    const offsets = form.getAll('offsets').map(Number);
    const custom = text('custom').trim();
    if (custom) {
      const parts = custom.split(',').map((part) => part.trim());
      if (parts.some((part) => !/^\d+$/.test(part) || Number(part) > 43_200) ||
        new Set([...offsets, ...parts.map(Number)]).size > 12) {
        setError('Use up to 12 reminder times between 0 and 43,200 minutes.');
        return;
      }
      offsets.push(...parts.map(Number));
    }
    setBusy(true);
    setError('');
    const recurrence = text('recurrence') as Recurrence;
    try {
      await eventApi.save({
        title: text('title'), description: text('description'), location: text('location'),
        priority: text('priority') as Priority, categoryId: text('category') || null,
        startLocal: text('start'), endLocal: text('end'), recurrence,
        repeatUntil: recurrence === 'NONE' ? null : text('until'), offsets: [...new Set(offsets)],
      }, id);
      navigate(isDate(from) ? '/day/' + from : '/events');
    } catch (cause) {
      if (isUnauthorized(cause)) setUser(null);
      else setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="page-heading"><h1>{id ? 'Edit event' : 'New event'}</h1></div>
    {error && <p className="error" role="alert">{error}</p>}
    {!loaded && !error && <p role="status">Loading event…</p>}
    {loaded && <EventFields key={record?.id ?? 'new'} record={record} categories={categories}
      zone={zone} date={date} busy={busy} submit={submit} />}
    <Link to={isDate(from) ? '/day/' + from : '/events'} className="secondary">Back</Link>
  </>;
}

function EventFields({ record, categories, zone, date, busy, submit }: {
  record?: EventRecord; categories: Category[]; zone: string; date: string; busy: boolean;
  submit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  const [recurrence, setRecurrence] = useState<Recurrence>(record?.recurrence ?? 'NONE');
  const [start, setStart] = useState(record?.startLocal ?? date + 'T09:00');
  const [end, setEnd] = useState(record?.endLocal ?? date + 'T10:00');
  return <form className="panel form event-form" onSubmit={(event) => void submit(event)}>
    <label>Title<input name="title" required maxLength={150} defaultValue={record?.title} /></label>
    <div className="event-fields">
      <label>Starts<input name="start" type="datetime-local" required value={start} onChange={(event) => {
        const value = event.target.value;
        setStart(value);
        if (value && value >= end) {
          const next = new Date(value + ':00Z');
          if (Number.isFinite(next.getTime())) setEnd(new Date(next.getTime() + 3_600_000).toISOString().slice(0, 16));
        }
      }} /></label>
      <label>Ends<input name="end" type="datetime-local" required value={end} onChange={(event) => setEnd(event.target.value)} /></label>
    </div>
    <p className="muted">Time zone {zone}</p>
    <div className="event-fields">
      <label>Category<select name="category" defaultValue={record?.categoryId ?? ''}>
        <option value="">Uncategorized</option>
        {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>Priority<select name="priority" defaultValue={record?.priority ?? 'MEDIUM'}>
        <option value="LOW">Low</option><option value="MEDIUM">Medium</option>
        <option value="HIGH">High</option><option value="URGENT">Urgent</option>
      </select></label>
    </div>
    <label>Location<input name="location" maxLength={200} defaultValue={record?.location} /></label>
    <label>Description<textarea name="description" rows={3} maxLength={4000} defaultValue={record?.description} /></label>
    <div className="event-fields">
      <label>Repeat<select name="recurrence" value={recurrence} onChange={(event) => setRecurrence(event.target.value as Recurrence)}>
        <option value="NONE">Never</option><option value="DAILY">Daily</option><option value="WEEKLY">Weekly</option>
        <option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option>
      </select></label>
      {recurrence !== 'NONE' && <label>Repeat through<input name="until" type="date" required
        min={start.slice(0, 10)} defaultValue={record?.repeatUntil ?? undefined} /></label>}
    </div>
    <fieldset className="reminder-presets"><legend>Remind me before each event</legend>
      {presets.map(([minutes, name]) => <label key={minutes}>
        <input name="offsets" type="checkbox" value={minutes} defaultChecked={record?.offsets.includes(minutes) ?? false} />{name}
      </label>)}
    </fieldset>
    <label>Custom reminder minutes<input name="custom" placeholder="Example: 45, 120" maxLength={100}
      defaultValue={record?.offsets.filter((minutes) => !presets.some(([value]) => value === minutes)).join(', ')} /></label>
    <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save event'}</button>
  </form>;
}
