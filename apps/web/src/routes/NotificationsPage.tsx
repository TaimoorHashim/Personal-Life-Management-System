import { useCallback, useEffect, useState } from 'react';
import { authenticated, errorMessage, isUnauthorized } from '../api';
import { useSession } from '../session';
import '../events/events.css';

type Preferences = { emailAvailable: boolean; pushAvailable: boolean; emailReminders: boolean; pushReminders: boolean };
type Notice = { id: string; title: string; startsAt: string; readAt: string | null; offsetMinutes: number;
  deliveries: { channel: 'PUSH' | 'EMAIL'; state: string; attempts: number }[] };
type Inbox = { items: Notice[]; unread: number; next: string | null };
const path = '/notifications';

function json(method: string, data: object) {
  return { method, body: JSON.stringify(data) };
}

async function enableDevice() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw new Error('Browser push is unavailable in this browser.');
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Allow notifications in your browser to enable push.');
  const { key } = await authenticated<{ key: string | null }>('/push/key');
  if (!key) throw new Error('Browser push is unavailable on this server.');
  await navigator.serviceWorker.register('/reminder-sw.js');
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing ?? await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (value) => value.charCodeAt(0)),
  });
  try {
    const data = subscription.toJSON();
    await authenticated('/push/subscriptions', json('POST', { endpoint: data.endpoint, keys: data.keys }));
  } catch (error) {
    if (!existing) await subscription.unsubscribe().catch(() => {});
    throw error;
  }
}

async function disableDevice() {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await authenticated('/push/subscriptions', json('DELETE', { endpoint: subscription.endpoint }));
  await subscription.unsubscribe();
}

export function NotificationsPage() {
  const { user, setUser } = useSession();
  const [inbox, setInbox] = useState<Inbox>();
  const [preferences, setPreferences] = useState<Preferences>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const fail = useCallback((cause: unknown) => {
    if (isUnauthorized(cause)) setUser(null);
    else setError(errorMessage(cause));
  }, [setUser]);

  useEffect(() => {
    let active = true;
    Promise.all([authenticated<Inbox>(path), authenticated<Preferences>(path + '/preferences')])
      .then(([items, settings]) => { if (active) { setInbox(items); setPreferences(settings); } })
      .catch((cause) => { if (active) fail(cause); });
    return () => { active = false; };
  }, [fail]);

  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: user?.settings.timeZone,
  });

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setStatus('');
    try { await action(); }
    catch (cause) { fail(cause); }
    finally { setBusy(false); }
  }

  async function setPreference(key: 'emailReminders' | 'pushReminders', value: boolean) {
    setPreferences(await authenticated<Preferences>(path + '/preferences', json('PATCH', { [key]: value })));
    setStatus('Preference saved.');
  }

  return <>
    <div className="page-heading"><h1>Notifications</h1>
      <p className="muted">{inbox ? inbox.unread + ' unread' : 'Event reminders'}</p>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {status && <p role="status">{status}</p>}
    <section className="panel notification-panel">
      <div className="event-actions">
        <h2>History</h2>
        <button className="secondary" type="button" disabled={busy} onClick={() => void act(async () => {
          setInbox(await authenticated<Inbox>(path));
        })}>Refresh</button>
      </div>
      {!inbox && !error && <p role="status">Loading notifications…</p>}
      {inbox?.items.length === 0 && <p className="muted">No reminders yet.</p>}
      <ul className="event-list">{inbox?.items.map((item) => <li key={item.id}>
        <div><strong>{item.title}</strong>
          <p className="muted">{format.format(new Date(item.startsAt))} · {item.offsetMinutes ? item.offsetMinutes + ' min before' : 'At event time'}</p>
          {item.deliveries.length > 0 && <small className="muted">{item.deliveries.map((delivery) =>
            (delivery.channel === 'EMAIL' ? 'Email' : 'Push') + ' ' +
            (delivery.state === 'SENT' ? 'accepted' : delivery.state.toLowerCase())).join(' · ')}</small>}
        </div>
        {item.readAt ? <span className="muted">Read</span> : <button className="secondary" type="button" disabled={busy}
          onClick={() => void act(async () => {
            await authenticated(path + '/' + item.id + '/read', { method: 'PATCH' });
            setInbox((previous) => previous && {
              ...previous, unread: Math.max(0, previous.unread - 1),
              items: previous.items.map((row) => row.id === item.id ? { ...row, readAt: new Date().toISOString() } : row),
            });
          })}>Mark as read</button>}
      </li>)}</ul>
      {inbox?.next && <button className="secondary" disabled={busy} type="button" onClick={() => void act(async () => {
        const page = await authenticated<Inbox>(path + '?before=' + inbox.next);
        setInbox({ ...page, items: [...inbox.items, ...page.items] });
      })}>Load more</button>}
    </section>
    {preferences && <section className="panel notification-panel">
      <h2>Delivery preferences</h2>
      <p className="muted">Event reminders are always saved in your LifeOS inbox.</p>
      <div className="event-actions">
        {preferences.pushAvailable ? <>
          <button className="secondary" type="button" disabled={busy} onClick={() => void act(async () => {
            try { await enableDevice(); }
            catch (cause) {
              if (!isUnauthorized(cause) && cause instanceof Error) {
                setError(cause.message.startsWith('Allow notifications') || cause.message.startsWith('Browser push')
                  ? cause.message : 'Couldn’t enable browser push on this device.');
                return;
              }
              throw cause;
            }
            setPreferences(await authenticated<Preferences>(path + '/preferences'));
            setStatus('Browser push enabled for this device.');
          })}>Enable push on this device</button>
          <button className="secondary" type="button" disabled={busy} onClick={() => void act(async () => {
            await disableDevice();
            setStatus('Browser push removed from this device.');
          })}>Remove this device</button>
          {preferences.pushReminders && <button className="secondary" type="button" disabled={busy}
            onClick={() => void act(() => setPreference('pushReminders', false))}>Pause push on all devices</button>}
        </> : <p className="muted">Browser push requires server configuration.</p>}
      </div>
      {preferences.emailAvailable ? <label className="event-actions">
        <input type="checkbox" checked={preferences.emailReminders} disabled={busy}
          onChange={(event) => void act(() => setPreference('emailReminders', event.target.checked))} /> Email reminders
      </label> : <p className="muted">Email delivery is unavailable for this account.</p>}
    </section>}
  </>;
}
