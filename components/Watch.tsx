'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, Shuffle } from 'lucide-react';
import { ago, get, post, type Home, type Pick, type TimeBucket } from './api';
import CardSize from './CardSize';
import Feed from './Feed';
import { CardSkeletons } from './Skeleton';
import Tabs from './Tabs';
import { type PickActions } from './PickCard';

type Props = {
  actions: PickActions;
  version: number;
  arrived: number; // new videos that came in since he last looked at New
  onNewSeen: () => void;
  openSettings: (section: string) => void;
};
const TIMES: { id: TimeBucket | ''; label: string }[] = [
  { id: '', label: 'Any length' }, { id: 'short', label: '~20 min' }, { id: 'hour', label: '~1 hour' }, { id: 'long', label: 'A long one' },
];

/** The Watch screen. "For you" is a wall of recommendations that keeps going; New and each shelf open as their own. What he's partway through is in the Library. */
export default function Watch({ actions, version, arrived, onNewSeen, openSettings }: Props) {
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState('');
  const [time, setTime] = useState<TimeBucket | ''>('');
  const [busy, setBusy] = useState('');
  const [first, setFirst] = useState<Pick[] | undefined>(); // the start of the wall, which comes with the home screen
  const [view, setViewState] = useState('home'); // 'home', 'new', or a shelf's id
  const [lap, setLap] = useState(0); // goes up to start the endless lists over
  const page = useRef<HTMLDivElement>(null);
  const shown = useRef<Set<string>>(new Set()); // everything put on screen this visit, so a shuffle never repeats

  const partway = useRef<string[]>([]);

  const remember = (picks: Pick[]) => picks.forEach((p) => shown.current.add(p.id));

  const load = useCallback(async () => {
    try {
      const h = await get<Home>('/api/home');
      partway.current = h.resume.map((p) => p.id);
      remember(h.resume);
      remember(h.tonight);
      setHome(h);
      setFirst(h.tonight);
      setTime('');
      setLap((n) => n + 1);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => { load(); }, [load, version]);

  // New videos wait behind the New button instead of reshuffling the page under him. The very first batch just shows up.
  const catalog = home?.counts.catalog;
  useEffect(() => { if (arrived && catalog === 0) load(); }, [arrived, catalog, load]);

  function setView(v: string) {
    if (v === 'new') { onNewSeen(); if (view === 'new') setLap((n) => n + 1); }
    setViewState(v);
    page.current?.scrollIntoView({ block: 'start' });
  }

  /** Forgets what has gone by, apart from what he's partway through. */
  const forget = () => { shown.current = new Set(partway.current); };

  /** A fresh wall, with nothing he has already been shown. */
  function shuffle() {
    setFirst(undefined);
    setLap((n) => n + 1);
    page.current?.scrollIntoView({ block: 'start' });
  }

  function setLength(t: TimeBucket | '') {
    setTime(t);
    setFirst(undefined);
    forget(); // a length is a filter, so what he just saw still counts
  }

  function gatherMessage(r: any): string {
    const found = (r.gather?.uploads?.videos || 0) + (r.gather?.search?.videos || 0);
    if (r.gather?.skipped?.includes('no-key')) return 'Add your YouTube key first.';
    const limit = r.gather?.skipped?.includes('search-limit') || /limit|quota/i.test(r.gather?.error || '');
    if (limit) return `Found ${found} new videos from your channels. YouTube's search limit for today is used up, so new-channel searches run again tomorrow.`;
    if (r.gather?.error) return r.gather.error;
    return `Found ${found} new videos`;
  }

  async function gatherNow() {
    setBusy('gather');
    try {
      const r = await post<any>('/api/refresh', { force: true, only: 'videos' });
      actions.toast(gatherMessage(r));
      const found = (r.gather?.uploads?.videos || 0) + (r.gather?.search?.videos || 0);
      if (home?.counts.catalog === 0) await load();
      else if (found > 0) {
        setHome((h) => h && { ...h, lastGather: new Date().toISOString() });
        setLap((n) => n + 1);
        setView('new');
      }
    } catch (e) { actions.toast((e as Error).message); }
    setBusy('');
  }

  // R shuffles the wall, unless he's typing, a dialog is open or he's on another shelf.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (view === 'home' && (e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !document.querySelector('.scrim')) shuffle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error) return <div className="page"><div className="notice err">{error} <button className="btn small" onClick={load}>Try again</button></div></div>;
  if (!home) return <div className="page"><CardSkeletons n={12} /></div>;

  const empty = home.counts.catalog === 0;
  const shelf = home.shelves.find((s) => s.id === view);
  const lengths = (
    <div className="segmented">
      {TIMES.map((t) => (
        <button key={t.id} className={time === t.id ? 'on' : ''} onClick={() => setLength(t.id)}>{t.label}</button>
      ))}
    </div>
  );
  return (
    <div className="page" ref={page}>
      {empty ? (
        <div className="welcome">
          <div className="pagehead"><h1>Three steps and it starts filling up</h1></div>
          <div className="checklist">
            <div className="step">
              <span className={`num${home.hasKey ? ' done' : ''}`}>{home.hasKey ? <Check className="icon" /> : 1}</span>
              <span className="grow">Add your free YouTube key, so Static can look for new videos.</span>
              <button className="btn small" onClick={() => openSettings('sources')}>{home.hasKey ? 'Change' : 'Add key'}</button>
            </div>
            <div className="step">
              <span className={`num${home.counts.channels > 0 ? ' done' : ''}`}>{home.counts.channels > 0 ? <Check className="icon" /> : 2}</span>
              <span className="grow">Bring in your YouTube export, so it knows your channels and what you&apos;ve already seen.</span>
              <button className="btn small" onClick={() => openSettings('sources')}>{home.counts.channels > 0 ? 'Import again' : 'Import'}</button>
            </div>
            <div className="step">
              <span className="num">3</span>
              <span className="grow">Get the first batch of videos. Takes under a minute.</span>
              <button className="btn primary" disabled={!home.hasKey || busy === 'gather'} onClick={gatherNow}>
                {busy === 'gather' ? <span className="spinner" /> : <RefreshCw className="icon" />} Get videos
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <Tabs label="Shelves" value={shelf || view === 'new' ? view : 'home'} onPick={setView}
            items={[{ id: 'home', name: 'For you' }, { id: 'new', name: 'New', count: view === 'new' ? 0 : arrived }, ...home.shelves.map((x) => ({ id: x.id, name: x.name }))]}>
            <button className="btn ghost gather" onClick={gatherNow} disabled={busy === 'gather'} aria-label="Get new videos"
              title={home.lastGather ? `Last checked ${ago(home.lastGather)}` : undefined}>
              {busy === 'gather' ? <span className="spinner" /> : <RefreshCw className="icon" />} <span>Get new videos</span>
            </button>
          </Tabs>

          {view === 'home' || (view !== 'new' && !shelf) ? (
            <>
              <div className="pagehead">
                <h1>Recommended</h1>
                <span className="grow" />
                <CardSize />
                {lengths}
                <button className="btn shuffle" onClick={shuffle} title="Show a different set (R)" aria-label="Shuffle"><Shuffle className="icon" /> <span>Shuffle</span></button>
              </div>
              <Feed key={`home ${time} ${lap}`} time={time} first={first} skip={() => [...shown.current]} onLoaded={remember} actions={actions}
                startOver={() => { forget(); actions.toast("That's everything for now. Starting over."); }}
                emptyText={time ? 'Nothing that length right now. Try another length, or get new videos.' : 'Nothing left to pick from. New videos come in every morning, or get some now.'} />
            </>
          ) : (
            <>
              <div className="pagehead">
                <h1>{shelf ? shelf.name : 'New'}</h1>
                {!shelf && <span className="sub">Newest first{home.lastGather ? `, last checked ${ago(home.lastGather)}` : ''}</span>}
                <span className="grow" />
                <CardSize />
                {lengths}
              </div>
              <Feed key={`${view} ${time} ${lap}`} shelf={shelf?.id} sort={shelf ? undefined : 'new'} time={time} actions={actions}
                emptyText="Nothing that length right now. Try another length, or get new videos." />
            </>
          )}
        </>
      )}
    </div>
  );
}
