'use client';
import { useCallback, useEffect, useState } from 'react';
import { Pencil, Play, RefreshCw } from 'lucide-react';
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

/** A streamer's profile picture, or their first letter when there isn't one. */
function Face({ url, name }: { url?: string; name: string }) {
  const [broken, setBroken] = useState(false);
  return <span className="face" aria-hidden="true">{url && !broken ? <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} /> : name.slice(0, 1).toUpperCase()}</span>;
}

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
      <Face url={item.face} name={item.channel} />
      <span className="words">
        <b className="who">{item.channel}</b>
        {item.title && <span className="what">{item.title}</span>}
        {(item.game || started || followed) && <span className="facts">{followed && <span className="fresh">You follow</span>}{item.game && <span className="pill">{item.game}</span>}{started && <span>{started}</span>}</span>}
      </span>
    </button>
  );
}

/** What the player needs to put a live stream on. */
export const liveNow = (i: LiveItem): NowPlaying => (i.platform === 'twitch'
  ? { kind: 'twitch', login: i.id, title: i.title, channel: i.channel }
  : { kind: 'ytlive', id: i.id, title: i.title, channel: i.channel });

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type ComingProps = { platform: PlatformName; thumb?: string; face?: string; name: string; when: string; live?: boolean; title?: string; days?: number[]; url: string; onPlay?: () => void };

/** Something that isn't on yet, or a regular show. Plays here when it's live, otherwise opens its page. */
function ComingCard({ platform, thumb, face, name, when, live, title, days, url, onPlay }: ComingProps) {
  const inner = (
    <>
      <span className={`shot ${platform}`}>{thumb ? <img src={thumb} alt="" loading="lazy" /> : <PlatformLogo platform={platform} />}</span>
      <span className="about">
        <span className="named"><Face url={face} name={name} /><b className="who">{name}</b></span>
        <span className={`when${live ? ' now' : ''}`}>{live && <span className="livedot" />}{when}</span>
        {title && <span className="what">{title}</span>}
        {days && (
          <span className="days" role="img" aria-label={`On ${days.map((d) => DAYS[d]).join(', ')}`}>
            {DAYS.map((d, i) => <span key={d} className={days.includes(i) ? 'on' : ''}>{d[0]}</span>)}
          </span>
        )}
      </span>
      <span className={`go ${platform}`}>{onPlay ? <Play className="icon" /> : <PlatformLogo platform={platform} />}</span>
    </>
  );
  if (onPlay) return <button className="soon" onClick={onPlay} aria-label={`Watch ${name}, live now`}>{inner}</button>;
  return url ? <a className="soon" href={url} target="_blank" rel="noopener noreferrer" title={`Open on ${PLATFORM[platform]}`}>{inner}</a> : <div className="soon">{inner}</div>;
}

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
  const shows = [...new Map([...week].reverse().map((s) => [s.showId, s])).values()].reverse(); // one card a show, at its next time
  const streamFor = (s: ShowSlot) => (s.live && s.streamId ? data[s.platform].find((i) => i.id === s.streamId) : undefined);
  const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: tz });
  const dayOf = (iso: string) => {
    const day = (at: Date) => at.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric', timeZone: tz });
    const d = day(new Date(iso));
    return d === day(new Date()) ? 'Today' : d === day(new Date(Date.now() + 86400_000)) ? 'Tomorrow' : d;
  };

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

      {upcoming.length > 0 && (
        <section>
          <div className="rowhead"><h2>Scheduled streams</h2></div>
          <div className="soonlist">
            {upcoming.map((u) => (
              <ComingCard key={u.id} platform={u.platform} thumb={u.thumb} face={u.face} name={u.channel} title={u.title} url={u.url}
                when={u.startsAt ? `${dayOf(u.startsAt)} at ${clock(u.startsAt)}` : 'Soon'} />
            ))}
          </div>
        </section>
      )}
      <section>
        <div className="rowhead">
          <h2>Regular shows</h2>
          <span className="grow" />
          <button className="btn ghost small" onClick={() => openSettings('live')}><Pencil className="icon" /> Edit shows and channels</button>
        </div>
        {shows.length === 0 ? <div className="muted">{data.week.length ? `None on ${PLATFORM[filter as PlatformName]}.` : 'No regular shows saved. Add some with Edit.'}</div> : (
          <div className="soonlist">
            {shows.map((s) => {
              const stream = streamFor(s);
              return (
                <ComingCard key={s.showId} platform={s.platform} thumb={s.thumb} face={s.face} name={s.name} days={s.days} url={s.url} live={s.live}
                  when={s.live ? 'Live now' : `${s.dayLabel} ${s.approx ? 'around' : 'at'} ${clock(s.startsAt)}`} onPlay={stream && (() => play(stream))} />
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
