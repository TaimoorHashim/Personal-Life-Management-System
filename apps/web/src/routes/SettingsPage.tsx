import { useState, type FormEvent } from 'react';
import { api, errorMessage, isUnauthorized, type Settings } from '../api';
import { useSession } from '../session';

export function SettingsPage() {
  const { user, setUser } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  if (!user) return null;
  const current = user;
  const zones = Intl.supportedValuesOf('timeZone');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError('');
    setSaved(false);
    setBusy(true);
    try {
      const settings = await api.saveSettings({
        timeZone: String(data.get('timeZone')), theme: data.get('theme') as Settings['theme'],
      });
      setUser({ ...current, settings });
      setSaved(true);
    } catch (cause) {
      if (isUnauthorized(cause)) setUser(null);
      else setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="page-heading"><h1>Settings</h1><p className="muted">Manage your workspace preferences.</p></div>
    <section className="panel settings-panel">
      <h2>Preferences</h2>
      <form className="form" onSubmit={(event) => void save(event)} onChange={() => setSaved(false)}>
        <label htmlFor="timezone">Time zone</label>
        <input id="timezone" name="timeZone" list="time-zones" required maxLength={100} defaultValue={current.settings.timeZone} />
        <datalist id="time-zones">{['UTC', ...zones].map((zone) => <option value={zone} key={zone} />)}</datalist>
        <label>Appearance<select name="theme" defaultValue={current.settings.theme}>
          <option value="SYSTEM">Match system</option><option value="LIGHT">Light</option><option value="DARK">Dark</option>
        </select></label>
        {error && <p role="alert" className="error">{error}</p>}
        {saved && <p role="status">Preferences saved.</p>}
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save preferences'}</button>
      </form>
    </section>
  </>;
}
