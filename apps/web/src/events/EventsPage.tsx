import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { errorMessage, isUnauthorized } from '../api';
import { useSession } from '../session';
import { eventApi, type EventRecord } from './api';
import './events.css';

export function EventsPage() {
  const { setUser } = useSession();
  const [events, setEvents] = useState<EventRecord[]>();
  const [next, setNext] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function fail(cause: unknown) {
    if (isUnauthorized(cause)) setUser(null);
    else setError(errorMessage(cause));
  }

  useEffect(() => {
    let active = true;
    eventApi.list().then((result) => {
      if (active) { setEvents(result.events); setNext(result.next); }
    }).catch((cause) => {
      if (!active) return;
      if (isUnauthorized(cause)) setUser(null);
      else setError(errorMessage(cause));
    });
    return () => { active = false; };
  }, [setUser]);

  async function loadMore() {
    if (!next) return;
    setBusy(true);
    setError('');
    try {
      const result = await eventApi.list(next);
      setEvents((current) => [...(current ?? []), ...result.events]);
      setNext(result.next);
    } catch (cause) { fail(cause); }
    finally { setBusy(false); }
  }

  async function remove(id: string) {
    setBusy(true);
    setError('');
    try {
      await eventApi.remove(id);
      if (next === id) {
        const refreshed = await eventApi.list();
        setEvents(refreshed.events);
        setNext(refreshed.next);
      } else setEvents((current) => current?.filter((event) => event.id !== id));
      setPendingDelete(undefined);
    } catch (cause) { fail(cause); }
    finally { setBusy(false); }
  }

  return <>
    <div className="page-heading calendar-heading"><h1>Events</h1><Link className="primary" to="/events/new"><Plus size={17} />New event</Link></div>
    {error && <p className="error" role="alert">{error}</p>}
    <section className="panel">
      {!events && !error && <p role="status">Loading events…</p>}
      {events?.length === 0 && <p className="muted">No events yet.</p>}
      <ul className="event-list">{events?.map((event) => <li key={event.id}>
        <div><Link className="event-title" to={'/events/' + event.id}>{event.title}</Link>
          <p className="muted">{event.startLocal.replace('T', ' ')} · {event.timeZone}{event.recurrence !== 'NONE' && ' · ' + event.recurrence.toLowerCase()}</p>
        </div>
        {pendingDelete === event.id ? <div className="event-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => setPendingDelete(undefined)}>Cancel</button>
          <button type="button" className="secondary error" disabled={busy} onClick={() => void remove(event.id)}>Confirm removal</button>
        </div> : <button type="button" className="secondary" onClick={() => setPendingDelete(event.id)}>Remove</button>}
      </li>)}</ul>
      {next && <button type="button" className="secondary" disabled={busy} onClick={() => void loadMore()}>Load more</button>}
    </section>
  </>;
}
