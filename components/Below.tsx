'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, ThumbsUp } from 'lucide-react';
import { splitText } from '@/lib/linkify';
import { ago, compact, get, watchUrl, type Comment, type CommentPage, type Pick, type VideoAbout } from './api';
import Face from './Face';

type OnTime = (seconds: number) => void;
type Reading = { durationS: number; onTime?: OnTime };

/** What drops down under a video: its description, then its comments. `onTime` jumps the player to a time someone wrote. */
export default function Below({ pick, onTime }: { pick: Pick; onTime?: OnTime }) {
  const [about, setAbout] = useState<VideoAbout | null>(null);
  const [aboutFailed, setAboutFailed] = useState('');
  useEffect(() => {
    let left = false;
    get<VideoAbout>(`/api/video/about?id=${pick.id}`).then((a) => { if (!left) setAbout(a); }, (e) => { if (!left) setAboutFailed((e as Error).message); });
    return () => { left = true; };
  }, [pick.id]);
  const list = useComments(`/api/video/comments?id=${pick.id}`);
  const reading = { durationS: pick.durationS, onTime };
  const facts = about && [
    about.views !== null && `${compact(about.views)} views`,
    about.publishedAt && new Date(about.publishedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    about.likes !== null && `${compact(about.likes)} likes`,
  ].filter(Boolean).join(' · ');

  return (
    <section className="below" aria-label="Description and comments">
      <div className="about">
        {about ? (
          <>
            <b>{facts}</b>
            {about.description.trim() ? <LongText text={about.description.trim()} {...reading} /> : <p className="muted">No description.</p>}
          </>
        ) : aboutFailed ? <p className="muted">{aboutFailed}</p> : <Lines n={3} />}
      </div>

      <div className="talk">
        <header>
          <h2>Comments</h2>
          {!!about?.comments && <span className="muted">{about.comments.toLocaleString('en-US')}</span>}
          <span className="grow" />
          <a className="btn small ghost" href={watchUrl(pick)} target="_blank" rel="noopener noreferrer"><ExternalLink className="icon" /> Write one on YouTube</a>
        </header>
        {list.off ? <p className="muted">This channel turned comments off for this video.</p>
          : list.comments.length === 0 && list.done ? <p className="muted">No comments yet.</p>
            : list.comments.map((c) => <OneComment key={c.id} comment={c} {...reading} />)}
        <More list={list} label="More comments" />
      </div>
    </section>
  );
}

function OneComment({ comment: c, ...reading }: { comment: Comment } & Reading) {
  const [open, setOpen] = useState(false);
  return (
    <article className="comment">
      <Face url={c.face} name={c.author.replace(/^@/, '')} />
      <div>
        <div className="by">
          <b>{c.author}</b>
          {c.creator && <span className="creator">Creator</span>}
          <span className="muted">{ago(c.at)}{c.edited ? ' (edited)' : ''}</span>
        </div>
        <LongText text={c.text} {...reading} />
        <div className="under">
          {c.likes > 0 && <span className="muted" aria-label={`${c.likes} likes`}><ThumbsUp className="icon" /> {compact(c.likes)}</span>}
          {c.replies > 0 && (
            <button className="textbtn" onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? 'Hide' : 'Show'} {c.replies === 1 ? '1 reply' : `${c.replies.toLocaleString('en-US')} replies`}
            </button>
          )}
        </div>
        {open && <Replies to={c.id} {...reading} />}
      </div>
    </article>
  );
}

function Replies({ to, ...reading }: { to: string } & Reading) {
  const list = useComments(`/api/video/replies?id=${encodeURIComponent(to)}`);
  return (
    <div className="replies">
      {list.comments.map((c) => <OneComment key={c.id} comment={c} {...reading} />)}
      <More list={list} label="More replies" />
    </div>
  );
}

type List = { comments: Comment[]; off: boolean; busy: boolean; failed: string; done: boolean; more: () => void };

/** Comments a page at a time. The first page loads by itself. */
function useComments(path: string): List {
  const [comments, setComments] = useState<Comment[]>([]);
  const [next, setNext] = useState<string | null>(''); // '' is the first page, null means that was all of them
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState('');
  const live = useRef(0); // which load is current, so an answer that comes late is dropped

  const load = useCallback((page: string) => {
    const mine = ++live.current;
    setBusy(true);
    setFailed('');
    get<CommentPage>(`${path}${page ? `&page=${encodeURIComponent(page)}` : ''}`).then((r) => {
      if (mine !== live.current) return;
      // YouTube can repeat a comment on the next page when the order shifts in between
      setComments((had) => (page ? [...had, ...r.comments.filter((c) => !had.some((h) => h.id === c.id))] : r.comments));
      setNext(r.next);
      setOff(!!r.off);
    }).catch((e) => { if (mine === live.current) setFailed((e as Error).message); })
      .finally(() => { if (mine === live.current) setBusy(false); });
  }, [path]);
  useEffect(() => { load(''); return () => { live.current += 1; }; }, [load]);

  return { comments, off, busy, failed, done: !busy && !failed && next === null, more: () => load(next || '') };
}

function More({ list, label }: { list: List; label: string }) {
  if (list.done) return null;
  if (list.busy) return <div role="status" aria-label="Loading"><Lines n={list.comments.length ? 2 : 4} /></div>;
  return (
    <div className="moreof">
      {list.failed && <span className="muted">{list.failed}</span>}
      <button className="btn small" onClick={list.more}>{list.failed ? 'Try again' : label}</button>
    </div>
  );
}

const Lines = ({ n }: { n: number }) => <div className="bones">{Array.from({ length: n }, (_, i) => <span key={i} className={`bone line${i % 2 ? ' short' : ''}`} />)}</div>;

/** Text with working links and times, cut to a few lines until he asks for the rest. */
function LongText({ text, durationS, onTime }: { text: string } & Reading) {
  const [all, setAll] = useState(false);
  const [cut, setCut] = useState(false); // there is more than fits
  const box = useRef<HTMLParagraphElement>(null);
  const parts = useMemo(() => splitText(text, durationS), [text, durationS]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || all) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    const seen = new ResizeObserver(measure);
    measure();
    seen.observe(el);
    return () => seen.disconnect();
  }, [text, all]);
  return (
    <>
      <p ref={box} className={`words${all ? '' : ' short'}`}>
        {parts.map((p, i) => p.url ? <a key={i} href={p.url} target="_blank" rel="noopener noreferrer">{p.text}</a>
          : p.seconds !== undefined && onTime ? <button key={i} className="textbtn" onClick={() => onTime(p.seconds!)} title={`Jump to ${p.text}`}>{p.text}</button>
            : p.text)}
      </p>
      {(cut || all) && <button className="textbtn" onClick={() => setAll(!all)} aria-expanded={all}>{all ? 'Show less' : 'Show all'}</button>}
    </>
  );
}
