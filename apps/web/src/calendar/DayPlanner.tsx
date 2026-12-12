import { useEffect, useState, type FormEvent } from 'react';
import { authenticated, errorMessage } from '../api';

type Adherence = { scheduled: number; completed: number };
type Habit = {
  id: string;
  title: string;
  description: string;
  scheduled: boolean;
  archived: boolean;
  completed: boolean;
  streak: number;
  week: Adherence;
  month: Adherence;
};

type Plan = { body: string; canLog: boolean; habits: Habit[] };
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function DayPlanner({ date, today }: { date: string; today: string }) {
  const [plan, setPlan] = useState<Plan>();
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    authenticated<Plan>('/planner/' + date, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setPlan(result);
        setBody(result.body);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(errorMessage(cause));
      });
    return () => controller.abort();
  }, [date, attempt]);

  async function change(path: string, method: string, data: object, message: string) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await authenticated(path, { method, body: JSON.stringify(data) });
      const result = await authenticated<Plan>('/planner/' + date);
      setPlan(result);
      setStatus(message);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addHabit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const days = fields.getAll('weekday').map(Number);
    if (days.length === 0) {
      setError('Choose at least one weekday.');
      return;
    }
    if (await change('/habits', 'POST', {
      title: fields.get('title'), description: fields.get('description'), weekdays: days,
    }, 'Habit added.')) form.reset();
  }

  return <div className="day-planner">
    {error && <p role="alert" className="error">{error}</p>}
    {status && <p role="status">{status}</p>}
    {!plan ? (error
      ? <button type="button" className="secondary" onClick={() => { setError(''); setAttempt(attempt + 1); }}>Retry planner</button>
      : <p role="status">Loading planner…</p>) : <>
      <form className="form" onSubmit={(event) => {
        event.preventDefault();
        void change('/notes/' + date, 'PUT', { body }, body.trim() ? 'Note saved.' : 'Note cleared.');
      }}>
        <label>Daily note <textarea value={body} maxLength={3000} rows={4} disabled={busy}
          onChange={(event) => setBody(event.target.value)} /></label>
        <button className="secondary" disabled={busy || body === plan.body}>Save note</button>
      </form>
      <h3>Habits</h3>
      {plan.habits.length === 0 ? <p className="muted">No habits for this date.</p> :
        <ul className="day-events">{plan.habits.map((habit) => <li key={habit.id}>
          <strong>{habit.title}</strong>
          {habit.description && <p className="muted">{habit.description}</p>}
          <p className="muted">{habit.streak} scheduled completions in a row</p>
          <p className="muted">This week {habit.week.completed}/{habit.week.scheduled} · This month {habit.month.completed}/{habit.month.scheduled}</p>
          {habit.scheduled ? <button type="button" className="secondary" disabled={busy || !plan.canLog}
            onClick={() => void change('/habits/' + habit.id + '/logs/' + date,
              'PUT', { completed: !habit.completed }, habit.completed ? 'Completion cleared.' : 'Habit completed.')}>
            {habit.completed ? 'Undo completion' : 'Mark complete'}
          </button> : <p className="muted">Unscheduled on this date</p>}
          {date === today && !habit.archived && <button type="button" className="secondary" disabled={busy}
            onClick={() => void change('/habits/' + habit.id + '/archive', 'PATCH', {}, 'Habit archived starting tomorrow.')}>Archive habit</button>}
        </li>)}</ul>}
      {date === today && <details>
        <summary>Add habit</summary>
        <form className="form" onSubmit={(event) => void addHabit(event)}>
          <label>Name <input name="title" maxLength={160} required /></label>
          <label>Description <input name="description" maxLength={2000} /></label>
          <fieldset className="habit-weekdays">
            <legend>Scheduled weekdays</legend>
            {weekdays.map((day, index) => <label key={day}>
              <input type="checkbox" name="weekday" value={index + 1} defaultChecked /> {day}
            </label>)}
          </fieldset>
          <button className="primary" disabled={busy}>Add habit</button>
        </form>
      </details>}
    </>}
  </div>;
}
