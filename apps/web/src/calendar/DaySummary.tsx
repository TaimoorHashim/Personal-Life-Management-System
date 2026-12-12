import { CalendarDays, Plus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { Occurrence } from '../events/api';
import { readableDate, todayIn } from './dates';
import { DayPlanner } from './DayPlanner';
import type { Category, Mark } from './api';

type Props = {
  date: string;
  showPlanner: boolean;
  marks: Mark[];
  categories: Category[];
  loading: boolean;
  busy: boolean;
  events: Occurrence[];
  timeZone: string;
  completeEvent: (id: string, completed: boolean) => Promise<boolean>;
  saveMark: (categoryId: string, label: string) => Promise<boolean>;
  deleteMark: (id: string) => Promise<boolean>;
  addCategory: (name: string, color: string) => Promise<boolean>;
};

export function DaySummary({ date, showPlanner, marks, categories, loading, busy, events, timeZone, completeEvent, saveMark, deleteMark, addCategory }: Props) {
  const [editing, setEditing] = useState<Mark>();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [choice, setChoice] = useState('');

  async function submitMark(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (await saveMark(String(fields.get('category')), String(fields.get('label')))) setOpen(false);
  }

  async function submitCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (await addCategory(String(fields.get('name')), String(fields.get('color')))) setCustom(false);
  }

  return <section className="panel day-summary" aria-labelledby="date-summary">
    <div className="day-summary-title"><CalendarDays size={19} /><h2 id="date-summary">{readableDate(date)}</h2></div>
    <Link to={'/events/new?date=' + date} className="secondary"><Plus size={17} /> Add event</Link>
    {events.length > 0 && <ul className="day-events">{events.map((event) => <li key={event.id}>
      <Link className="event-title" to={'/events/' + event.eventId + '?date=' + date}>{event.title}</Link>
      <p className="muted">{new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium', timeStyle: 'short', timeZone,
      }).format(new Date(event.startsAt))}</p>
      <button type="button" className="secondary" disabled={busy}
        onClick={() => void completeEvent(event.id, !event.completedAt)}>
        {event.completedAt ? 'Reopen event' : 'Mark event complete'}
      </button>
    </li>)}</ul>}
    {loading ? <p role="status" className="muted">Loading date marks…</p> : marks.length === 0
      ? <p className="muted">No marks for this date.</p>
      : <ul className="date-marks">{marks.map((mark) => {
        const category = categories.find((item) => item.id === mark.categoryId);
        return <li key={mark.id}>
          <span className="mark-dot" style={{ backgroundColor: category?.color }} />
          <button className="mark-name" type="button" onClick={() => {
            setEditing(mark); setChoice(mark.categoryId); setOpen(true);
          }}>
            <strong>{mark.label || category?.name || 'Date mark'}</strong>
            {mark.label && category && <small>{category.name}</small>}
          </button>
          <button className="icon-button" type="button" disabled={busy}
            aria-label={'Remove ' + (mark.label || category?.name || 'date mark')}
            onClick={async () => {
              if (await deleteMark(mark.id) && editing?.id === mark.id) setOpen(false);
            }}><X size={17} /></button>
        </li>;
      })}</ul>}
    <button type="button" className="secondary" aria-expanded={open} onClick={() => {
      setEditing(undefined); setChoice(''); setOpen(!open);
    }}><Plus size={17} /> Add date mark</button>
    {open && <form className="form" key={editing?.id ?? 'new'} onSubmit={(event) => void submitMark(event)}>
      <label>Category
        <select name="category" value={choice} onChange={(event) => setChoice(event.target.value)} required>
          <option value="" disabled>Select a category</option>
          {categories.filter((item) => editing ? item.id === editing.categoryId
            : !marks.some((mark) => mark.categoryId === item.id)).map((item) =>
            <option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label>Label <input name="label" defaultValue={editing?.label ?? ''} maxLength={100} placeholder="Optional" /></label>
      <button className="primary" disabled={busy || !choice}>{editing ? 'Save changes' : 'Save mark'}</button>
    </form>}
    <button type="button" className="secondary" aria-expanded={custom} onClick={() => setCustom(!custom)}>
      <Plus size={17} /> Create category
    </button>
    {custom && <form className="form" onSubmit={(event) => void submitCategory(event)}>
      <label>Name <input name="name" required maxLength={60} /></label>
      <label>Color <input name="color" type="color" defaultValue="#8055c4" /></label>
      <button className="primary" disabled={busy}>Save category</button>
    </form>}
    {showPlanner && <DayPlanner date={date} today={todayIn(timeZone)} />}
  </section>;
}
