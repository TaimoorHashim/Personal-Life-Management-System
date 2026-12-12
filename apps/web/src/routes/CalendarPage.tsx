import FullCalendar from '@fullcalendar/react';
import dayGrid from '@fullcalendar/daygrid';
import multiMonth from '@fullcalendar/multimonth';
import timeGrid from '@fullcalendar/timegrid';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { errorMessage, isUnauthorized } from '../api';
import { calendarApi, type Category, type Mark } from '../calendar/api';
import { calendarDate, isDate, todayIn } from '../calendar/dates';
import { DaySummary } from '../calendar/DaySummary';
import { useSession } from '../session';
import { eventApi, localWallTime, type Occurrence } from '../events/api';
import '../calendar/calendar.css';

const plugins = [multiMonth, dayGrid, timeGrid];
const views = { year: 'multiMonthYear', month: 'dayGridMonth', week: 'timeGridWeek', day: 'timeGridDay' };
type View = keyof typeof views;
type Range = { start: string; end: string; title: string };
const options = Object.keys(views) as View[];

function useCalendarData(range: Range | undefined) {
  const { setUser } = useSession();
  const [categories, setCategories] = useState<Category[]>([]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [loadedRange, setLoadedRange] = useState<Range>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    calendarApi.categories().then((items) => {
      if (active) setCategories(items);
    }).catch((cause) => {
      if (!active) return;
      if (isUnauthorized(cause)) setUser(null);
      else setError(errorMessage(cause));
    });
    return () => { active = false; };
  }, [setUser, revision]);

  useEffect(() => {
    if (!range) return;
    const controller = new AbortController();
    Promise.all([
      calendarApi.range(range.start, range.end, controller.signal),
      eventApi.range(range.start, range.end, controller.signal),
    ]).then(([result, events]) => {
      if (controller.signal.aborted) return;
      setMarks(result.marks);
      setOccurrences(events.occurrences);
      setLoadedRange(range);
    }).catch((cause) => {
      if (controller.signal.aborted) return;
      if (isUnauthorized(cause)) setUser(null);
      else {
        setError(errorMessage(cause));
        setMarks([]);
        setOccurrences([]);
        setLoadedRange(range);
      }
    });
    return () => controller.abort();
  }, [range, revision, setUser]);

  async function mutate(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      setRevision((current) => current + 1);
      return true;
    } catch (cause) {
      if (isUnauthorized(cause)) setUser(null);
      else setError(errorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    categories, marks: range === loadedRange ? marks : [], occurrences: range === loadedRange ? occurrences : [],
    loading: !range || range !== loadedRange,
    error, busy, mutate, retry: () => {
      setError('');
      setLoadedRange(undefined);
      setRevision((current) => current + 1);
    },
  };
}

export default function CalendarPage() {
  const { user } = useSession();
  const { date: routeDate } = useParams();
  const [query, setQuery] = useSearchParams();
  const navigate = useNavigate();
  const calendar = useRef<FullCalendar>(null);
  const [range, setRange] = useState<Range>();
  const { categories, marks, occurrences, loading, error, busy, mutate, retry } = useCalendarData(range);
  const timeZone = user?.settings.timeZone ?? 'Asia/Karachi';
  const today = todayIn(timeZone);
  const dateQuery = query.get('date');
  const selected = isDate(routeDate) ? routeDate : isDate(dateQuery) ? dateQuery : today;
  const viewQuery = query.get('view');
  const view: View = routeDate !== undefined ? 'day' : options.find((item) => item === viewQuery) ?? 'year';

  function setSelection(date: string, nextView: View = view) {
    if (!isDate(date)) return;
    if (nextView === 'day') navigate('/day/' + date);
    else if (routeDate) navigate('/calendar?' + new URLSearchParams({ view: nextView, date }));
    else setQuery({ view: nextView, date });
  }

  useEffect(() => {
    const api = calendar.current?.getApi();
    if (api && (api.view.type !== views[view] || calendarDate(api.getDate()) !== selected)) {
      api.changeView(views[view], selected);
    }
  }, [view, selected]);

  const byDate = useMemo(() => {
    const result = new Map<string, Mark[]>();
    for (const mark of marks) {
      const day = result.get(mark.date) ?? [];
      day.push(mark);
      result.set(mark.date, day);
    }
    return result;
  }, [marks]);
  const categoryMap = useMemo(() => new Map(categories.map((item) => [item.id, item])), [categories]);
  const events = useMemo(() => occurrences.map((event) => ({
    ...event, start: localWallTime(event.startsAt, timeZone), end: localWallTime(event.endsAt, timeZone),
  })), [occurrences, timeZone]);
  const scheduledDates = useMemo(() => {
    const days = new Set<string>();
    if (!range) return days;
    for (const event of events) {
      const start = event.start.slice(0, 10);
      const end = event.end.slice(0, 10);
      const day = new Date((start < range.start ? range.start : start) + 'T00:00:00Z');
      for (let value = calendarDate(day); value < range.end &&
        (value < end || (value === end && event.end > value + 'T00:00')); value = calendarDate(day)) {
        days.add(value);
        day.setUTCDate(day.getUTCDate() + 1);
      }
    }
    return days;
  }, [events, range]);

  if (routeDate !== undefined && !isDate(routeDate)) return <Navigate to={'/day/' + today} replace />;

  function move(direction: 'prev' | 'next') {
    const api = calendar.current?.getApi();
    if (!api) return;
    api[direction]();
    const target = calendarDate(api.getDate());
    if (isDate(target)) setSelection(target);
    else api.gotoDate(selected);
  }

  return <>
    <div className="page-heading calendar-heading">
      <div><h1>{routeDate ? 'My Day' : 'Calendar'}</h1></div>
      {routeDate && <Link to={'/calendar?view=year&date=' + selected} className="secondary">Back to calendar</Link>}
    </div>
    {error && <div className="calendar-error">
      <p role="alert" className="error">{error}</p><button className="secondary" type="button" onClick={retry}>Reload calendar</button>
    </div>}
    <div className="calendar-layout">
      <section className="panel calendar-panel" aria-label="Calendar">
        <div className="calendar-tools">
          <div className="calendar-navigation">
            <button className="icon-button" type="button" aria-label={'Previous ' + view} onClick={() => move('prev')}><ChevronLeft size={19} /></button>
            <button className="icon-button" type="button" aria-label={'Next ' + view} onClick={() => move('next')}><ChevronRight size={19} /></button>
            <button className="secondary" type="button" onClick={() => setSelection(today)}>Today</button>
          </div>
          <form key={selected} className="calendar-jump" onSubmit={(event) => {
            event.preventDefault();
            const date = new FormData(event.currentTarget).get('date');
            if (typeof date === 'string') setSelection(date);
          }}>
            <label htmlFor="calendar-jump">Go to date</label>
            <input id="calendar-jump" name="date" type="date" defaultValue={selected}
              min="1000-01-01" max="9999-12-31" required />
            <button className="secondary" type="submit">Go</button>
          </form>
        </div>
        <div className="calendar-tools calendar-view-row">
          <h2 aria-live="polite">{range?.title}</h2>
          <div className="calendar-views" role="group" aria-label="Calendar view">
            {options.map((option) => <button className="secondary" type="button" key={option}
              aria-pressed={view === option} onClick={() => setSelection(selected, option)}>{option}</button>)}
          </div>
        </div>
        <FullCalendar
          ref={calendar}
          plugins={plugins}
          initialView={views[view]}
          initialDate={selected}
          timeZone="UTC"
          now={today}
          headerToolbar={false}
          height="auto"
          firstDay={1}
          fixedWeekCount={false}
          showNonCurrentDates={false}
          multiMonthMinWidth={225}
          multiMonthMaxColumns={3}
          navLinks
          navLinkDayClick={(value) => setSelection(calendarDate(value), 'day')}
          navLinkWeekClick={(value) => setSelection(calendarDate(value), 'week')}
          datesSet={({ start, end, view: visible }) => {
            const next = { start: calendarDate(start), end: calendarDate(end), title: visible.title };
            setRange((current) => current?.start === next.start && current.end === next.end && current.title === next.title ? current : next);
          }}
          dayCellClassNames={({ date }) => calendarDate(date) === selected ? ['lifeos-selected-date'] : []}
          dayCellContent={({ date, dayNumberText }) => {
            const day = calendarDate(date);
            const items = byDate.get(day) ?? [];
            return <span className="calendar-day-number">{dayNumberText}{(items.length > 0 || scheduledDates.has(day)) && <span className="calendar-dots"
              aria-label={[...items.map((item) => categoryMap.get(item.categoryId)?.name ?? 'Marked date'),
                ...(scheduledDates.has(day) ? ['Scheduled events'] : [])].join(', ')}>
              {items.slice(0, 3).map((item) => <span key={item.id} className="mark-dot" aria-hidden="true"
                style={{ backgroundColor: categoryMap.get(item.categoryId)?.color }} />)}
              {items.length > 3 && <small aria-hidden="true">+{items.length - 3}</small>}
              {scheduledDates.has(day) && <span className="mark-dot event-dot" aria-hidden="true" />}
            </span>}</span>;
          }}
          dayMaxEvents={3}
          events={view === 'year' ? [] : [...events.map((event) => ({
            id: event.id, start: event.start, end: event.end, title: event.title, allDay: false, interactive: true,
            backgroundColor: 'var(--surface)', textColor: 'var(--text)',
            borderColor: categoryMap.get(event.categoryId ?? '')?.color ?? 'var(--accent)',
            extendedProps: { eventId: event.eventId },
          })), ...(view === 'week' || view === 'day' ? marks.map((mark) => {
            const category = categoryMap.get(mark.categoryId);
            return {
              id: mark.id, start: mark.date, allDay: true, title: mark.label || category?.name || 'Date mark',
              backgroundColor: 'var(--surface)', borderColor: category?.color, textColor: 'var(--text)',
              interactive: true,
            };
          }) : [])]}
          eventClick={({ event }) => {
            if (event.extendedProps.eventId) navigate('/events/' + event.extendedProps.eventId + '?date=' + selected);
            else setSelection(event.startStr, 'day');
          }}
        />
      </section>
      <DaySummary key={selected} date={selected} showPlanner={Boolean(routeDate)} marks={byDate.get(selected) ?? []}
        categories={categories} loading={loading} busy={busy}
        events={events.filter((event) => event.start.slice(0, 10) <= selected && event.end > selected + 'T00:00')}
        timeZone={timeZone} completeEvent={(id, completed) => mutate(() => eventApi.complete(id, completed))}
        saveMark={(category, label) => mutate(() => calendarApi.saveMark(selected, category, label))}
        deleteMark={(id) => mutate(() => calendarApi.deleteMark(id))}
        addCategory={(name, color) => mutate(() => calendarApi.addCategory(name, color))}
      />
    </div>
  </>;
}
