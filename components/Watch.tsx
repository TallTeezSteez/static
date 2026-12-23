'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, Shuffle } from 'lucide-react';
import { ago, get, post, type Home, type Pick, type TimeBucket } from './api';
import Feature, { FEATURED } from './Feature';
import Feed from './Feed';
import Row from './Row';
import { CardSkeletons } from './Skeleton';
import Tabs from './Tabs';
import { PickCard, type PickActions } from './PickCard';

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

/** The Watch screen. "For you" is what he's partway through, tonight's picks and a row per shelf; New and each shelf open as their own page. */
export default function Watch({ actions, version, arrived, onNewSeen, openSettings }: Props) {
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState('');
  const [time, setTime] = useState<TimeBucket | ''>('');
  const [busy, setBusy] = useState('');
  const [dry, setDry] = useState(false);
  const [view, setViewState] = useState('home'); // 'home', 'new', or a shelf's id
  const [lap, setLap] = useState(0); // goes up to start the endless lists over
  const page = useRef<HTMLDivElement>(null);
  const shown = useRef<Set<string>>(new Set()); // everything put on screen this visit, so a reroll never repeats

  const remember = (picks: Pick[]) => picks.forEach((p) => shown.current.add(p.id));

  const load = useCallback(async () => {
    try {
      const h = await get<Home>('/api/home');
      remember(h.resume);
      remember(h.tonight);
      h.shelves.forEach((s) => remember(s.picks));
      setHome(h);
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

  // A thumbs-down, "already watched" or "hide channel" anywhere removes the card everywhere.
  useEffect(() => {
    const onGone = (e: Event) => {
      const { id, channelId } = (e as CustomEvent).detail as { id: string; channelId?: string };
      const keep = (p: Pick) => p.id !== id && (!channelId || p.channelId !== channelId);
      setHome((h) => h && { ...h, resume: h.resume.filter(keep), tonight: h.tonight.filter(keep), shelves: h.shelves.map((s) => ({ ...s, picks: s.picks.filter(keep) })) });
    };
    window.addEventListener('static:gone', onGone);
    return () => window.removeEventListener('static:gone', onGone);
  }, []);

  async function fetchPicks(shelf: string | null, n: number, bucket: TimeBucket | ''): Promise<Pick[]> {
    const qs = new URLSearchParams({ n: String(n) });
    if (shelf) qs.set('shelf', shelf);
    if (bucket) qs.set('time', bucket);
    const exclude = [...shown.current].slice(-580);
    if (exclude.length) qs.set('exclude', exclude.join(','));
    let r = await get<{ picks: Pick[]; exhausted: boolean }>(`/api/picks?${qs}`);
    if (r.picks.length === 0 && exclude.length) {
      // Been through everything: start the lap over instead of showing an empty row.
      shown.current.clear();
      qs.delete('exclude');
      r = await get(`/api/picks?${qs}`);
      if (r.picks.length) actions.toast("That's everything for now. Starting over.");
    }
    remember(r.picks);
    return r.picks;
  }

  async function reroll(bucket: TimeBucket | '' = time) {
    setBusy('tonight');
    try {
      const picks = await fetchPicks(null, 12, bucket);
      setDry(picks.length === 0);
      setHome((h) => h && { ...h, tonight: picks });
    } catch (e) { actions.toast((e as Error).message); }
    setBusy('');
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

  // R rerolls tonight's picks, unless he's typing, a dialog is open or he's on another shelf.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (view === 'home' && (e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !document.querySelector('.scrim')) reroll();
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
        <button key={t.id} className={time === t.id ? 'on' : ''} onClick={() => { setTime(t.id); if (view === 'home') reroll(t.id); }}>{t.label}</button>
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
                <h1>Tonight&apos;s picks</h1>
                <span className="grow" />
                {lengths}
                <button className="btn" onClick={() => reroll()} disabled={busy === 'tonight'} title="Reroll (R)">
                  {busy === 'tonight' ? <span className="spinner" /> : <Shuffle className="icon" />} Reroll
                </button>
              </div>
              {home.tonight.length === 0 ? (
                <div className="muted blank">{dry ? 'Nothing that length right now. Try another length, or get new videos.' : 'Nothing left to pick from. New videos come in every morning, or get some now.'}</div>
              ) : <Feature picks={home.tonight} actions={actions} />}

              {home.resume.length > 0 && (
                <Row name="Continue watching">
                  {home.resume.map((p) => <PickCard key={p.id} pick={p} queue={home.resume} actions={actions} />)}
                </Row>
              )}

              {home.tonight.length > FEATURED && (
                <section>
                  <div className="rowhead"><h2>More for tonight</h2></div>
                  <div className="grid">
                    {home.tonight.slice(FEATURED).map((p) => <PickCard key={p.id} pick={p} queue={home.tonight} actions={actions} />)}
                  </div>
                </section>
              )}

              {home.shelves.map((s) => (
                <Row key={s.id} name={s.name} onOpen={() => setView(s.id)}>
                  {s.picks.map((p) => <PickCard key={p.id} pick={p} queue={s.picks} actions={actions} />)}
                </Row>
              ))}

              <div className="rowhead"><h2>Keep browsing</h2></div>
              <Feed key={lap} time="" skip={() => [...shown.current]} onLoaded={remember} actions={actions} emptyText="That's everything for now. New videos come in every morning." />
            </>
          ) : (
            <>
              <div className="pagehead">
                <h1>{shelf ? shelf.name : 'New'}</h1>
                {!shelf && <span className="sub">Newest first{home.lastGather ? `, last checked ${ago(home.lastGather)}` : ''}</span>}
                <span className="grow" />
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
