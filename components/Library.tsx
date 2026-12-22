'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ListVideo, Pencil, Play, Plus, Shuffle, Trash2, X } from 'lucide-react';
import { get, eventsSent, sendEvent, type Library as LibraryData, type ListPage, type Pick } from './api';
import { PickCard, type PickActions } from './PickCard';
import { deleteList, newList, renameList, saved, setLater, setOnList, swapOnList, useSaved } from './saved';

const isPlaylist = (id: string) => id.startsWith('l_');
const videos = (n: number) => `${n} video${n === 1 ? '' : 's'}`;

/** Loads something from the Library, and again whenever a video is saved, watched or turned down. What's on screen stays until the new answer is in. */
function useFresh<T>(path: string): { data: T | null; error: string; setData: (d: T) => void } {
  const { version } = useSaved();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const asked = useRef(0);
  const load = useCallback(async () => {
    const ask = ++asked.current;
    await eventsSent();
    try {
      const d = await get<T>(path);
      if (ask === asked.current) { setData(d); setError(''); }
    } catch (e) { if (ask === asked.current) setError((e as Error).message); }
  }, [path]);
  useEffect(() => { load(); }, [load, version]);
  useEffect(() => {
    window.addEventListener('static:gone', load);
    return () => { asked.current += 1; window.removeEventListener('static:gone', load); };
  }, [load]);
  return { data, error, setData };
}

/** Everything he saved: Continue watching, Watch Later, Favorites, playlists, what he watched, and the channels he hid. */
export default function Library({ actions }: { actions: PickActions }) {
  const [open, setOpen] = useState<string | null>(null); // the list whose own page is showing
  return open ? <OpenList key={open} id={open} actions={actions} onBack={() => setOpen(null)} /> : <Overview actions={actions} onOpen={setOpen} />;
}

/** Takes a video off whichever list it's shown on. */
async function takeOff(listId: string, pick: Pick, toast: (msg: string) => void): Promise<void> {
  if (listId === 'later') setLater(pick, false);
  else if (listId === 'continue') sendEvent({ type: 'progress', videoId: pick.id, seconds: 0 }).then(saved);
  else { try { await setOnList(listId, pick.id, false); } catch (e) { toast((e as Error).message); return; } }
  toast('Taken off the list');
}

function RemoveButton({ listId, pick, actions }: { listId: string; pick: Pick; actions: PickActions }) {
  return (
    <button className="iconbtn small" data-tip="Take off this list" aria-label="Take off this list"
      onClick={() => takeOff(listId, pick, actions.toast)}><X className="icon" /></button>
  );
}

function Overview({ actions, onOpen }: { actions: PickActions; onOpen: (id: string) => void }) {
  const { data: lib, error, setData } = useFresh<LibraryData>('/api/library');
  const [naming, setNaming] = useState(false);

  if (!lib) return error ? <div className="page"><div className="notice err">{error}</div></div> : <div className="center"><span className="spinner" /></div>;

  const row = (id: 'continue' | 'later' | 'favorites' | 'recent', name: string, emptyText: string, picks: Pick[]) => (
    <section key={id}>
      <div className="rowhead">
        <h2>{name}</h2>
        {picks.length > 0 && <><span className="muted">{lib.counts[id]}</span><span className="grow" /><button className="btn link" onClick={() => onOpen(id)}>See all</button></>}
      </div>
      {picks.length === 0 ? <div className="muted">{emptyText}</div> : (
        <div className="scroller">
          {picks.map((p) => <PickCard key={p.id} pick={p} queue={picks} actions={actions} extra={id === 'recent' ? undefined : <RemoveButton listId={id} pick={p} actions={actions} />} />)}
        </div>
      )}
    </section>
  );

  return (
    <div className="page library">
      <div className="pagehead"><h1>Library</h1></div>
      {lib.continueWatching.length > 0 && row('continue', 'Continue watching', '', lib.continueWatching)}
      {row('later', 'Watch Later', 'Tap the clock on any video to save it here. It leaves by itself once you watch it.', lib.later)}
      {row('favorites', 'Favorites', 'Tap the bookmark on any video and pick Favorites. These stay until you take them off.', lib.favorites)}
      <section>
        <div className="rowhead">
          <h2>Playlists</h2>
          {lib.playlists.length > 0 && <span className="muted">{lib.playlists.length}</span>}
          <span className="grow" />
          <button className="btn small" onClick={() => setNaming(true)}><Plus className="icon" /> New playlist</button>
        </div>
        {lib.playlists.length === 0 ? <div className="muted">Make one for hunts, builds, or anything you want to play in a row.</div> : (
          <div className="grid">
            {lib.playlists.map((l) => (
              <button key={l.id} className="listtile" onClick={() => onOpen(l.id)}>
                <span className={`cover n${l.thumbs.length}`}>{l.thumbs.length ? l.thumbs.map((t, i) => <img key={i} src={t} alt="" loading="lazy" />) : <ListVideo className="icon" />}</span>
                <b>{l.name}</b>
                <span className="muted">{videos(l.count)}</span>
              </button>
            ))}
          </div>
        )}
      </section>
      {row('recent', 'Recently watched', 'What you finish in Static shows up here.', lib.recent)}
      {lib.hiddenChannels.length > 0 && (
        <section>
          <div className="rowhead"><h2>Hidden channels</h2></div>
          <div className="card hiddenlist">
            {lib.hiddenChannels.map((c) => (
              <div className="listrow" key={c.id}>
                <span className="name">{c.title}</span>
                <button className="btn small" onClick={() => { sendEvent({ type: 'unhide_channel', channelId: c.id }); setData({ ...lib, hiddenChannels: lib.hiddenChannels.filter((x) => x.id !== c.id) }); actions.toast(`${c.title} is back`); }}>
                  Bring back
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {naming && <NameDialog title="New playlist" action="Make it" onClose={() => setNaming(false)} onSave={async (name) => { onOpen((await newList(name)).id); }} />}
    </div>
  );
}

/** One list on its own page: play it through, shuffle it, and for a playlist put it in order, rename or delete it. */
function OpenList({ id, actions, onBack }: { id: string; actions: PickActions; onBack: () => void }) {
  const { data: list, error, setData } = useFresh<ListPage>(`/api/library/list?id=${id}`);
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null);
  const back = <button className="iconbtn" onClick={onBack} aria-label="Back to Library" data-tip="Library"><ArrowLeft className="icon" /></button>;

  if (!list) return error ? <div className="page library"><div className="pagehead">{back}<h1>Library</h1></div><div className="notice err">{error}</div></div> : <div className="center"><span className="spinner" /></div>;
  const { picks } = list;

  function shuffle() {
    const mixed = [...picks];
    for (let i = mixed.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [mixed[i], mixed[j]] = [mixed[j], mixed[i]]; }
    actions.play(mixed[0], mixed);
  }
  async function swap(i: number, j: number) {
    const next = [...picks];
    [next[i], next[j]] = [next[j], next[i]];
    setData({ ...list!, picks: next });
    try { await swapOnList(id, picks[i].id, picks[j].id); }
    catch (e) { setData(list!); actions.toast((e as Error).message); }
  }

  return (
    <div className="page library">
      <div className="pagehead">
        {back}
        <h1>{list.name}</h1>
        <span className="muted">{videos(picks.length)}</span>
        <span className="grow" />
        <div className="cluster">
          {picks.length > 0 && <button className="btn primary" onClick={() => actions.play(picks[0], picks)}><Play className="icon" /> Play all</button>}
          {picks.length > 1 && <button className="btn" onClick={shuffle}><Shuffle className="icon" /> Shuffle</button>}
          {isPlaylist(id) && <button className="iconbtn" onClick={() => setDialog('rename')} data-tip="Rename" aria-label="Rename playlist"><Pencil className="icon" /></button>}
          {isPlaylist(id) && <button className="iconbtn danger" onClick={() => setDialog('delete')} data-tip="Delete" aria-label="Delete playlist"><Trash2 className="icon" /></button>}
        </div>
      </div>
      {picks.length === 0 ? <div className="muted">Nothing here yet. Tap the bookmark on any video to add it.</div> : (
        <div className="grid">
          {picks.map((p, i) => (
            <PickCard key={p.id} pick={p} queue={picks} actions={actions} extra={id === 'recent' ? undefined : (
              <>
                {isPlaylist(id) && <button className="iconbtn small" disabled={i === 0} onClick={() => swap(i, i - 1)} data-tip="Move earlier" aria-label="Move earlier"><ChevronLeft className="icon" /></button>}
                {isPlaylist(id) && <button className="iconbtn small" disabled={i === picks.length - 1} onClick={() => swap(i, i + 1)} data-tip="Move later" aria-label="Move later"><ChevronRight className="icon" /></button>}
                <RemoveButton listId={id} pick={p} actions={actions} />
              </>
            )} />
          ))}
        </div>
      )}
      {dialog === 'rename' && <NameDialog title="Rename playlist" action="Save" start={list.name} onClose={() => setDialog(null)} onSave={async (name) => { await renameList(id, name); setDialog(null); }} />}
      {dialog === 'delete' && (
        <div className="scrim center" onMouseDown={(e) => { if (e.target === e.currentTarget) setDialog(null); }}>
          <div className="dialog narrow" role="dialog" aria-label="Delete playlist">
            <header>Delete &ldquo;{list.name}&rdquo;?</header>
            <div className="bodypad">The playlist goes away for good. The videos on it aren&apos;t blocked or marked, they just aren&apos;t saved here any more.</div>
            <footer><span className="grow" /><button className="btn" onClick={() => setDialog(null)}>Keep it</button>
              <button className="btn danger" onClick={async () => { try { await deleteList(id); actions.toast('Playlist deleted'); onBack(); } catch (e) { setDialog(null); actions.toast((e as Error).message); } }}>Delete</button></footer>
          </div>
        </div>
      )}
    </div>
  );
}

function NameDialog({ title, action, start = '', onSave, onClose }: { title: string; action: string; start?: string; onSave: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(start);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="scrim center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dialog narrow" role="dialog" aria-label={title} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true);
        try { await onSave(name); } catch (err) { setError((err as Error).message); setBusy(false); }
      }}>
        <header>{title}</header>
        <div className="bodypad stack">
          <input autoFocus type="text" aria-label="Playlist name" placeholder="Playlist name" maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} style={{ width: '100%' }} />
          {error && <div className="notice err">{error}</div>}
        </div>
        <footer><span className="grow" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn primary" disabled={busy || !name.trim()}>{action}</button></footer>
      </form>
    </div>
  );
}
