'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Clock, EyeOff, ExternalLink, Check, MoreHorizontal, ThumbsDown, ThumbsUp } from 'lucide-react';
import { formatDuration } from '@/lib/duration';
import { ago, compact, sendEvent, watchUrl, type Pick } from './api';
import { SaveButton } from './SaveButton';
import { isLater, setLater, useSaved } from './saved';

export type PickActions = {
  play: (pick: Pick, queue: Pick[]) => void;
  gone: (id: string, channelId?: string) => void; // remove a video (or a whole channel) from every list on screen
  toast: (msg: string) => void;
};

/** One video: thumbnail, title, why it's here, and the thumbs. On a saved list, `extra` buttons for the list take the thumbs' place. */
export function PickCard({ pick, queue, actions, small, extra }: { pick: Pick; queue: Pick[]; actions: PickActions; small?: boolean; extra?: ReactNode }) {
  const [liked, setLiked] = useState(false);
  const later = isLater(useSaved(), pick);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    return () => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true); };
  }, [menu]);

  const play = () => actions.play(pick, queue);
  // The tag on the picture already says "New to you", so the line under it only adds what the tag doesn't.
  const why = pick.isNew ? pick.reason.replace(/^New to you( · )?/, '').replace(/^p/, 'P') : pick.reason;
  const pct = pick.progressS > 0 && pick.durationS > 0 ? Math.min(100, (pick.progressS / pick.durationS) * 100) : 0;

  return (
    <div className={`pick${small ? ' small' : ''}`}>
      <button className="thumb" onClick={play} aria-label={`Play ${pick.title}`}>
        {pick.thumb && <img src={pick.thumb} alt="" loading="lazy" />}
        {pick.isNew && <span className="flag frost">New to you</span>}
        <span className="dur frost">{pick.live ? (pick.live === 'live' ? 'LIVE' : 'Upcoming') : formatDuration(pick.durationS)}</span>
        {pct > 0 && <span className="bar" style={{ width: `${pct}%` }} />}
      </button>
      <h3 className="title" onClick={play} title={pick.title}>{pick.title}</h3>
      <div className="meta">{pick.channelTitle} · {compact(pick.views)} views · {ago(pick.publishedAt)}</div>
      {(why || !pick.embeddable) && <div className={`why${pick.isNew ? ' new' : ''}`}>{pick.embeddable ? why : why ? `${why} · opens on YouTube` : 'Opens on YouTube'}</div>}
      {!small && (
        <div className="acts">
          {extra || <>
          <button className={`iconbtn small${liked ? ' on' : ''}`} data-tip="More like this" aria-label="More like this"
            onClick={() => { sendEvent({ type: liked ? 'unvote' : 'up', videoId: pick.id }); setLiked(!liked); if (!liked) actions.toast(`More from ${pick.channelTitle}`); }}>
            <ThumbsUp className="icon" />
          </button>
          <button className="iconbtn small" data-tip="Not for me" aria-label="Not for me"
            onClick={() => { sendEvent({ type: 'down', videoId: pick.id }); actions.gone(pick.id); }}>
            <ThumbsDown className="icon" />
          </button>
          </>}
          <button className={`iconbtn small${later ? ' on' : ''}`} data-tip="Watch later" aria-label="Watch later"
            onClick={() => { setLater(pick, !later); actions.toast(later ? 'Taken off Watch Later' : 'Saved to Watch Later'); }}>
            <Clock className="icon" />
          </button>
          <SaveButton pick={pick} toast={actions.toast} />
          <span className="grow" />
          <button ref={moreRef} className="iconbtn small" aria-label="More" onClick={(e) => {
            e.stopPropagation();
            const r = moreRef.current!.getBoundingClientRect();
            setMenu(menu ? null : { x: Math.max(8, Math.min(r.right - 220, window.innerWidth - 228)), y: Math.min(r.bottom + 4, window.innerHeight - 170) });
          }}>
            <MoreHorizontal className="icon" />
          </button>
        </div>
      )}
      {menu && (
        <div className="menu" style={{ left: menu.x, top: menu.y, width: 220 }}>
          <button onClick={() => { sendEvent({ type: 'seen', videoId: pick.id }); actions.gone(pick.id); actions.toast('Marked as watched'); }}>
            <Check className="icon" /> Already watched
          </button>
          <button onClick={() => window.open(watchUrl(pick), '_blank', 'noopener')}>
            <ExternalLink className="icon" /> Open on YouTube
          </button>
          <hr />
          <button className="danger" onClick={() => { sendEvent({ type: 'hide_channel', channelId: pick.channelId }); actions.gone(pick.id, pick.channelId); actions.toast(`Hid ${pick.channelTitle}. Undo in Library.`); }}>
            <EyeOff className="icon" /> Hide this channel
          </button>
        </div>
      )}
    </div>
  );
}
