'use client';
import { useEffect, useState } from 'react';
import { Clock, ExternalLink, Play } from 'lucide-react';
import { formatDuration } from '@/lib/duration';
import { ago, compact, type Pick } from './api';
import type { PickActions } from './PickCard';
import { SaveButton } from './SaveButton';
import { setLater, isLater, useSaved } from './saved';
import { biggest, isMissing, sharp } from './thumbs';

const RUNNERS_UP = 3;
export const FEATURED = 1 + RUNNERS_UP;

/** The first of tonight's picks, big, lighting up the page behind it like a set in a dark room, with three more beside it. */
export default function Feature({ picks, actions }: { picks: Pick[]; actions: PickActions }) {
  const [pick, ...rest] = picks;
  const [src, setSrc] = useState(biggest(pick.thumb));
  useEffect(() => { setSrc(biggest(pick.thumb)); }, [pick.thumb]);
  const later = isLater(useSaved(), pick);
  const settle = () => setSrc(sharp(pick.thumb));
  const play = () => actions.play(pick, picks);

  return (
    <section className="feature" aria-label="Top pick">
      <div className="glow" aria-hidden="true">{pick.thumb && <img key={pick.id} src={pick.thumb} alt="" />}</div>
      <button className="thumb" onClick={play} aria-label={`Play ${pick.title}`} style={pick.thumb ? { backgroundImage: `url("${pick.thumb}")` } : undefined}>
        {pick.thumb && <img key={pick.id} src={src} alt="" onError={() => { if (src !== sharp(pick.thumb)) settle(); }} onLoad={(e) => { if (isMissing(e.currentTarget)) settle(); }} />}
        <span className="dur frost">{formatDuration(pick.durationS)}</span>
      </button>
      <div className="about">
        <h2 onClick={play}>{pick.title}</h2>
        <div className="meta"><b>{pick.channelTitle}</b><span>{compact(pick.views)} views</span><span>{ago(pick.publishedAt)}</span></div>
        {pick.reason && <div className="reason">{pick.reason.replace(' · ', ', ')}</div>}
        <div className="cluster">
          <button className="btn primary large" onClick={play}>{pick.embeddable ? <Play className="icon" /> : <ExternalLink className="icon" />} Play</button>
          <button className={`btn large${later ? ' soft' : ''}`} aria-pressed={later} onClick={() => { setLater(pick, !later); actions.toast(later ? 'Taken off Watch Later' : 'Saved to Watch Later'); }}>
            <Clock className="icon" /> Watch later
          </button>
          <SaveButton key={pick.id} pick={pick} toast={actions.toast} />
        </div>
        {rest.length > 0 && (
          <div className="runners">
            {rest.slice(0, RUNNERS_UP).map((p) => (
              <button key={p.id} className="runner" onClick={() => actions.play(p, picks)} aria-label={`Play ${p.title}`}>
                <span className="pic">{p.thumb && <img src={p.thumb} alt="" />}<span className="dur frost">{formatDuration(p.durationS)}</span></span>
                <span className="words"><b>{p.title}</b><span>{p.channelTitle}</span></span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
