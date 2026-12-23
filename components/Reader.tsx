'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, CheckCheck, Inbox, Plus, RefreshCw } from 'lucide-react';
import { get, post, type Article, type ReaderFeed, type ReaderIndex, type ReaderList } from './api';
import { Byline, useArticleState } from './Paper';

type Props = { toast: (msg: string) => void; openSettings: (section: string) => void };
type Pick = 'all' | 'saved' | number;

function recall(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function keep(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* private mode */ } }

function Story({ a, onRead }: { a: Article; onRead: (a: Article) => void }) {
  const s = useArticleState(a);
  const open = () => { if (!s.read) onRead(a); s.markRead(); };
  return (
    <div className={`story${s.read ? ' read' : ''}`}>
      <div className="words">
        <h4><a href={a.url} target="_blank" rel="noopener noreferrer" onClick={open} onAuxClick={open}>{a.title}</a></h4>
        {a.summary && <div className="sum">{a.summary}</div>}
        <Byline a={a} saved={s.saved} toggleSave={s.toggleSave} />
      </div>
      {a.image && (
        <a className="pic" href={a.url} target="_blank" rel="noopener noreferrer" onClick={open} tabIndex={-1} aria-hidden="true">
          <img src={a.image} alt="" loading="lazy" onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = 'none'; }} />
        </a>
      )}
    </div>
  );
}

/** Reader: every article from every feed, by feed, with unread counts. The Paper is the short front page; this is all of it. */
export default function Reader({ toast, openSettings }: Props) {
  const [index, setIndex] = useState<ReaderIndex | null>(null);
  const [pick, setPickState] = useState<Pick>('all');
  const [unreadOnly, setUnreadOnlyState] = useState(true);
  const [list, setList] = useState<ReaderList | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [section, setSection] = useState('reader');
  const asked = useRef(0);
  const readIds = useRef(new Set<number>());

  const loadIndex = useCallback(() => get<ReaderIndex>('/api/reader').then((i) => { setIndex(i); setError(''); return i; }).catch((e) => { setError(e.message); return null; }), []);
  const loadList = useCallback((p: Pick, unread: boolean, offset = 0) => {
    const mine = ++asked.current; // a slow answer for a feed he has already left is dropped
    return get<ReaderList>(`/api/reader/articles?feed=${p}&unread=${unread ? 1 : 0}&offset=${offset}`).then((r) => {
      if (mine !== asked.current) return;
      setList((cur) => (offset && cur ? { articles: [...cur.articles, ...r.articles.filter((a) => !cur.articles.some((x) => x.id === a.id))], more: r.more } : r));
    }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    const unread = recall('static:reader-unread') !== '0';
    setUnreadOnlyState(unread);
    loadIndex();
    loadList('all', unread);
  }, [loadIndex, loadList]);
  useEffect(() => {
    const again = () => { loadIndex(); };
    window.addEventListener('static:paper-updated', again);
    return () => window.removeEventListener('static:paper-updated', again);
  }, [loadIndex]);

  const choose = (p: Pick) => { setPickState(p); setList(null); loadList(p, unreadOnly); };
  const setUnreadOnly = (v: boolean) => { setUnreadOnlyState(v); keep('static:reader-unread', v ? '1' : '0'); setList(null); loadList(pick, v); };

  // Opening a story takes one off the counts right away, without asking the server for them again.
  const onRead = (a: Article) => {
    readIds.current.add(a.id);
    setIndex((i) => (i ? { ...i, unread: Math.max(0, i.unread - 1), feeds: i.feeds.map((f) => (f.id === a.feedId && f.unread > 0 ? { ...f, unread: f.unread - 1 } : f)) } : i));
  };
  // With "Unread only" on, stories he has opened drop out of the server's list, so they don't count toward where the next page starts.
  const nextOffset = () => (list ? (unreadOnly && pick !== 'saved' ? list.articles.filter((a) => !a.read && !readIds.current.has(a.id)).length : list.articles.length) : 0);

  async function refresh() {
    setBusy(true);
    try {
      const r = await post<any>('/api/refresh', { force: true, only: 'paper' });
      toast(r.feeds?.added ? `${r.feeds.added} new articles` : 'Nothing new yet');
      await loadIndex();
      await loadList(pick, unreadOnly);
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  }

  async function markAll() {
    if (pick === 'saved') return;
    try {
      const r = await post<{ marked: number }>('/api/reader/read', { feed: pick });
      toast(r.marked ? `Marked ${r.marked} as read` : 'Already all read');
      await loadIndex();
      await loadList(pick, unreadOnly);
    } catch (e) { toast((e as Error).message); }
  }

  async function add() {
    if (!url.trim()) return;
    setAdding(true);
    try {
      const r = await post<{ url: string; added: number }>('/api/reader/subscribe', { url: url.trim(), section });
      setUrl('');
      setAddOpen(false);
      toast(r.added ? `Added. ${r.added} articles came in.` : 'Added. Nothing new in it yet.');
      const i = await loadIndex();
      const feed = i?.feeds.find((f) => f.url === r.url);
      if (feed) choose(feed.id);
    } catch (e) { toast((e as Error).message); }
    setAdding(false);
  }

  if (error && !index) return <div className="page"><div className="notice err">{error}</div></div>;
  if (!index) return <div className="center"><span className="spinner" /></div>;

  const groups: { name: string; feeds: ReaderFeed[] }[] = [];
  for (const f of index.feeds) {
    const g = groups[groups.length - 1];
    if (g && g.name === f.sectionName) g.feeds.push(f); else groups.push({ name: f.sectionName, feeds: [f] });
  }
  const current = typeof pick === 'number' ? index.feeds.find((f) => f.id === pick) : null;
  const heading = pick === 'all' ? 'All feeds' : pick === 'saved' ? 'Saved' : current?.title || 'Feed';
  const problems = index.feeds.filter((f) => f.problem).length;
  const count = (n: number) => (n > 0 ? <span className="n">{n > 999 ? '999+' : n}</span> : null);

  return (
    <div className="page">
      <div className="reader">
        <aside className="rfeeds">
          <button className={`rfeed top${pick === 'all' ? ' on' : ''}`} onClick={() => choose('all')}><Inbox className="icon" /><span className="t">All feeds</span>{count(index.unread)}</button>
          <button className={`rfeed top${pick === 'saved' ? ' on' : ''}`} onClick={() => choose('saved')}><Bookmark className="icon" /><span className="t">Saved</span>{count(index.saved)}</button>
          {groups.map((g) => (
            <div key={g.name}>
              <h4>{g.name}</h4>
              {g.feeds.map((f) => (
                <button key={f.id} className={`rfeed${pick === f.id ? ' on' : ''}${f.unread ? '' : ' quiet'}`} onClick={() => choose(f.id)} title={f.problem ? `Not answering: ${f.problem}` : f.url}>
                  <span className={`dot${f.problem ? ' bad' : ''}`} /><span className="t">{f.title}</span>{count(f.unread)}
                </button>
              ))}
            </div>
          ))}
        </aside>

        <section className="rmain">
          <div className="rhead">
            <select className="rpick" aria-label="Feed" value={String(pick)} onChange={(e) => choose(e.target.value === 'all' || e.target.value === 'saved' ? e.target.value : Number(e.target.value))}>
              <option value="all">All feeds{index.unread ? ` (${index.unread})` : ''}</option>
              <option value="saved">Saved{index.saved ? ` (${index.saved})` : ''}</option>
              {groups.map((g) => (
                <optgroup key={g.name} label={g.name}>
                  {g.feeds.map((f) => <option key={f.id} value={f.id}>{f.title}{f.unread ? ` (${f.unread})` : ''}</option>)}
                </optgroup>
              ))}
            </select>
            <h1>{heading}</h1>
            <span className="grow" />
            {pick !== 'saved' && (
              <label className="showall"><span>Unread only</span>
                <span className="toggle"><input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} /><span /></span>
              </label>
            )}
            {pick !== 'saved' && <button className="btn small" onClick={markAll} aria-label="Mark all read"><CheckCheck className="icon" /> <span>Mark all read</span></button>}
            <button className={`btn small${addOpen ? ' soft' : ''}`} onClick={() => setAddOpen(!addOpen)} aria-expanded={addOpen} aria-label="Add a feed"><Plus className="icon" /> <span>Add a feed</span></button>
            <button className="iconbtn" onClick={refresh} disabled={busy} aria-label="Check for new articles" data-tip="Check for new articles">
              {busy ? <span className="spinner" /> : <RefreshCw className="icon" />}
            </button>
          </div>

          {addOpen && (
          <form className="radd" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <input autoFocus type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" placeholder="Add a feed: paste a site or feed link" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Feed or site link" />
            <select value={section} onChange={(e) => setSection(e.target.value)} aria-label="Where it goes">
              <option value="reader">Reader only</option>
              {index.sections.filter((s) => s.id !== 'reader').map((s) => <option key={s.id} value={s.id}>Also in: {s.name}</option>)}
            </select>
            <button className="btn" type="submit" disabled={adding || !url.trim()}>{adding ? <span className="spinner" /> : <Plus className="icon" />} Add</button>
          </form>
          )}

          {current?.problem && <div className="notice warn"><span className="grow">This feed isn&apos;t answering: {current.problem}.</span></div>}

          {!list && <div className="center"><span className="spinner" /></div>}
          {list && list.articles.length === 0 && (
            <div className="muted rempty">
              {pick === 'saved' ? 'Nothing saved yet. The bookmark on any story saves it here.'
                : unreadOnly ? 'All caught up. Turn off "Unread only" to see what you\'ve already read.' : 'Nothing here yet. It fills in with the next update.'}
            </div>
          )}
          {list && list.articles.map((a) => <Story key={a.id} a={a} onRead={onRead} />)}
          {list?.more && <div className="rmore"><button className="btn" onClick={() => loadList(pick, unreadOnly, nextOffset())}>Show more</button></div>}
          {list && pick === 'all' && problems > 0 && (
            <div className="footnote">
              {problems} of your feeds {problems === 1 ? "isn't" : "aren't"} answering. <button className="btn link" onClick={() => openSettings('paper')}>See which</button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
