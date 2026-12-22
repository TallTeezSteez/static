'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, Check, Clock, Heart, ListVideo, Plus } from 'lucide-react';
import type { Pick } from './api';
import { isLater, newList, setLater, setOnList, useSaved } from './saved';

const FAVORITES = 'favorites';
const EDGE = 8; // the dropdown stays this far from the window's edges

/** Save: a dropdown with Watch Later, Favorites, every playlist, and New playlist. `text` shows the word next to the icon. */
export function SaveButton({ pick, toast, text }: { pick: Pick; toast: (msg: string) => void; text?: boolean }) {
  const saved = useSaved();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const kept = !!saved.lists?.some((l) => l.ids.includes(pick.id));
  return (
    <>
      <button ref={button} type="button" className={text ? `btn small${kept ? ' soft' : ''}` : `iconbtn small${kept ? ' on' : ''}`}
        data-tip={text || open ? undefined : 'Save to a list'} aria-label={text ? undefined : 'Save to a list'} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bookmark className="icon" /> {text && (kept ? 'Saved' : 'Save')}
      </button>
      {open && <SaveMenu pick={pick} toast={toast} anchor={button} onClose={() => setOpen(false)} />}
    </>
  );
}

function SaveMenu({ pick, toast, anchor, onClose }: { pick: Pick; toast: (msg: string) => void; anchor: React.RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const saved = useSaved();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const lists = saved.lists || [];

  // Sits under the button, or above it when there's no room below.
  const place = useCallback(() => {
    const el = box.current;
    const a = anchor.current?.getBoundingClientRect();
    if (!el || !a) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    const below = a.bottom + 4;
    el.style.left = `${Math.max(EDGE, Math.min(a.left, window.innerWidth - w - EDGE))}px`;
    el.style.top = `${below + h + EDGE <= window.innerHeight ? below : Math.max(EDGE, a.top - h - 4)}px`;
  }, [anchor]);
  useLayoutEffect(place, [place, lists.length, naming]);

  useEffect(() => {
    const away = (e: Event) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !anchor.current?.contains(t)) close.current();
    };
    // Scrolling moves it along with the button, and closes it once the button is out of sight. Not while he's typing
    // a name: a phone's keyboard scrolls the page by itself.
    const scrolled = () => {
      const a = anchor.current?.getBoundingClientRect();
      const hidden = !a || a.bottom < 0 || a.top > window.innerHeight;
      if (hidden && !box.current?.contains(document.activeElement)) close.current();
      else place();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { close.current(); anchor.current?.focus(); } };
    document.addEventListener('mousedown', away);
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', scrolled);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', scrolled);
      window.removeEventListener('keydown', key);
    };
  }, [anchor, place]);

  async function toggle(id: string, listName: string, on: boolean) {
    toast(on ? `Saved to ${listName}` : `Taken off ${listName}`);
    try { await setOnList(id, pick.id, on); } catch (e) { toast((e as Error).message); }
  }

  async function create() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const list = await newList(name);
      onClose();
      await toggle(list.id, list.name, true);
    } catch (e) { toast((e as Error).message); setBusy(false); }
  }

  const later = isLater(saved, pick);
  const row = (key: string, label: string, Icon: typeof Clock, on: boolean, run: () => void) => (
    <button key={key} type="button" role="menuitemcheckbox" aria-checked={on} onClick={run}>
      <Icon className="icon" /> <span className="t">{label}</span> {on && <Check className="icon tick" />}
    </button>
  );
  return createPortal(
    <div ref={box} className="menu savemenu" role="menu" aria-label={`Save ${pick.title}`}>
      {row('later', 'Watch Later', Clock, later, () => { setLater(pick, !later); toast(later ? 'Taken off Watch Later' : 'Saved to Watch Later'); })}
      {lists.map((l) => { const on = l.ids.includes(pick.id); return row(l.id, l.name, l.id === FAVORITES ? Heart : ListVideo, on, () => toggle(l.id, l.name, !on)); })}
      <hr />
      {naming ? (
        <form className="newlist" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <input autoFocus type="text" aria-label="Playlist name" placeholder="Playlist name" maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn small primary" disabled={busy || !name.trim()}>Add</button>
        </form>
      ) : <button type="button" role="menuitem" onClick={() => setNaming(true)}><Plus className="icon" /> New playlist</button>}
    </div>, document.body);
}
