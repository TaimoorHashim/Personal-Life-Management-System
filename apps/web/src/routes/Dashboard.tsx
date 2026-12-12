import { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarDays, Clock3, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { authenticated, errorMessage } from '../api';
import { readableDate, todayIn } from '../calendar/dates';
import { useSession } from '../session';

type DatedItem = { id: string; title: string; date: string; kind: string; context: string | null };
type DashboardData = {
  today: string;
  tomorrow: string;
  tomorrowEvents: { id: string; eventId: string; title: string; startsAt: string }[];
  importantDates: DatedItem[];
  approaching: DatedItem[];
  overdue: DatedItem[];
};

const itemLabels: Record<string, string> = {
  IMPORTANT: 'Important date', DEADLINE: 'Deadline', GOAL: 'Goal', MILESTONE: 'Milestone',
};

function DatesList({ items, empty }: { items: DatedItem[]; empty: string }) {
  if (!items.length) return <p className="muted">{empty}</p>;
  return <ul className="dashboard-list">{items.map((item) => <li key={item.kind + item.id}>
    {item.kind === 'IMPORTANT' || item.kind === 'DEADLINE'
      ? <Link to={'/day/' + item.date}>{item.title}</Link>
      : <strong>{item.title}</strong>}
    <p className="muted">{itemLabels[item.kind]}{item.context && ' · ' + item.context} · {readableDate(item.date)}</p>
  </li>)}</ul>;
}

export function Dashboard() {
  const { user } = useSession();
  const timeZone = user?.settings.timeZone;
  const [data, setData] = useState<DashboardData>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    authenticated<DashboardData>('/dashboard', { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(errorMessage(cause));
      });
    return () => controller.abort();
  }, [user, attempt]);

  if (!user || !timeZone) return null;
  const today = data?.today ?? todayIn(timeZone);
  const eventTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone });

  return <div className="dashboard">
    <section className="welcome">
      <div className="welcome-date"><CalendarDays size={16} />{readableDate(today)}</div>
      <h1>Welcome, {user.name}</h1>
      <div className="dashboard-actions">
        <Link className="secondary" to={'/day/' + today}>Open My Day <ArrowUpRight size={16} /></Link>
        <Link className="secondary" to={'/events/new?date=' + today}><Plus size={16} /> Add event</Link>
      </div>
    </section>
    <section className="panel" aria-labelledby="dashboard-reminders">
      <h2 id="dashboard-reminders">Never Forget Again</h2>
      {error && <><p className="error" role="alert">{error}</p>
        <button type="button" className="secondary" onClick={() => { setError(''); setAttempt(attempt + 1); }}>Retry dashboard</button></>}
      {!data && !error && <p className="muted" role="status">Loading your dashboard…</p>}
      {data && <div className="dashboard-groups">
        <section aria-labelledby="tomorrow-dashboard">
          <h3 id="tomorrow-dashboard">Tomorrow</h3>
          <Link className="secondary" to={'/day/' + data.tomorrow}>Open tomorrow <ArrowUpRight size={16} /></Link>
          {data.tomorrowEvents.length > 0 && <ul className="dashboard-list">{data.tomorrowEvents.map((event) =>
            <li key={event.id}>
              <Link to={'/events/' + event.eventId + '?date=' + data.tomorrow}>{event.title}</Link>
              <p className="muted">{eventTime.format(new Date(event.startsAt))}</p>
            </li>)}</ul>}
          {data.importantDates.length > 0 && <DatesList items={data.importantDates} empty="" />}
          {!data.tomorrowEvents.length && !data.importantDates.length &&
            <p className="muted">No events or important dates for tomorrow.</p>}
        </section>
        <section aria-labelledby="approaching-dashboard">
          <h3 id="approaching-dashboard">Due today or in the next seven days</h3>
          <DatesList items={data.approaching} empty="No upcoming deadlines, goal end dates, or milestones." />
        </section>
        <section aria-labelledby="overdue-dashboard">
          <h3 id="overdue-dashboard">Overdue</h3>
          <DatesList items={data.overdue} empty="No overdue goals or milestones." />
        </section>
      </div>}
    </section>
  </div>;
}
