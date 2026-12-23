'use client';
import { ExternalLink, PictureInPicture2, X } from 'lucide-react';
import { PLATFORM, type PlatformName } from './Platform';

type Props = { platform: PlatformName; id: string; channel: string; open: boolean; over: boolean; onClose: () => void };

/** YouTube doesn't let its chat show inside other sites on phones and tablets. iPads call themselves Macs, but have a touch screen. */
const onPhone = () => /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** A live stream's own chat, in a panel beside the video, or see-through on top of it (`over`) in full screen.
 *  `id` is the YouTube video or the Twitch login. */
export default function Chat({ platform, id, channel, open, over, onClose }: Props) {
  const key = encodeURIComponent(id);
  const host = encodeURIComponent(window.location.hostname);
  const dark = over || document.documentElement.dataset.mode !== 'light'; // only a dark chat can be made see-through
  const inside = platform === 'twitch'
    ? `https://www.twitch.tv/embed/${key}/chat?parent=${host}${dark ? '&darkpopout' : ''}`
    : `https://www.youtube.com/live_chat?v=${key}&embed_domain=${host}${dark ? '&dark_theme=1' : ''}`;
  const ownWindow = platform === 'twitch' ? `https://www.twitch.tv/popout/${key}/chat?popout=` : `https://www.youtube.com/live_chat?is_popout=1&v=${key}`;
  const refused = platform === 'youtube' && onPhone();

  function popOut() {
    window.open(ownWindow, '_blank', 'popup,noopener,width=400,height=720');
    onClose();
  }

  return (
    <aside className="chat" aria-label={`${channel} chat`} inert={!open}>
      <header>
        <b>Chat</b> <span className="muted">{PLATFORM[platform]}</span>
        <span className="grow" />
        {!refused && <button className="iconbtn" onClick={popOut} aria-label="Open chat in its own window" title="Open chat in its own window"><PictureInPicture2 className="icon" /></button>}
        <button className="iconbtn" onClick={onClose} aria-label="Close chat" title="Close chat (C)"><X className="icon" /></button>
      </header>
      {refused ? (
        <div className="nochat">
          <span>YouTube doesn&apos;t allow its chat inside other sites on phones and tablets.</span>
          <a className="btn" href={`https://www.youtube.com/watch?v=${key}`} target="_blank" rel="noopener noreferrer"><ExternalLink className="icon" /> Open on YouTube</a>
        </div>
      ) : <iframe key={inside} title={`${channel} chat`} src={inside} />}
    </aside>
  );
}
