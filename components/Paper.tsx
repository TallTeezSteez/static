'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck, RefreshCw } from 'lucide-react';
import { ago, get, post, type Article, type Edition } from './api';
import { PickCard, type PickActions } from './PickCard';
import Tabs from './Tabs';

type Props = { actions: PickActions; openSettings: (section: string) => void; tz: string };

export function useArticleState(article: Article) {
  const [saved, setSaved] = useState(article.saved);
  const [read, setRead] = useState(article.read);
  const toggleSave = () => { post('/api/article', { id: article.id, saved: !saved }).catch(() => undefined); setSaved(!saved); };
  const markRead = () => { if (!read) { post('/api/article', { id: article.id, read: true }).catch(() => undefined); setRead(true); } };
  return { saved, read, toggleSave, markRead };
}

export function Byline({ a, saved, toggleSave }: { a: Article; saved: boolean; toggleSave: () => void }) {
  return (
    <div className="byline">
      <b>{a.source}</b><span>{ago(a.publishedAt)}</span>{a.isNew && <span className="fresh">New</span>}
      <button className={`iconbtn small${saved ? ' on' : ''}`} onClick={toggleSave} aria-label={saved ? 'Saved' : 'Save for later'} data-tip={saved ? 'Saved' : 'Save for later'}>
        {saved ? <BookmarkCheck className="icon" /> : <Bookmark className="icon" />}
      </button>
    </div>
  );
}

export function Lead({ a }: { a: Article }) {
  const s = useArticleState(a);
  return (
    <div className={`lead${s.read ? ' read' : ''}`}>
      {a.image && <a href={a.url} target="_blank" rel="noopener noreferrer" onClick={s.markRead}><img src={a.image} alt="" loading="lazy" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} /></a>}
      <h3><a href={a.url} target="_blank" rel="noopener noreferrer" onClick={s.markRead}>{a.title}</a></h3>
      {a.summary && <div className="sum">{a.summary}</div>}
      <Byline a={a} saved={s.saved} toggleSave={s.toggleSave} />
    </div>
  );
}

export function Row({ a }: { a: Article }) {
  const s = useArticleState(a);
  return (
    <div className={`art${s.read ? ' read' : ''}`}>
      <div>
        <h4><a href={a.url} target="_blank" rel="noopener noreferrer" onClick={s.markRead}>{a.title}</a></h4>
        <Byline a={a} saved={s.saved} toggleSave={s.toggleSave} />
      </div>
      {a.image && (
        <a className="pic" href={a.url} target="_blank" rel="noopener noreferrer" onClick={s.markRead} tabIndex={-1} aria-hidden="true">
          <img src={a.image} alt="" loading="lazy" onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = 'none'; }} />
        </a>
      )}
    </div>
  );
}

const TUCK_UNDER = 4;

/** The daily paper: a front page per section from his feeds, with a couple of videos mixed into each. */
export default function Paper({ actions, openSettings, tz }: Props) {
  const [ed, setEd] = useState<Edition | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [at, setAt] = useState(''); // the section he's scrolled to
  const page = useRef<HTMLDivElement>(null);

  // Keeps the tab of the section on screen lit up while he scrolls.
  useEffect(() => {
    const main = page.current?.closest('.main');
    if (!main) return;
    const look = () => {
      const line = main.getBoundingClientRect().top + main.clientHeight * 0.3;
      let here = '';
      page.current?.querySelectorAll<HTMLElement>('[data-part]').forEach((el) => { if (!here || el.getBoundingClientRect().top <= line) here = el.dataset.part!; });
      if (main.scrollTop + main.clientHeight >= main.scrollHeight - 4) here = [...(page.current?.querySelectorAll<HTMLElement>('[data-part]') || [])].pop()?.dataset.part || here;
      setAt(here);
    };
    look();
    main.addEventListener('scroll', look, { passive: true });
    return () => main.removeEventListener('scroll', look);
  }, [ed]);
  const jump = (id: string) => page.current?.querySelector(`[data-part="${id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });

  const load = useCallback(() => get<Edition>('/api/paper').then((e) => { setEd(e); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  // The app checks the feeds when it opens; when that brings in anything, show it without a manual refresh.
  useEffect(() => {
    const again = () => { load(); };
    window.addEventListener('static:paper-updated', again);
    return () => window.removeEventListener('static:paper-updated', again);
  }, [load]);

  async function refresh() {
    setBusy(true);
    try {
      const r = await post<any>('/api/refresh', { force: true, only: 'paper' });
      actions.toast(r.feeds?.added ? `${r.feeds.added} new articles` : 'Nothing new yet');
      await load();
    } catch (e) { actions.toast((e as Error).message); }
    setBusy(false);
  }

  if (error && !ed) return <div className="page"><div className="notice err">{error}</div></div>;
  if (!ed) return <div className="center"><span className="spinner" /></div>;

  const today = new Date(ed.date).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: tz });
  const noArticles = ed.following.length === 0 && ed.sections.every((s) => s.articles.length === 0);
  const parts = [
    ...(ed.following.length ? [{ id: 'following', name: 'Following', articles: ed.following, videos: [] as typeof ed.sections[number]['videos'] }] : []),
    ...ed.sections.filter((x) => x.articles.length || x.videos.length),
  ];
  const jumps = [...parts.map((x) => ({ id: x.id, name: x.name })), ...(ed.saved.length ? [{ id: 'saved', name: 'Saved for later' }] : [])];
  return (
    <div className="page" ref={page}>
      {jumps.length > 1 && (
        <Tabs label="Sections" items={jumps} value={at && jumps.some((j) => j.id === at) ? at : jumps[0].id} onPick={jump}>
          <button className="btn ghost gather" onClick={refresh} disabled={busy} aria-label="Check for new articles">
            {busy ? <span className="spinner" /> : <RefreshCw className="icon" />} <span>Check for news</span>
          </button>
        </Tabs>
      )}
      <div className="paper">
        <div className="masthead">
          <div>
            <h1>The Static</h1>
            <div className="date">{today}</div>
          </div>
          {ed.weather && (
            <div className="weather" aria-label={`Weather in ${ed.weather.place}`}>
              {ed.weather.days.map((d) => (
                <div className="day" key={d.date}>
                  <span>{d.label}</span>
                  <b>{d.high}° <i>{d.low}°</i></b>
                  <span>{d.words}{d.rainChance ? `, ${d.rainChance}% wet` : ''}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {noArticles && (
          <div className="center">
            <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
              <div className="muted">No articles yet. The paper fills in every morning, or you can fetch it now.</div>
              <button className="btn primary" onClick={refresh} disabled={busy}>{busy ? <span className="spinner" /> : <RefreshCw className="icon" />} Get today&apos;s paper</button>
            </div>
          </div>
        )}

        {parts.map((x) => {
          const [lead, ...others] = x.articles;
          const videos = x.videos.length > 0 && <div className="pvideos">{x.videos.map((v) => <PickCard key={v.id} pick={v} queue={x.videos} actions={actions} small />)}</div>;
          const tuck = !!lead && others.length <= TUCK_UNDER; // a short list leaves room beside the big story
          return (
            <section className="psection" key={x.id} data-part={x.id}>
              <h2>{x.name}</h2>
              {lead && (
                <div className="pcols">
                  <Lead a={lead} />
                  <div>{others.map((a) => <Row key={a.id} a={a} />)}{tuck && videos}</div>
                </div>
              )}
              {!tuck && videos}
            </section>
          );
        })}

        {ed.saved.length > 0 && (
          <section className="psection" data-part="saved">
            <h2>Saved for later</h2>
            <div className="savedlist">{ed.saved.map((a) => <Row key={a.id} a={a} />)}</div>
          </section>
        )}

        {ed.feedProblems > 0 && (
          <div className="footnote">
            {ed.feedProblems} of your feeds {ed.feedProblems === 1 ? "isn't" : "aren't"} answering. <button className="btn link" onClick={() => openSettings('paper')}>See which</button>
          </div>
        )}
      </div>
    </div>
  );
}
