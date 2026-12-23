'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ExternalLink, ListVideo, Maximize2, MessageSquare, Minimize2, SkipForward, ThumbsUp, X } from 'lucide-react';
import { formatDuration } from '@/lib/duration';
import { sendEvent, watchUrl, type Pick } from './api';
import Below from './Below';
import Chat from './Chat';
import { useQuiet } from './useQuiet';
import { PlatformBadge } from './Platform';
import { SaveButton } from './SaveButton';

export type NowPlaying =
  | { kind: 'video'; pick: Pick; queue: Pick[] }
  | { kind: 'ytlive'; id: string; title: string; channel: string }
  | { kind: 'twitch'; login: string; title: string; channel: string };

type Props = {
  now: NowPlaying;
  autoplay: boolean;
  onPlay: (pick: Pick, queue: Pick[]) => void;
  onClose: () => void;
  onWatched: (id: string) => void;
  toast: (msg: string) => void;
};

declare global {
  interface Window { YT?: any; onYouTubeIframeAPIReady?: () => void }
}

let apiReady: Promise<void> | null = null;
/** Loads YouTube's player script once. */
function loadYouTubeApi(): Promise<void> {
  if (apiReady) return apiReady;
  apiReady = new Promise((resolve) => {
    if (window.YT?.Player) return resolve();
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  });
  return apiReady;
}

const CHAT_KEY = 'static-chat'; // remembered per device: 'open' or 'closed'
const ROOMY = '(min-width: 1001px)'; // wide enough for chat to sit beside the video
/** On a phone chat takes the rest of the screen, so there it only opens when he asks for it. */
function chatAtStart(): boolean {
  try { return localStorage.getItem(CHAT_KEY) === 'open' && window.matchMedia(ROOMY).matches; } catch { return false; }
}

/** Where the page itself can go full screen, the players' own full screen buttons come off: theirs can't bring chat along.
 *  Phones and tablets keep them, since theirs also turn the picture sideways. */
const ourFullScreen = () => document.fullscreenEnabled && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

const CANT_EMBED = [100, 101, 150]; // removed, or the owner doesn't allow playing outside YouTube

export default function Player({ now, autoplay, onPlay, onClose, onWatched, toast }: Props) {
  const [fill, setFill] = useState(false); // full screen: just the video, with chat see-through on top
  const [queueOpen, setQueueOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(chatAtStart);
  const [chatLoaded, setChatLoaded] = useState(chatOpen); // stays loaded once opened, so closing it doesn't lose the conversation
  const [belowOpen, setBelowOpen] = useState(false); // the description and comments; the video gives up some height for them
  const [docked, setDocked] = useState(false); // scrolled past: the video keeps playing small in the corner
  const [held, setHeld] = useState(0); // the space the big player took, kept while docked so the page doesn't jump
  const wrap = useRef<HTMLDivElement>(null);
  const quiet = useQuiet(fill, wrap);
  const [ours] = useState(ourFullScreen);
  const [blocked, setBlocked] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const player = useRef<any>(null);
  const latest = useRef({ now, autoplay, onPlay, onWatched });
  latest.current = { now, autoplay, onPlay, onWatched };

  const videoId = now.kind === 'video' ? now.pick.id : now.kind === 'ytlive' ? now.id : null;
  const pick = now.kind === 'video' ? now.pick : null;
  const upNext = now.kind === 'video' ? now.queue.slice(now.queue.findIndex((p) => p.id === now.pick.id) + 1) : [];
  const showQueue = queueOpen && upNext.length > 0;
  const stream = now.kind === 'twitch' ? { platform: 'twitch' as const, id: now.login } : now.kind === 'ytlive' ? { platform: 'youtube' as const, id: now.id } : null;
  const showChat = chatOpen && !!stream;
  const showBelow = belowOpen && !!pick;
  const cantEmbed = blocked || (pick ? !pick.embeddable : false);

  function showChatPanel(open: boolean) {
    setChatOpen(open);
    if (open) {
      setChatLoaded(true);
      wrap.current?.closest('.main')?.scrollTo({ top: 0 });
    }
    try { localStorage.setItem(CHAT_KEY, open ? 'open' : 'closed'); } catch { /* fine */ }
  }
  function showBelowPanel(open: boolean) {
    setBelowOpen(open);
    if (!open) return;
    if (wrap.current?.classList.contains('fill')) toggleFill(); // they're on the page, which the filled screen covers
    wrap.current?.closest('.main')?.scrollTo({ top: 0 });
  }
  /** C is for what people are saying: chat on a live stream, comments on a video. */
  const talkKey = useRef(() => {});
  talkKey.current = () => { if (stream) showChatPanel(!chatOpen); else showBelowPanel(!belowOpen); };

  function jumpTo(seconds: number) {
    player.current?.seekTo?.(seconds, true);
    player.current?.playVideo?.();
  }

  function next() {
    const cur = latest.current.now;
    if (cur.kind !== 'video') return;
    const i = cur.queue.findIndex((p) => p.id === cur.pick.id);
    const following = cur.queue[i + 1];
    if (following) latest.current.onPlay(following, cur.queue);
  }

  /** Saves how far into a video he is. The id is passed in, so a report made while switching videos can't land on the next one. */
  function reportProgress(id: string | null) {
    const p = player.current;
    if (!id || !p?.getCurrentTime) return;
    const seconds = Math.floor(p.getCurrentTime() || 0);
    if (seconds > 5) sendEvent({ type: 'progress', videoId: id, seconds });
  }

  // (Re)build the YouTube player whenever the video changes.
  useEffect(() => {
    setBlocked(false);
    if (!videoId || (pick && !pick.embeddable)) return;
    let dead = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const trackedId = pick ? pick.id : null; // live streams aren't tracked
    loadYouTubeApi().then(() => {
      if (dead || !holder.current) return;
      const mount = document.createElement('div');
      mount.className = 'yt';
      holder.current.replaceChildren(mount);
      player.current = new window.YT.Player(mount, {
        videoId,
        playerVars: { autoplay: 1, rel: 0, playsinline: 1, fs: ours ? 0 : 1, start: pick && pick.progressS > 30 ? Math.max(0, pick.progressS - 5) : 0, origin: window.location.origin },
        events: {
          onStateChange: (e: any) => {
            if (e.data !== 0) return; // 0 = ended
            const cur = latest.current.now;
            if (cur.kind !== 'video') return;
            sendEvent({ type: 'seen', videoId: cur.pick.id });
            latest.current.onWatched(cur.pick.id);
            if (latest.current.autoplay) next();
          },
          onError: (e: any) => { if (CANT_EMBED.includes(e.data) || e.data === 2 || e.data === 5) setBlocked(true); },
        },
      });
      timer = setInterval(() => reportProgress(trackedId), 15_000);
    });
    return () => {
      dead = true;
      if (timer) clearInterval(timer);
      reportProgress(trackedId);
      try { player.current?.destroy?.(); } catch { /* already gone */ }
      player.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  /** Puts the page itself in full screen, not just the video, so chat, the queue and the buttons still work there. */
  function toggleFill() {
    const root = document.documentElement;
    if (wrap.current?.classList.contains('fill')) {
      setFill(false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    } else {
      setFill(true);
      root.requestFullscreen?.().catch(() => undefined); // iPhone has no full screen for pages: it fills the browser window instead
    }
  }
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setFill(false); }; // Escape
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) setHeld(el.offsetHeight);
      setDocked(!e.isIntersecting);
    }, { root: el.closest('.main'), rootMargin: '-8px 0px 0px 0px' });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  // Keys: space play/pause, N next, Q queue, C chat or comments, F or T full screen. Ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || document.querySelector('.scrim')) return;
      const p = player.current;
      if (e.key === ' ' && p?.getPlayerState) { e.preventDefault(); if (p.getPlayerState() === 1) p.pauseVideo(); else p.playVideo(); }
      else if (e.key === 'n' || e.key === 'N') next();
      else if (/^[ft]$/i.test(e.key)) toggleFill();
      else if (e.key === 'q' || e.key === 'Q') setQueueOpen((v) => !v);
      else if (e.key === 'c' || e.key === 'C') talkKey.current();
      else if (e.key === 'Escape' && !document.querySelector('.menu')) { if (wrap.current?.classList.contains('fill')) toggleFill(); else { setQueueOpen(false); setChatOpen(false); setBelowOpen(false); } }
      else if (e.key === 'ArrowRight' && p?.seekTo) p.seekTo((p.getCurrentTime() || 0) + 10, true);
      else if (e.key === 'ArrowLeft' && p?.seekTo) p.seekTo(Math.max(0, (p.getCurrentTime() || 0) - 10), true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const title = now.kind === 'video' ? now.pick.title : now.title;
  const channel = now.kind === 'video' ? now.pick.channelTitle : now.channel;
  const outside = now.kind === 'twitch' ? `https://www.twitch.tv/${now.login}` : watchUrl({ id: videoId! });

  const queue = now.kind === 'video' ? now.queue : [];
  return (
    <>
    <div ref={wrap} className={`playerwrap${showBelow && !fill ? ' roomy' : ''}${fill ? ` fill${quiet.asleep ? ' asleep' : ''}` : docked ? ' docked' : ''}${showQueue ? ' queued' : ''}${showChat ? ' chatting' : ''}`} style={docked && !fill ? { minHeight: held } : undefined}>
      <div className="stage">
        <div className="dockbar">
          <span className="t">{title}</span>
          <button className="iconbtn small" onClick={() => wrap.current?.closest('.main')?.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Back to the big video" title="Back to the big video"><Maximize2 className="icon" /></button>
          <button className="iconbtn small" onClick={onClose} aria-label="Close player" title="Close player"><X className="icon" /></button>
        </div>
        <div className="screen">
          {now.kind === 'twitch' ? (
            <iframe title={title} allowFullScreen={!ours} allow={ours ? 'autoplay' : 'autoplay; fullscreen'}
              src={`https://player.twitch.tv/?channel=${encodeURIComponent(now.login)}&parent=${window.location.hostname}&autoplay=true`} />
          ) : cantEmbed ? (
            <div className="cover" style={pick?.thumb ? { backgroundImage: `url(${pick.thumb})` } : undefined}>
              <div>
                <b>This one only plays on YouTube.</b>
                <span>Its owner doesn&apos;t allow it to play inside other sites.</span>
                <div className="cluster">
                  <a className="btn primary" href={outside} target="_blank" rel="noopener noreferrer"
                    onClick={() => { if (pick) { sendEvent({ type: 'seen', videoId: pick.id }); onWatched(pick.id); } }}>
                    <ExternalLink className="icon" /> Open on YouTube
                  </a>
                  {upNext.length > 0 && <button className="btn" onClick={next}><SkipForward className="icon" /> Next pick</button>}
                </div>
              </div>
            </div>
          ) : (
            <div ref={holder} className="holder" />
          )}
        </div>
        {fill && quiet.listening && <div className="hush" {...quiet.listen} />}
        {stream && chatLoaded && <Chat over={fill} platform={stream.platform} id={stream.id} channel={channel} open={showChat} onClose={() => showChatPanel(false)} />}
        {upNext.length > 0 && (
          <>
            <div className="queueveil" onClick={() => setQueueOpen(false)} />
            <aside className="queue" aria-label="Up next" inert={!showQueue}>
              <header>
                <b>Up next</b> <span className="muted">{upNext.length}</span>
                <span className="grow" />
                <button className="iconbtn" onClick={() => setQueueOpen(false)} aria-label="Close the queue"><X className="icon" /></button>
              </header>
              <div className="list">
                {upNext.map((p) => (
                  <button key={p.id} className="item" onClick={() => onPlay(p, queue)}>
                    <span className="pic">
                      {p.thumb && <img src={p.thumb} alt="" loading="lazy" />}
                      <span className="dur frost">{formatDuration(p.durationS)}</span>
                    </span>
                    <span className="words"><b>{p.title}</b><span className="muted">{p.channelTitle}</span></span>
                  </button>
                ))}
              </div>
            </aside>
          </>
        )}
      </div>
      <div className="nowbar" onFocus={quiet.wake}>
        <div className="what">
          <h2 title={title}>{title}</h2>
          <div className="sub">{stream && <PlatformBadge platform={stream.platform} />}{channel}{pick?.reason ? ` · ${pick.reason}` : ''}</div>
        </div>
        <div className="cluster">
          {pick && (
            <button className="btn small" aria-label="More like this" onClick={() => { sendEvent({ type: 'up', videoId: pick.id }); toast(`More from ${pick.channelTitle}`); }}>
              <ThumbsUp className="icon" /> <span className="desk">More like this</span>
            </button>
          )}
          {pick && <SaveButton key={pick.id} pick={pick} toast={toast} text />}
          {upNext.length > 0 && <button className="btn small" onClick={next} title="Next (N)"><SkipForward className="icon" /> Next</button>}
          {upNext.length > 0 && (
            <button className={`btn small${showQueue ? ' soft' : ''}`} onClick={() => setQueueOpen(!queueOpen)} aria-expanded={showQueue} title="Queue (Q)">
              <ListVideo className="icon" /> Queue
            </button>
          )}
          {stream && (
            <button className={`btn small${showChat ? ' soft' : ''}`} onClick={() => showChatPanel(!chatOpen)} aria-expanded={showChat} title="Chat (C)">
              <MessageSquare className="icon" /> Chat
            </button>
          )}
          {pick && (
            <button className={`btn small more${showBelow ? ' soft' : ''}`} onClick={() => showBelowPanel(!belowOpen)} aria-expanded={showBelow} title="Comments and description (C)">
              <span>Comments<span className="desk"> &amp; description</span></span> <ChevronDown className="icon" />
            </button>
          )}
          <button className="btn small" onClick={toggleFill} title={fill ? 'Exit full screen (F)' : 'Full screen (F)'} aria-label={fill ? 'Exit full screen' : 'Full screen'}>
            {fill ? <Minimize2 className="icon" /> : <Maximize2 className="icon" />} <span className="desk">{fill ? 'Exit full screen' : 'Full screen'}</span>
          </button>
          <a className="iconbtn" href={outside} target="_blank" rel="noopener noreferrer" title="Open outside" aria-label="Open outside"><ExternalLink className="icon" /></a>
          <button className="iconbtn close" onClick={onClose} title="Close player" aria-label="Close player"><X className="icon" /></button>
        </div>
      </div>
    </div>
    {showBelow && <Below key={pick.id} pick={pick} onTime={cantEmbed ? undefined : jumpTo} />}
    </>
  );
}
