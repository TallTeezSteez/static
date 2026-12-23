'use client';
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Play, RefreshCw } from 'lucide-react';
import { ago, compact, get, type LiveData, type LiveItem, type ShowSlot } from './api';
import { PLATFORM, PlatformBadge, PlatformLogo, type PlatformName } from './Platform';
import type { NowPlaying } from './Player';
import { CardSkeletons } from './Skeleton';

type Props = { playLive: (now: NowPlaying) => void; openSettings: (section: string) => void; tz: string };

const NOTES: Record<string, string> = {
  'youtube-not-set-up': 'YouTube streams show up once your YouTube key is added.',
  'twitch-not-set-up': 'Twitch streams show up once your Twitch keys are added.',
  'youtube-quota': "YouTube's free daily limit is used up, so its live list is paused until tomorrow.",
  'youtube-unavailable': "YouTube isn't answering right now.",
  'twitch-unavailable': "Twitch isn't answering right now. It's blocked on some work networks.",
};

const PLATFORMS: PlatformName[] = ['youtube', 'twitch'];
const FILTER_KEY = 'static-live-filter'; // remembered per device
type Filter = 'all' | PlatformName;
const savedFilter = (): Filter => {
  try { const v = localStorage.getItem(FILTER_KEY); return v === 'youtube' || v === 'twitch' ? v : 'all'; } catch { return 'all'; }
};

/** Who comes first, then what: the channel is the headline, the stream's title sits under it. */
export function LiveCard({ item, onPlay, followed }: { item: LiveItem; onPlay: () => void; followed?: boolean }) {
  const started = item.startsAt && Date.parse(item.startsAt) <= Date.now() ? `Started ${ago(item.startsAt)}` : '';
  return (
    <button className="livecard" onClick={onPlay} aria-label={`Watch ${item.channel} on ${PLATFORM[item.platform]}`}>
      <span className="thumb">
        {item.thumb && <img src={item.thumb} alt="" loading="lazy" />}
        <PlatformBadge platform={item.platform} />
        {item.viewers !== null && <span className="dur frost"><span className="livedot" /> {compact(item.viewers)} watching</span>}
      </span>
      <b className="who">{item.channel}</b>
      {item.title && <span className="what">{item.title}</span>}
      {(item.game || started || followed) && <span className="facts">{followed && <span className="fresh">You follow</span>}{item.game && <span className="pill">{item.game}</span>}{started && <span>{started}</span>}</span>}
    </button>
  );
}

/** What the player needs to put a live stream on. */
export const liveNow = (i: LiveItem): NowPlaying => (i.platform === 'twitch'
  ? { kind: 'twitch', login: i.id, title: i.title, channel: i.channel }
  : { kind: 'ytlive', id: i.id, title: i.title, channel: i.channel });

/** Who's live right now on YouTube and Twitch, what's scheduled, and the week of regular shows. */
export default function Live({ playLive, openSettings, tz }: Props) {
  const [data, setData] = useState<LiveData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilterState] = useState<Filter>(savedFilter);

  const load = useCallback(async (force = false) => {
    setBusy(true);
    try { setData(await get<LiveData>(`/api/live${force ? '?force=1' : ''}`)); setError(''); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 5 * 60_000);
    return () => clearInterval(timer);
  }, [load]);

  if (error && !data) return <div className="page"><div className="notice err">{error}</div></div>;
  if (!data) return <div className="page"><CardSkeletons /></div>;

  const play = (i: LiveItem) => playLive(liveNow(i));
  const total = data.youtube.length + data.twitch.length;
  const shown = PLATFORMS.filter((p) => filter === 'all' || filter === p);
  const off = (p: PlatformName) => data.notes.some((n) => n.startsWith(`${p}-`)); // its own notice already says why it's empty
  const setFilter = (f: Filter) => {
    setFilterState(f);
    try { localStorage.setItem(FILTER_KEY, f); } catch { /* fine */ }
  };
  const upcoming = data.upcoming.filter((u) => shown.includes(u.platform));
  const week = data.week.filter((s) => shown.includes(s.platform));
  const streamFor = (s: ShowSlot) => (s.live && s.streamId ? data[s.platform].find((i) => i.id === s.streamId) : undefined);
  const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: tz });
  const dayOf = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz });

  return (
    <div className="page">
      <div className="pagehead">
        <h1>Live</h1>
        <div className="segmented" role="group" aria-label="Which streams to show">
          <button className={filter === 'all' ? 'on' : ''} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All {total}</button>
          {PLATFORMS.map((p) => (
            <button key={p} className={`${p}${filter === p ? ' on' : ''}`} aria-pressed={filter === p} onClick={() => setFilter(p)}><PlatformLogo platform={p} /> {PLATFORM[p]} {data[p].length}</button>
          ))}
        </div>
        <span className="sub">Checked {ago(data.at)}</span>
        <span className="grow" />
        <button className="btn small" onClick={() => load(true)} disabled={busy}>{busy ? <span className="spinner" /> : <RefreshCw className="icon" />} Check now</button>
      </div>
      <div className="stack">
        {data.notes.map((n) => (
          <div className={`notice${n.endsWith('not-set-up') ? '' : ' warn'}`} key={n}>
            <span className="grow">{NOTES[n] || n}</span>
            {n.endsWith('not-set-up') && <button className="btn small" onClick={() => openSettings(n.startsWith('twitch') ? 'live' : 'sources')}>Set up</button>}
          </div>
        ))}
      </div>

      {total === 0 && filter === 'all' ? <div className="muted livenone">Nobody you follow is live right now.</div> : shown.map((p) => (
        (data[p].length > 0 || !off(p)) && (
          <section key={p} className="livegroup">
            <div className="rowhead"><h2 className={p}><PlatformLogo platform={p} /> {PLATFORM[p]}</h2><span className="muted">{data[p].length} live</span></div>
            {data[p].length === 0 ? <div className="muted">Nobody you follow is live on {PLATFORM[p]} right now.</div> : (
              <div className="grid">{data[p].map((i) => <LiveCard key={i.id} item={i} onPlay={() => play(i)} />)}</div>
            )}
          </section>
        )
      ))}

      <div className="coming">
        {upcoming.length > 0 && (
          <section>
            <div className="rowhead"><h2>Scheduled streams</h2></div>
            <div className="week">
              {upcoming.map((u) => (
                <div className="slot" key={u.id}>
                  <span className="day">{u.startsAt ? dayOf(u.startsAt) : ''}</span>
                  <span className="time">{u.startsAt ? clock(u.startsAt) : ''}</span>
                  <span className="show"><span className={u.platform}><PlatformLogo platform={u.platform} /></span><span><b>{u.channel}</b> <span className="muted">{u.title}</span></span></span>
                  <a className="btn small" href={u.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="icon" /> Open</a>
                </div>
              ))}
            </div>
          </section>
        )}
        <section>
          <div className="rowhead"><h2>This week&apos;s shows</h2></div>
          {week.length === 0 ? <div className="muted">{data.week.length ? `None on ${PLATFORM[filter as PlatformName]}.` : 'No regular shows saved. Add some in Settings.'}</div> : (
            <div className="week">
              {week.map((s) => {
                const stream = streamFor(s);
                return (
                  <div className={`slot${s.live ? ' on' : ''}`} key={s.showId + s.date}>
                    <span className="day">{s.dayLabel}</span>
                    <span className="time">{s.approx ? '~' : ''}{clock(s.startsAt)}</span>
                    <span className="show"><span className={s.platform}><PlatformLogo platform={s.platform} /></span><span><b>{s.name}</b> {s.live && <span className="pill err">Live now</span>}</span></span>
                    {stream ? <button className="btn small" onClick={() => play(stream)}><Play className="icon" /> Watch</button>
                      : s.url && <a className="btn small" href={s.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="icon" /> Open</a>}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
      <div className="rowhead"><button className="btn ghost small" onClick={() => openSettings('live')}>Edit shows and Twitch channels</button></div>
    </div>
  );
}
