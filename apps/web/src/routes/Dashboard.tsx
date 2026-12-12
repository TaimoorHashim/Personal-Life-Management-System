import { ArrowUpRight, CalendarDays, Clock3 } from 'lucide-react';
import { Link } from 'react-router';
import { useSession } from '../session';
import { todayIn } from '../calendar/dates';

export function Dashboard() {
  const { user } = useSession();
  if (!user) return null;
  const { timeZone } = user.settings;
  const today = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone }).format(new Date());

  return <div className="dashboard">
    <section className="welcome">
      <div className="welcome-date"><CalendarDays size={16} />{today}</div>
      <h1>Welcome, {user.name}</h1>
      <Link className="secondary" to={'/day/' + todayIn(timeZone)}>Open My Day <ArrowUpRight size={16} /></Link>
    </section>
    <section className="panel preference-panel">
      <span className="panel-icon"><Clock3 size={21} /></span>
      <div><h2>Your time zone</h2><p className="muted">{timeZone}</p></div>
      <Link to="/settings" className="secondary">Edit settings <ArrowUpRight size={16} /></Link>
    </section>
  </div>;
}
