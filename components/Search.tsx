'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Search as Glass, X } from 'lucide-react';
import { get, type Pick, type SearchPage, type SearchSort, type SearchWhen } from './api';
import { PickCard, type PickActions } from './PickCard';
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
      <input ref={box} className="bare" type="text" enterKeyHint="search" placeholder="Search YouTube" aria-label="Search YouTube"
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

type Props = { query: string; actions: PickActions; hasKey: boolean; openSettings: (section: string) => void };

/** What YouTube has for one search. */
export default function Search({ query, actions, hasKey, openSettings }: Props) {
  const [results, setResults] = useState<Pick[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [length, setLength] = useState<Length>('any');
  const [sort, setSort] = useState<SearchSort>('relevance');
  const [when, setWhen] = useState<SearchWhen>('any');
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

  const onYouTube = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  const min = LENGTHS.find((l) => l.id === length)!.min;
  const shown = results.filter((p) => p.live || p.durationS >= min);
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
        <div className="notice">Searching needs your free YouTube key. <button className="btn small" onClick={() => openSettings('sources')}>Add key</button></div>
      )}
      {shown.length > 0 && <div className="grid">{shown.map((p) => <PickCard key={p.id} pick={p} queue={shown} actions={cardActions} />)}</div>}
      {error && (
        <div className="notice err">
          {error} <a className="btn small" href={onYouTube} target="_blank" rel="noopener noreferrer"><ExternalLink className="icon" /> Search on YouTube</a>
        </div>
      )}
      {busy && hasKey && (results.length ? <div className="center"><span className="spinner" /></div> : <CardSkeletons />)}
      {!busy && !error && shown.length === 0 && (
        <div className="muted">{results.length ? 'Nothing that long in these results.' : when !== 'any' ? 'Nothing from that stretch of time. Try a longer one.' : 'YouTube found nothing for that. Try other words.'}</div>
      )}
      {!busy && next && <div className="rowhead"><button className="btn" onClick={() => load(next)}>More results</button></div>}
    </div>
  );
}
