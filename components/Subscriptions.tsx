'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ExternalLink, Plus, RefreshCw } from 'lucide-react';
import { ago, api, get, post, type Pick, type SubAccount, type SubChannel, type SubChannelPage, type SubsPage, type SubVideos } from './api';
import CardSize from './CardSize';
import { AddChannel } from './Customize';
import { PickCard, type PickActions } from './PickCard';
import { CardSkeletons } from './Skeleton';
import Tabs from './Tabs';

const DAY = 86400_000;
const channelUrl = (id: string) => `https://www.youtube.com/channel/${id}/videos`;

/** Which heading a video goes under, by this device's calendar. */
function dayName(iso: string | null, now = new Date()): string {
  if (!iso) return 'Older';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const at = Date.parse(iso);
  if (at >= today) return 'Today';
  if (at >= today - DAY) return 'Yesterday';
  if (at >= today - 6 * DAY) return 'This week';
  if (at >= today - 13 * DAY) return 'Last week';
  return 'Older';
}

/** Only a card's own buttons take a video off these lists. One that plays to the end stays and says Watched. */
function useCards(actions: PickActions) {
  const [picks, setPicks] = useState<Pick[]>([]);
  useEffect(() => {
    const onGone = (e: Event) => {
      const { id, channelId } = (e as CustomEvent).detail as { id: string; channelId?: string };
      if (!channelId) setPicks((all) => all.map((p) => (p.id === id ? { ...p, seen: true } : p)));
    };
    window.addEventListener('static:gone', onGone);
    return () => window.removeEventListener('static:gone', onGone);
  }, []);
  const cards: PickActions = {
    ...actions,
    gone: (id, channelId) => { setPicks((all) => all.filter((p) => p.id !== id && (!channelId || p.channelId !== channelId))); actions.gone(id, channelId); },
  };
  return { picks, setPicks, cards };
}

function Photo({ channel }: { channel: { title: string; photo: string } }) {
  const [broken, setBroken] = useState(false);
  return <span className="chanpic">{channel.photo && !broken ? <img src={channel.photo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : channel.title.replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 1).toUpperCase() || '?'}</span>;
}

type Props = { actions: PickActions; open: string | null; onOpen: (id: string | null) => void; openSettings: (section: string) => void };

/** Who he's subscribed to and what they put out. `open` is the channel whose own page is showing. */
export default function Subscriptions({ actions, open, onOpen, openSettings }: Props) {
  const [subs, setSubs] = useState<SubsPage | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState('videos');
  const [lap, setLap] = useState(0); // goes up to start the video list over
  const [checking, setChecking] = useState(false);
  const [matching, setMatching] = useState(false); // the "Match YouTube" window

  const load = useCallback(async () => {
    try { setSubs(await get<SubsPage>('/api/subs')); setError(''); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { if (!open) load(); }, [load, open]);

  async function check() {
    setChecking(true);
    try {
      const r = await post<any>('/api/refresh', { force: true, only: 'channels' });
      const found = r.gather?.uploads?.videos || 0;
      actions.toast(r.gather?.skipped?.includes('no-key') ? 'Add your YouTube key first.' : r.gather?.error || (found ? `Found ${found} new video${found === 1 ? '' : 's'}` : 'Nothing new since last time'));
      await load();
      setLap((n) => n + 1);
    } catch (e) { actions.toast((e as Error).message); }
    setChecking(false);
  }
  async function changed() { await load(); await check(); }

  if (open) return <Channel key={open} id={open} actions={actions} onBack={() => onOpen(null)} />;
  if (!subs) return <div className="page">{error ? <div className="notice err">{error} <button className="btn small" onClick={load}>Try again</button></div> : <CardSkeletons n={12} />}</div>;

  const { channels, account } = subs;
  if (channels.length === 0) {
    return (
      <div className="page subs">
        <div className="pagehead"><h1>Subscriptions</h1></div>
        <p className="muted">Nobody here yet. Bring in the channels you&apos;re subscribed to on YouTube.</p>
        <div className="matchbox"><Match hasKey={subs.hasKey} account={account} busy={checking} onChanged={changed} toast={actions.toast} openSettings={openSettings} /></div>
      </div>
    );
  }
  return (
    <div className="page subs">
      <Tabs label="Subscriptions" value={view} onPick={setView} items={[{ id: 'videos', name: 'Videos' }, { id: 'channels', name: 'Channels' }]}>
        <button className="btn ghost gather" onClick={check} disabled={checking} aria-label="Check for new videos" title={subs.lastCheck ? `Last checked ${ago(subs.lastCheck)}` : undefined}>
          {checking ? <span className="spinner" /> : <RefreshCw className="icon" />} <span>Check for new videos</span>
        </button>
      </Tabs>
      {account?.error && <div className="notice warn">Couldn&apos;t match your YouTube subscriptions today. {account.error} Your list is as it was{account.syncedAt ? ` ${ago(account.syncedAt)}` : ''}. <button className="btn small" onClick={() => setMatching(true)}>Fix it</button></div>}
      {view === 'videos'
        ? <Videos key={lap} actions={actions} lastCheck={subs.lastCheck} />
        : <Channels channels={channels} account={account} onOpen={onOpen} onMatch={() => setMatching(true)} onAdded={changed} toast={actions.toast} />}
      {matching && (
        <div className="scrim center" onMouseDown={(e) => { if (e.target === e.currentTarget) setMatching(false); }} onKeyDown={(e) => { if (e.key === 'Escape') setMatching(false); }}>
          <div className="dialog narrow" role="dialog" aria-label="Match YouTube">
            <header>Match YouTube</header>
            <div className="bodypad"><Match hasKey={subs.hasKey} account={account} busy={checking} onChanged={async () => { setMatching(false); await changed(); }} toast={actions.toast} openSettings={openSettings} /></div>
            <footer><span className="grow" /><button className="btn" onClick={() => setMatching(false)}>Close</button></footer>
          </div>
        </div>
      )}
    </div>
  );
}

/** Everything his channels put out, newest first, with more loading as he nears the bottom. */
function Videos({ actions, lastCheck }: { actions: PickActions; lastCheck: string | null }) {
  const { picks, setPicks, cards } = useCards(actions);
  const [error, setError] = useState('');
  const [next, setNext] = useState<string | null>(''); // '' is the first page, null is the end
  const busy = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  const more = useCallback(async () => {
    if (busy.current || next === null) return;
    busy.current = true;
    setError('');
    try {
      const r = await get<SubVideos>(`/api/subs/videos?${new URLSearchParams({ after: next })}`);
      setPicks((old) => { const have = new Set(old.map((p) => p.id)); return [...old, ...r.picks.filter((p) => !have.has(p.id))]; });
      setNext(r.next);
    } catch (e) { setError((e as Error).message); }
    busy.current = false;
  }, [next, setPicks]);

  // The first page can't wait for the bottom to come near: on a phone the gray stand-ins push it far down.
  useEffect(() => { if (next === '') more(); }, [more, next]);
  // `more` changes with every page, so the bottom is looked at again after each one
  useEffect(() => {
    const el = end.current;
    if (!el || !next) return;
    const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) more(); }, { root: el.closest('.main'), rootMargin: '900px 0px' });
    near.observe(el);
    return () => near.disconnect();
  }, [more, next]);

  const days: { name: string; picks: Pick[] }[] = [];
  for (const p of picks) {
    const name = dayName(p.publishedAt);
    if (days[days.length - 1]?.name !== name) days.push({ name, picks: [] });
    days[days.length - 1].picks.push(p);
  }
  return (
    <>
      <div className="pagehead">
        <h1>Subscriptions</h1>
        <span className="sub">Newest first{lastCheck ? `, last checked ${ago(lastCheck)}` : ''}</span>
        <span className="grow" />
        <CardSize />
      </div>
      {days.map((d, i) => (
        <section key={d.name}>
          <div className={`rowhead${i ? '' : ' first'}`}><h2>{d.name}</h2></div>
          <div className="grid wall">{d.picks.map((p) => <PickCard key={p.id} pick={p} queue={picks} actions={cards} />)}</div>
        </section>
      ))}
      {next === '' && !error && <CardSkeletons />}
      <div className="feedend" ref={end}>
        {error ? <div className="notice err">{error} <button className="btn small" onClick={more}>Try again</button></div>
          : next !== null ? picks.length > 0 && <span className="spinner" />
          : picks.length ? "That's the last two months. Open a channel to go back further." : 'No videos from your channels yet. Check for new videos to get them.'}
      </div>
    </>
  );
}

function Channels({ channels, account, onOpen, onMatch, onAdded, toast }: {
  channels: SubChannel[]; account: SubAccount | null; onOpen: (id: string) => void; onMatch: () => void; onAdded: () => void; toast: (m: string) => void;
}) {
  const [find, setFind] = useState('');
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  const [adding, setAdding] = useState(false);
  const text = find.trim().toLowerCase();
  const shown = channels.filter((c) => c.title.toLowerCase().includes(text));
  if (sort === 'name') shown.sort((a, b) => a.title.localeCompare(b.title));
  return (
    <>
      <div className="pagehead">
        <h1>Channels</h1>
        <span className="sub">{channels.length.toLocaleString()} subscribed{account?.syncedAt ? `, matched with ${account.title} ${ago(account.syncedAt)}` : ''}</span>
        <span className="grow" />
        <div className="filters">
          <input type="text" className="findchan" placeholder="Find a channel" aria-label="Find a channel" autoComplete="off" value={find} onChange={(e) => setFind(e.target.value)} />
          <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as 'recent' | 'name')}>
            <option value="recent">Latest video</option>
            <option value="name">A to Z</option>
          </select>
        </div>
        <button className="btn" onClick={() => setAdding(!adding)} aria-expanded={adding}><Plus className="icon" /> Add a channel</button>
        <button className="btn" onClick={onMatch}><RefreshCw className="icon" /> Match YouTube</button>
      </div>
      {adding && <div className="addchan"><AddChannel toast={toast} onAdded={() => { setAdding(false); onAdded(); }} /></div>}
      <div className="chans">
        {shown.map((c) => (
          <button key={c.id} className="chan" onClick={() => onOpen(c.id)}>
            <Photo channel={c} />
            <span className="who"><b>{c.title}</b><span className="muted">{c.latest ? `Posted ${ago(c.latest)}` : 'No videos yet'}</span></span>
          </button>
        ))}
      </div>
      {shown.length === 0 && <div className="muted">No channel by that name.</div>}
    </>
  );
}

/** One channel: its newest videos, and a way to take it off the list. */
function Channel({ id, actions, onBack }: { id: string; actions: PickActions; onBack: () => void }) {
  const [page, setPage] = useState<SubChannelPage | null>(null);
  const [error, setError] = useState('');
  const { picks, setPicks, cards } = useCards(actions);
  useEffect(() => {
    let left = false;
    get<SubChannelPage>(`/api/subs/channel?id=${encodeURIComponent(id)}`)
      .then((p) => { if (!left) { setPage(p); setPicks(p.picks); } }).catch((e) => { if (!left) setError((e as Error).message); });
    return () => { left = true; };
  }, [id, setPicks]);
  const back: ReactNode = <button className="iconbtn" onClick={onBack} aria-label="Back to Subscriptions" data-tip="Subscriptions"><ArrowLeft className="icon" /></button>;
  if (!page) return <div className="page subs"><div className="pagehead">{back}</div>{error ? <div className="notice err">{error}</div> : <CardSkeletons />}</div>;

  async function toggle() {
    const on = !page!.subscribed;
    try {
      await api('PUT', '/api/subs', { id, on });
      setPage({ ...page!, subscribed: on });
      actions.toast(on ? `${page!.title} is back on your list` : `Took ${page!.title} off your list here. YouTube isn't changed.`);
    } catch (e) { actions.toast((e as Error).message); }
  }
  return (
    <div className="page subs">
      <div className="pagehead">
        {back}
        <Photo channel={page} />
        <h1>{page.title}</h1>
        <span className="grow" />
        <div className="cluster">
          <CardSize />
          <a className="btn" href={channelUrl(id)} target="_blank" rel="noopener noreferrer"><ExternalLink className="icon" /> Open on YouTube</a>
          <button className={`btn${page.subscribed ? '' : ' primary'}`} onClick={toggle}>{page.subscribed ? 'Unsubscribe' : 'Subscribe'}</button>
        </div>
      </div>
      {page.note && <div className="notice warn">{page.note}</div>}
      {picks.length ? <div className="grid wall">{picks.map((p) => <PickCard key={p.id} pick={p} queue={picks} actions={cards} />)}</div>
        : <div className="muted">Nothing over 3 minutes from this channel.</div>}
    </div>
  );
}

/** Brings in the list from YouTube: by account (kept matched daily), or once from a Google Takeout file. */
function Match({ hasKey, account, busy, onChanged, toast, openSettings }: {
  hasKey: boolean; account: SubAccount | null; busy: boolean; onChanged: () => Promise<void>; toast: (m: string) => void; openSettings: (section: string) => void;
}) {
  const [handle, setHandle] = useState(account?.id || '');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  if (!hasKey) return <div className="notice">This needs the free YouTube key first. <button className="btn small" onClick={() => openSettings('sources')}>Open Sources</button></div>;
  return (
    <div className="stack">
      {account && <p className="muted">Matching <b>{account.title}</b> every day.</p>}
      <ol className="steps">
        <li>On a computer, open <a href="https://www.youtube.com/account_privacy" target="_blank" rel="noopener noreferrer">YouTube&apos;s Privacy settings</a> (your picture, then <b>Settings</b>, then <b>Privacy</b>).</li>
        <li>Turn off <b>Keep all my subscriptions private</b>. Anyone who finds your YouTube channel can then see who you subscribe to.</li>
        <li>Click your picture at the top right of YouTube. Your handle is under your name and starts with @.</li>
        <li>Type it here. Static matches your list now and once a day.</li>
      </ol>
      <form className="inline" onSubmit={async (e) => {
        e.preventDefault();
        setWorking(true);
        setError('');
        try {
          const r = await post<{ count: number }>('/api/subs/account', { input: handle });
          toast(`Brought in ${r.count.toLocaleString()} subscriptions. Getting their videos…`);
          await onChanged();
        } catch (err) { setError((err as Error).message); }
        setWorking(false);
      }}>
        <input type="text" placeholder="@yourhandle" aria-label="Your YouTube handle" autoComplete="off" autoCapitalize="none" value={handle} onChange={(e) => setHandle(e.target.value)} />
        <button className="btn primary" disabled={!handle.trim() || working || busy}>{working || busy ? <span className="spinner" /> : null} Match</button>
      </form>
      {error && <div className="notice err">{error}</div>}
      <p className="muted">Want to keep them private? Import your Google Takeout file instead. It&apos;s a one-time copy. <button className="btn small" onClick={() => openSettings('sources')}>Import a file</button></p>
      {account && <div><button className="btn small" onClick={async () => { try { await api('DELETE', '/api/subs/account'); toast('Stopped matching. Your channels stay.'); await onChanged(); } catch (e) { setError((e as Error).message); } }}>Stop matching</button></div>}
    </div>
  );
}
