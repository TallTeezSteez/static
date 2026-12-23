'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Gamepad2, List, RefreshCw } from 'lucide-react';
import { get, post, type GamesPage, type PlatformId, type Release } from './api';
import { Lead, Row } from './Paper';

type Props = { toast: (msg: string) => void; openSettings: (section: string) => void };
type Filter = 'all' | PlatformId;
type View = 'list' | 'calendar';
type Size = 'big' | 'all';

const FILTERS: { id: Filter; name: string }[] = [
  { id: 'all', name: 'All' }, { id: 'pc', name: 'PC' }, { id: 'xbox', name: 'Xbox' }, { id: 'ps', name: 'PlayStation' },
];
const PLATFORM_NAME: Record<PlatformId, string> = { pc: 'PC', xbox: 'Xbox', ps: 'PlayStation' };
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Release days are calendar dates, not moments, so they are read and shown in UTC to keep the day from sliding.
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const fmt = (day: string, opts: Intl.DateTimeFormatOptions) => asDate(day).toLocaleDateString([], { ...opts, timeZone: 'UTC' });
const addDays = (day: string, n: number) => new Date(asDate(day).getTime() + n * 86400_000).toISOString().slice(0, 10);

function remember<T extends string>(key: string, fallback: T, allowed: readonly T[]): T {
  try { const v = localStorage.getItem(key) as T | null; return v && allowed.includes(v) ? v : fallback; } catch { return fallback; }
}
function store(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* private mode */ } }

function Platforms({ list }: { list: PlatformId[] }) {
  return <span className="plats">{list.map((p) => <span key={p} className={`plat ${p}`}>{PLATFORM_NAME[p]}</span>)}</span>;
}

function ReleaseRow({ r, today }: { r: Release; today: string }) {
  const when = !r.exact ? r.label : r.day === today ? 'Today' : r.day === addDays(today, 1) ? 'Tomorrow' : fmt(r.day, { weekday: 'short', month: 'short', day: 'numeric' });
  const body = (
    <>
      <span className="cover">
        <Gamepad2 className="icon" />
        {r.cover && <img src={r.cover} alt="" loading="lazy" onError={(e) => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }} />}
      </span>
      <span className={`when${r.day === today && r.exact ? ' now' : ''}`}>{when}</span>
      <b>{r.name}</b>
      <Platforms list={r.platforms} />
    </>
  );
  return r.url ? <a className="rel" href={r.url} target="_blank" rel="noopener noreferrer">{body}</a> : <div className="rel">{body}</div>;
}

/** Releases in date order under plain headings: this week, next week, then by month, with loose dates last. */
function ReleaseList({ releases, today }: { releases: Release[]; today: string }) {
  const groups = useMemo(() => {
    const weekEnd = addDays(today, 6 - asDate(today).getUTCDay()); // through Saturday
    const out: { name: string; items: Release[] }[] = [];
    const put = (name: string, r: Release) => {
      const g = out.find((x) => x.name === name);
      if (g) g.items.push(r); else out.push({ name, items: [r] });
    };
    for (const r of releases.filter((x) => x.exact)) {
      put(r.day <= weekEnd ? 'This week' : r.day <= addDays(weekEnd, 7) ? 'Next week' : fmt(r.day, { month: 'long', year: 'numeric' }), r);
    }
    for (const r of releases.filter((x) => !x.exact)) put('Date not locked in', r);
    return out;
  }, [releases, today]);
  return (
    <div className="relgroups">
      {groups.map((g) => (
        <div className="relgroup" key={g.name}>
          <h3>{g.name} <span className="muted">{g.items.length}</span></h3>
          <div className="rels">{g.items.map((r) => <ReleaseRow key={`${r.gameId}:${r.day}`} r={r} today={today} />)}</div>
        </div>
      ))}
    </div>
  );
}

/** A month grid. Each day shows its games; click a day to see them in full underneath. */
function ReleaseCalendar({ releases, today }: { releases: Release[]; today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState<string | null>(null);
  const exact = useMemo(() => releases.filter((r) => r.exact), [releases]);
  const byDay = useMemo(() => {
    const m = new Map<string, Release[]>();
    for (const r of exact) { if (!m.has(r.day)) m.set(r.day, []); m.get(r.day)!.push(r); }
    return m;
  }, [exact]);
  const lastMonth = exact.length ? exact[exact.length - 1].day.slice(0, 7) : month;
  const first = `${month}-01`;
  const shift = (n: number) => {
    const d = asDate(first);
    d.setUTCMonth(d.getUTCMonth() + n);
    setMonth(d.toISOString().slice(0, 7));
    setPicked(null);
  };
  const lead = asDate(first).getUTCDay();
  const daysIn = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const loose = releases.filter((r) => !r.exact && r.day.slice(0, 7) === month);
  const shown = picked ? byDay.get(picked) || [] : [];
  return (
    <div className="cal">
      <div className="calhead">
        <button className="iconbtn" onClick={() => shift(-1)} disabled={month <= today.slice(0, 7)} aria-label="Earlier month"><ChevronLeft className="icon" /></button>
        <b>{fmt(first, { month: 'long', year: 'numeric' })}</b>
        <button className="iconbtn" onClick={() => shift(1)} disabled={month >= lastMonth} aria-label="Later month"><ChevronRight className="icon" /></button>
      </div>
      <div className="calgrid">
        {WEEKDAYS.map((d) => <div className="dow" key={d}>{d}</div>)}
        {cells.map((day, i) => {
          if (!day) return <div className="cell blank" key={`b${i}`} />;
          const items = byDay.get(day) || [];
          return (
            <button key={day} className={`cell${day === today ? ' today' : ''}${day < today ? ' past' : ''}${picked === day ? ' on' : ''}`}
              disabled={items.length === 0} onClick={() => setPicked(picked === day ? null : day)}
              aria-label={`${fmt(day, { month: 'long', day: 'numeric' })}: ${items.length} game${items.length === 1 ? '' : 's'}`}>
              <span className="num">{Number(day.slice(8))}</span>
              {items.slice(0, 3).map((r) => <span className={`ev ${r.platforms[0]}`} key={r.gameId}>{r.name}</span>)}
              {items.length > 3 && <span className="more">+{items.length - 3} more</span>}
              {items.length > 0 && <span className="count">{items.length}</span>}
            </button>
          );
        })}
      </div>
      {picked && (
        <div className="relgroup">
          <h3>{fmt(picked, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
          <div className="rels">{shown.map((r) => <ReleaseRow key={r.gameId} r={r} today={today} />)}</div>
        </div>
      )}
      {loose.length > 0 && (
        <div className="relgroup">
          <h3>Sometime by the end of this month <span className="muted">{loose.length}</span></h3>
          <div className="rels">{loose.map((r) => <ReleaseRow key={`${r.gameId}:${r.day}`} r={r} today={today} />)}</div>
        </div>
      )}
    </div>
  );
}

/** Games: what's coming out on PC, Xbox and PlayStation, and the gaming news, with one platform filter for both. */
export default function Games({ toast, openSettings }: Props) {
  const [data, setData] = useState<GamesPage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilterState] = useState<Filter>('all');
  const [view, setViewState] = useState<View>('list');
  const [size, setSizeState] = useState<Size>('big');

  const load = useCallback(() => get<GamesPage>('/api/games').then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => {
    setFilterState(remember<Filter>('static:games-filter', 'all', ['all', 'pc', 'xbox', 'ps']));
    setViewState(remember<View>('static:games-view', 'list', ['list', 'calendar']));
    setSizeState(remember<Size>('static:games-size', 'big', ['big', 'all']));
    load();
  }, [load]);
  useEffect(() => {
    const again = () => { load(); };
    window.addEventListener('static:paper-updated', again);
    return () => window.removeEventListener('static:paper-updated', again);
  }, [load]);

  const setFilter = (f: Filter) => { setFilterState(f); store('static:games-filter', f); };
  const setView = (v: View) => { setViewState(v); store('static:games-view', v); };
  const setSize = (v: Size) => { setSizeState(v); store('static:games-size', v); };

  async function refresh() {
    setBusy(true);
    try {
      const r = await post<any>('/api/games/refresh');
      toast(r.releases?.error ? `Release dates didn't update: ${r.releases.error}` : r.feeds?.added ? `${r.feeds.added} new articles` : 'Up to date');
      await load();
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  }

  if (error && !data) return <div className="page"><div className="notice err">{error}</div></div>;
  if (!data) return <div className="center"><span className="spinner" /></div>;

  const mine = data.releases.filter((r) => filter === 'all' || r.platforms.includes(filter));
  const big = mine.filter((r) => r.hypes >= data.bigHypes);
  const releases = size === 'all' ? mine : big;
  const news = data.news.filter((s) => filter === 'all' || s.platform === filter || s.platform === null);

  return (
    <div className="page">
      <div className="paper gamespage">
        <div className="pagehead">
          <h1>Games</h1>
          <span className="grow" />
          <div className="cluster">
            <div className="segmented" role="group" aria-label="Platform">
              {FILTERS.map((f) => <button key={f.id} className={`${filter === f.id ? 'on ' : ''}f-${f.id}`} onClick={() => setFilter(f.id)}>{f.name}</button>)}
            </div>
            <button className="iconbtn" onClick={refresh} disabled={busy} aria-label="Check for updates" data-tip="Check for updates">
              {busy ? <span className="spinner" /> : <RefreshCw className="icon" />}
            </button>
          </div>
        </div>

        <section className="psection">
          <div className="gamehead">
            <h2>Coming soon</h2>
            <span className="grow" />
            {mine.length > 0 && (
              <div className="segmented" role="group" aria-label="Which games">
                <button className={size === 'big' ? 'on' : ''} aria-pressed={size === 'big'} onClick={() => setSize('big')}>Big games <span className="muted">{big.length}</span></button>
                <button className={size === 'all' ? 'on' : ''} aria-pressed={size === 'all'} onClick={() => setSize('all')}>All games <span className="muted">{mine.length}</span></button>
              </div>
            )}
            <div className="segmented" role="group" aria-label="View">
              <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}><List className="icon" /> List</button>
              <button className={view === 'calendar' ? 'on' : ''} onClick={() => setView('calendar')}><CalendarDays className="icon" /> Calendar</button>
            </div>
          </div>
          {mine.length > 0 && (
            <p className="gamesnote">{size === 'big'
              ? `Games at least ${data.bigHypes} people are waiting for on IGDB, where these dates come from.`
              : 'Big games plus the small and indie ones that only a few people are waiting for.'}</p>
          )}
          {!data.keys && (
            <div className="notice">
              <span className="grow">Release dates come from a free game database that uses your Twitch keys. Add them once and this fills in.</span>
              <button className="btn small" onClick={() => openSettings('live')}>Add Twitch keys</button>
            </div>
          )}
          {data.keys && data.releasesError && (
            <div className="notice warn"><span className="grow">Release dates didn&apos;t update: {data.releasesError}. {data.releases.length ? 'Showing the last list that came in.' : ''}</span></div>
          )}
          {data.keys && releases.length === 0 && !data.releasesError && (
            <div className="muted">{mine.length ? 'No big games on this platform yet. Pick All games to see the smaller ones.' : 'Nothing has come in yet. Press the refresh button at the top.'}</div>
          )}
          {releases.length > 0 && (view === 'list' ? <ReleaseList releases={releases} today={data.today} /> : <ReleaseCalendar releases={releases} today={data.today} />)}
        </section>

        {news.length === 0 && <section className="psection"><h2>News</h2><div className="muted">No gaming news yet. It fills in every morning, or press the refresh button at the top.</div></section>}
        {news.map((s) => (
          <section className="psection" key={s.id}>
            <h2 className={s.platform ? `h-${s.platform}` : ''}>{s.name === 'Gaming' ? 'News for every platform' : `${s.name} news`}</h2>
            <div className="pcols">
              <Lead a={s.articles[0]} />
              <div>{s.articles.slice(1).map((a) => <Row key={a.id} a={a} />)}</div>
            </div>
          </section>
        ))}
        {data.feedProblems > 0 && (
          <div className="footnote">
            {data.feedProblems} of the gaming feeds {data.feedProblems === 1 ? "isn't" : "aren't"} answering. <button className="btn link" onClick={() => openSettings('paper')}>See which</button>
          </div>
        )}
      </div>
    </div>
  );
}
