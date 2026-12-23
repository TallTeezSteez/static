'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Clock, EyeOff, ExternalLink, Check, MoreVertical, ThumbsDown, ThumbsUp } from 'lucide-react';
import { formatDuration } from '@/lib/duration';
import { ago, compact, sendEvent, watchUrl, type Pick } from './api';
import { SaveButton } from './SaveButton';
import { isLater, setLater, useSaved } from './saved';
import { sharp } from './thumbs';

const MENU_W = 230;
const MENU_H = 290; // about how tall the menu is, to open it upward near the bottom

export type PickActions = {
  play: (pick: Pick, queue: Pick[]) => void;
  gone: (id: string, channelId?: string) => void; // remove a video (or a whole channel) from every list on screen
  toast: (msg: string) => void;
};

/** One video: picture, title, who made it and when. Pointing at it brings up the buttons on the picture; "More" has all of them for a finger. On a saved list, `extra` buttons for the list take the thumbs' place. */
export function PickCard({ pick, queue, actions, small, extra }: { pick: Pick; queue: Pick[]; actions: PickActions; small?: boolean; extra?: ReactNode }) {
  const [liked, setLiked] = useState(false);
  const later = isLater(useSaved(), pick);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); moreRef.current?.focus(); } };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true); window.removeEventListener('keydown', key); };
  }, [menu]);

  const play = () => actions.play(pick, queue);
  const like = () => { sendEvent({ type: liked ? 'unvote' : 'up', videoId: pick.id }); setLiked(!liked); if (!liked) actions.toast(`More from ${pick.channelTitle}`); };
  const pass = () => { sendEvent({ type: 'down', videoId: pick.id }); actions.gone(pick.id); };
  const toggleLater = () => { setLater(pick, !later); actions.toast(later ? 'Taken off Watch Later' : 'Saved to Watch Later'); };
  const pct = pick.progressS > 0 && pick.durationS > 0 ? Math.min(100, (pick.progressS / pick.durationS) * 100) : 0;

  return (
    <div className={`pick${small ? ' small' : ''}${extra ? ' managed' : ''}${menu ? ' open' : ''}`}>
      <div className="thumbbox">
        <button className="thumb" onClick={play} aria-label={`Play ${pick.title}`}>
          {pick.thumb && <img src={sharp(pick.thumb)} alt="" loading="lazy" />}
          <span className="dur frost">{pick.live ? (pick.live === 'live' ? 'Live' : 'Upcoming') : formatDuration(pick.durationS)}</span>
          {pct > 0 && <span className="bar"><i style={{ width: `${pct}%` }} /></span>}
        </button>
        <div className="acts">
          {extra || <>
          <button className={`iconbtn small${liked ? ' on' : ''}`} data-tip="More like this" aria-label="More like this" aria-pressed={liked} onClick={like}><ThumbsUp className="icon" /></button>
          <button className="iconbtn small" data-tip="Not for me" aria-label="Not for me" onClick={pass}><ThumbsDown className="icon" /></button>
          </>}
          <button className={`iconbtn small${later ? ' on' : ''}`} data-tip="Watch later" aria-label="Watch later" aria-pressed={later} onClick={toggleLater}><Clock className="icon" /></button>
          <SaveButton pick={pick} toast={actions.toast} />
        </div>
      </div>
      <div className="words">
        <div className="txt">
          <h3 className="title" onClick={play} title={pick.title}>{pick.title}</h3>
          <div className="meta">{pick.channelTitle}</div>
          <div className="meta">{compact(pick.views)} views, {ago(pick.publishedAt)}{pick.isNew && <span className="fresh">New to you</span>}{pick.seen && ', watched'}</div>
          {!pick.embeddable && <div className="meta">Opens on YouTube</div>}
        </div>
        <span className="touchsave"><SaveButton pick={pick} toast={actions.toast} /></span>
        <button ref={moreRef} className="iconbtn small more" aria-label={`More for ${pick.title}`} aria-haspopup="menu" aria-expanded={!!menu} onClick={(e) => {
          e.stopPropagation();
          const r = moreRef.current!.getBoundingClientRect();
          setMenu(menu ? null : { x: Math.max(8, Math.min(r.right - MENU_W, window.innerWidth - MENU_W - 8)), y: r.bottom + MENU_H < window.innerHeight ? r.bottom + 4 : Math.max(8, r.top - MENU_H) });
        }}>
          <MoreVertical className="icon" />
        </button>
      </div>
      {menu && createPortal(
        <div className="menu" role="menu" style={{ left: menu.x, top: menu.y, width: MENU_W }}>
          {pick.reason && <div className="whyhere">{pick.reason.replace(' · ', ', ')}</div>}
          <button role="menuitem" onClick={like}><ThumbsUp className="icon" /> {liked ? 'Undo "More like this"' : 'More like this'}</button>
          <button role="menuitem" onClick={pass}><ThumbsDown className="icon" /> Not for me</button>
          <button role="menuitem" onClick={toggleLater}><Clock className="icon" /> {later ? 'Take off Watch Later' : 'Watch later'}</button>
          <hr />
          <button role="menuitem" onClick={() => { sendEvent({ type: 'seen', videoId: pick.id }); actions.gone(pick.id); actions.toast('Marked as watched'); }}>
            <Check className="icon" /> Already watched
          </button>
          <button role="menuitem" onClick={() => window.open(watchUrl(pick), '_blank', 'noopener')}>
            <ExternalLink className="icon" /> Open on YouTube
          </button>
          <button role="menuitem" className="danger" onClick={() => { sendEvent({ type: 'hide_channel', channelId: pick.channelId }); actions.gone(pick.id, pick.channelId); actions.toast(`Hid ${pick.channelTitle}. Undo in Library.`); }}>
            <EyeOff className="icon" /> Hide this channel
          </button>
        </div>, document.body)}
    </div>
  );
}
