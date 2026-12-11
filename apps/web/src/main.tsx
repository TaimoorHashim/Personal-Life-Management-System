import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { AuthPage } from './routes/AuthPage';
import { Dashboard } from './routes/Dashboard';
import { SettingsPage } from './routes/SettingsPage';
import { EventsPage } from './events/EventsPage';
import { EventEditor } from './events/EventEditor';
import { NotificationsPage } from './routes/NotificationsPage';
import { SessionProvider, useSession } from './session';
import './styles.css';

const CalendarPage = lazy(() => import('./routes/CalendarPage'));
const calendarRoute = <Suspense fallback={<p role="status">Loading calendar…</p>}><CalendarPage /></Suspense>;

function App() {
  const { user, error, reload } = useSession();
  if (user === undefined) return <main className="startup">
    {error ? <><p role="alert">{error}</p><button className="primary" onClick={() => void reload()}>Retry</button></>
      : <p role="status">Loading LifeOS…</p>}
  </main>;

  return <Routes>
    <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthPage key="login" register={false} />} />
    <Route path="/register" element={user ? <Navigate to="/" replace /> : <AuthPage key="register" register />} />
    <Route element={user ? <Layout /> : <Navigate to="/login" replace />}>
      <Route index element={<Dashboard />} />
      <Route path="calendar" element={calendarRoute} />
      <Route path="day/:date" element={calendarRoute} />
      <Route path="events" element={<EventsPage />} />
      <Route path="events/new" element={<EventEditor />} />
      <Route path="events/:id" element={<EventEditor />} />
      <Route path="notifications" element={<NotificationsPage />} />
      <Route path="settings" element={<SettingsPage />} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter><SessionProvider><App /></SessionProvider></BrowserRouter>,
);
