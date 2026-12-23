'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { get, type Pick, type TimeBucket } from './api';
import { PickCard, type PickActions } from './PickCard';
import { CardSkeletons } from './Skeleton';

type Props = {
  shelf?: string;
  sort?: 'new';
  time: TimeBucket | '';
  skip?: () => string[]; // already on screen elsewhere, so not repeated here
  first?: Pick[]; // already fetched, so it opens with these instead of loading
  startOver?: () => void; // everything in `skip` has gone by and nothing is left: forget it and go around again
  onLoaded?: (picks: Pick[]) => void;
  actions: PickActions;
  emptyText: string;
};
const PAGE = 40;

/** An endless grid: more videos load as he nears the bottom. Give it a new `key` to start over. */
export default function Feed({ shelf, sort, time, first, skip, startOver, onLoaded, actions, emptyText }: Props) {
  const [picks, setPicks] = useState<Pick[]>(first || []);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [round, setRound] = useState(0); // goes up after every load, so the bottom is looked at again
  const have = useRef(new Set<string>((first || []).map((p) => p.id)));
  const busy = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  const more = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setError('');
    try {
      const page = () => {
        const qs = new URLSearchParams({ n: String(PAGE) });
        if (shelf) qs.set('shelf', shelf);
        if (sort) qs.set('sort', sort);
        if (time) qs.set('time', time);
        const exclude = [...new Set([...(skip?.() || []), ...have.current])].slice(-580); // the server reads up to 600
        if (exclude.length) qs.set('exclude', exclude.join(','));
        return get<{ picks: Pick[]; exhausted: boolean }>(`/api/picks?${qs}`);
      };
      let r = await page();
      if (r.picks.length === 0 && have.current.size === 0 && startOver) { startOver(); r = await page(); }
      const fresh = r.picks.filter((p) => !have.current.has(p.id));
      fresh.forEach((p) => have.current.add(p.id));
      onLoaded?.(fresh);
      setPicks((old) => [...old, ...fresh]);
      if (r.exhausted || fresh.length === 0) setDone(true);
      setRound((n) => n + 1);
    } catch (e) { setError((e as Error).message); }
    busy.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shelf, sort, time]);

  // The first page can't wait for the bottom to come near: on a phone the gray stand-ins push it far down.
  useEffect(() => { if (have.current.size === 0) more(); }, [more]);

  useEffect(() => {
    const el = end.current;
    if (!el || done) return;
    const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) more(); }, { root: el.closest('.main'), rootMargin: '900px 0px' });
    near.observe(el);
    return () => near.disconnect();
  }, [more, done, round]);

  useEffect(() => {
    const onGone = (e: Event) => {
      const { id, channelId } = (e as CustomEvent).detail as { id: string; channelId?: string };
      setPicks((all) => all.filter((p) => p.id !== id && (!channelId || p.channelId !== channelId)));
    };
    window.addEventListener('static:gone', onGone);
    return () => window.removeEventListener('static:gone', onGone);
  }, []);

  return (
    <>
      {picks.length > 0 && <div className="grid wall">{picks.map((p) => <PickCard key={p.id} pick={p} queue={picks} actions={actions} />)}</div>}
      {!done && !error && picks.length === 0 && <CardSkeletons />}
      <div className="feedend" ref={end}>
        {error ? <div className="notice err">{error} <button className="btn small" onClick={more}>Try again</button></div>
          : !done ? picks.length > 0 && <span className="spinner" />
          : picks.length ? "That's everything for now. New videos come in every morning." : emptyText}
      </div>
    </>
  );
}
