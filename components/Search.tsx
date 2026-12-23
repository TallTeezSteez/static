'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Search as Glass, X } from 'lucide-react';
import { get, post, watchUrl, type FoundChannel, type LiveSearch, type Pick, type SearchPage, type SearchSort, type SearchWhen } from './api';
import { LiveCard, liveNow } from './Live';
import { PickCard, type PickActions } from './PickCard';
import { PlatformLogo } from './Platform';
import type { NowPlaying } from './Player';
import Row from './Row';
import { CardSkeletons } from './Skeleton';

/** The search pill at the top of every page. It searches on Enter, not while typing: each search counts against the day's 100. */
export function SearchBar({ query, onSearch, onClear }: { query: string; onSearch: (q: string) => void; onClear: () => void }) {
  const [text, setText] = useState(query);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { setText(query); }, [query]);

  // "/" jumps to the search bar, same as on YouTube.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || document.querySelector('.scrim')) return;
      e.preventDefault();
      box.current?.focus();
      box.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <form className="searchbox" role="search" onSubmit={(e) => {
      e.preventDefault();
      const q = text.trim();
      if (!q) return;
      box.current?.blur(); // puts the phone keyboard away and gives the player its keys back
      onSearch(q);
    }}>
      <Glass className="icon" />
      <input ref={box} className="bare" type="text" enterKeyHint="search" placeholder="Search YouTube and Twitch" aria-label="Search YouTube and Twitch"
        maxLength={200} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
      {!text && <kbd title="Press / to search">/</kbd>}
      {text && <button type="button" className="iconbtn" aria-label="Clear search" onClick={() => { setText(''); onClear(); }}><X className="icon" /></button>}
    </form>
  );
}

const SORTS: { id: SearchSort; label: string }[] = [
  { id: 'relevance', label: 'Most relevant' }, { id: 'date', label: 'Newest first' }, { id: 'viewCount', label: 'Most views' },
];
const WHENS: { id: SearchWhen; label: string }[] = [
  { id: 'any', label: 'Any time' }, { id: 'today', label: 'Today' }, { id: 'week', label: 'This week' }, { id: 'month', label: 'This month' }, { id: 'year', label: 'This year' },
];
type Length = 'any' | 'mid' | 'long';
const LENGTHS: { id: Length; label: string; min: number }[] = [
  { id: 'any', label: 'Any length', min: 0 }, { id: 'mid', label: 'Over 3 min', min: 180 }, { id: 'long', label: 'Over 20 min', min: 1200 },
];

type Props = { query: string; actions: PickActions; playLive: (now: NowPlaying) => void; hasKey: boolean; openSettings: (section: string) => void };

/** Twitch channels with the name he typed, live or not. */
function Channels({ found, onPlay, toast }: { found: FoundChannel[]; onPlay: (c: FoundChannel) => void; toast: (msg: string) => void }) {
  const [added, setAdded] = useState<string[]>([]);
  const follow = async (c: FoundChannel) => {
    try { await post('/api/twitch/channels', { login: c.login }); setAdded((a) => [...a, c.login]); toast(`${c.name} will show up in Live`); }
    catch (e) { toast((e as Error).message); }
  };
  return (
    <section>
      <div className="rowhead"><h2>Twitch channels</h2></div>
      <div className="channels">
        {found.map((c) => {
          const about = <><b>{c.name}</b><span className="muted">{c.live ? <><span className="livedot" /> Live now</> : c.game ? `Offline, last on ${c.game}` : 'Offline'}</span></>;
          return (
            <div className="channel twitch" key={c.login}>
              {c.picture ? <img src={c.picture} alt="" loading="lazy" /> : <span className="nopic"><PlatformLogo platform="twitch" /></span>}
              {c.live ? <button className="whom" onClick={() => onPlay(c)} aria-label={`Watch ${c.name} on Twitch`}>{about}</button>
                : <a className="whom" href={`https://www.twitch.tv/${c.login}`} target="_blank" rel="noopener noreferrer">{about}</a>}
              {c.followed || added.includes(c.login) ? <span className="pill">In Live</span>
                : <button className="btn small" onClick={() => follow(c)} title="Show this channel on the Live page when it's on">Add to Live</button>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** What YouTube and Twitch have for one search: who's live first, then channels, then videos. */
export default function Search({ query, actions, playLive, hasKey, openSettings }: Props) {
  const [results, setResults] = useState<Pick[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [length, setLength] = useState<Length>('any');
  const [sort, setSort] = useState<SearchSort>('relevance');
  const [when, setWhen] = useState<SearchWhen>('any');
  const [onNow, setOnNow] = useState<LiveSearch | null>(null);
  const asked = useRef(0); // goes up with every request, so a slow answer to old filters is thrown away

  const load = useCallback(async (page: string) => {
    const ask = ++asked.current;
    setBusy(true);
    setError('');
    try {
      const r = await get<SearchPage>(`/api/search?${new URLSearchParams({ q: query, sort, when, page })}`);
      if (ask !== asked.current) return;
      setResults((old) => { const have = new Set(old.map((p) => p.id)); return [...old, ...r.results.filter((p) => !have.has(p.id))]; });
      setNext(r.next);
    } catch (e) { if (ask === asked.current) setError((e as Error).message); }
    if (ask === asked.current) setBusy(false);
  }, [query, sort, when]);

  useEffect(() => {
    setResults([]);
    setNext(null);
    if (hasKey) load('');
    return () => { asked.current += 1; };
  }, [load, hasKey]);

  // The live half comes on its own: it's free, and the filters are only about videos.
  useEffect(() => {
    let dead = false;
    get<LiveSearch>(`/api/search/live?${new URLSearchParams({ q: query })}`).then((r) => { if (!dead) setOnNow(r); }).catch(() => undefined);
    return () => { dead = true; };
  }, [query]);

  const onYouTube = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  const min = LENGTHS.find((l) => l.id === length)!.min;
  const shown = results.filter((p) => p.live !== 'live' && (p.live || p.durationS >= min));
  // YouTube's own results have streams mixed in with the videos: those move up beside Twitch's.
  const live: LiveSearch['live'] = [...(onNow?.live || [])];
  for (const p of results) {
    if (p.live !== 'live' || live.some((i) => i.id === p.id)) continue;
    live.push({ platform: 'youtube', id: p.id, title: p.title, channel: p.channelTitle, viewers: null, thumb: p.thumb, startsAt: null, url: watchUrl(p) });
  }
  const channels = onNow?.channels || [];
  const extras = live.length > 0 || channels.length > 0;
  // Only a card's own buttons take it off this list. A video that plays to the end stays: he searched for it.
  const cardActions: PickActions = {
    ...actions,
    gone: (id, channelId) => { setResults((r) => r.filter((p) => p.id !== id && (!channelId || p.channelId !== channelId))); actions.gone(id, channelId); },
  };

  return (
    <div className="page">
      <div className="pagehead">
        <h1>{query}</h1>
        <span className="grow" />
        <div className="filters">
          <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as SearchSort)}>
            {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <select aria-label="Uploaded" value={when} onChange={(e) => setWhen(e.target.value as SearchWhen)}>
            {WHENS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
          <select aria-label="Length" value={length} onChange={(e) => setLength(e.target.value as Length)}>
            {LENGTHS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </div>
      </div>
      {!hasKey && (
        <div className="notice">Searching YouTube needs your free YouTube key. <button className="btn small" onClick={() => openSettings('sources')}>Add key</button></div>
      )}
      {live.length > 0 && (
        // A fresh row once Twitch answers: otherwise the browser holds onto YouTube's cards and leaves the new first ones scrolled off.
        <Row key={onNow ? 'all' : 'youtube'} name="Live now" count={live.length}>
          {live.map((i) => <LiveCard key={`${i.platform}:${i.id}`} item={i} followed={i.followed} onPlay={() => playLive(liveNow(i))} />)}
        </Row>
      )}
      {channels.length > 0 && <Channels found={channels} toast={actions.toast} onPlay={(c) => playLive({ kind: 'twitch', login: c.login, title: c.name, channel: c.name })} />}
      {onNow?.notes.includes('twitch-unavailable') && <div className="muted searchnote">Twitch isn&apos;t answering right now, so these are only from YouTube.</div>}
      {onNow?.notes.includes('twitch-not-set-up') && (
        <div className="muted searchnote">Searching Twitch needs your free Twitch keys. <button className="btn small" onClick={() => openSettings('live')}>Set up</button></div>
      )}
      {extras && shown.length > 0 && <div className="rowhead"><h2>Videos</h2></div>}
      {shown.length > 0 && <div className="grid">{shown.map((p) => <PickCard key={p.id} pick={p} queue={shown} actions={cardActions} />)}</div>}
      {error && (
        <div className="notice err">
          {error} <a className="btn small" href={onYouTube} target="_blank" rel="noopener noreferrer"><ExternalLink className="icon" /> Search on YouTube</a>
        </div>
      )}
      {busy && hasKey && (results.length ? <div className="center"><span className="spinner" /></div> : <CardSkeletons />)}
      {hasKey && !busy && !error && shown.length === 0 && (
        <div className="muted">{results.some((p) => p.live !== 'live') ? 'Nothing that long in these results.' : when !== 'any' ? 'Nothing from that stretch of time. Try a longer one.' : 'YouTube has no videos for that. Try other words.'}</div>
      )}
      {!busy && next && <div className="rowhead"><button className="btn" onClick={() => load(next)}>More results</button></div>}
    </div>
  );
}
