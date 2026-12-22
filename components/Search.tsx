'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Search as Glass, X } from 'lucide-react';
import { get, type Pick, type SearchPage } from './api';
import { PickCard, type PickActions } from './PickCard';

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
      {text && <button type="button" className="iconbtn" aria-label="Clear search" onClick={() => { setText(''); onClear(); }}><X className="icon" /></button>}
    </form>
  );
}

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
  const alive = useRef(true);

  const load = useCallback(async (page: string) => {
    setBusy(true);
    setError('');
    try {
      const r = await get<SearchPage>(`/api/search?${new URLSearchParams({ q: query, page })}`);
      if (!alive.current) return;
      setResults((old) => { const have = new Set(old.map((p) => p.id)); return [...old, ...r.results.filter((p) => !have.has(p.id))]; });
      setNext(r.next);
    } catch (e) { if (alive.current) setError((e as Error).message); }
    if (alive.current) setBusy(false);
  }, [query]);

  useEffect(() => {
    alive.current = true;
    if (hasKey) load('');
    return () => { alive.current = false; };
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
        <div className="segmented">
          {LENGTHS.map((l) => <button key={l.id} className={length === l.id ? 'on' : ''} onClick={() => setLength(l.id)}>{l.label}</button>)}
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
      {busy && hasKey && <div className="center"><span className="spinner" /></div>}
      {!busy && !error && shown.length === 0 && (
        <div className="muted">{results.length ? 'Nothing that long in these results.' : 'YouTube found nothing for that. Try other words.'}</div>
      )}
      {!busy && next && <div className="rowhead"><button className="btn" onClick={() => load(next)}>More results</button></div>}
    </div>
  );
}
