import type { Db, Deps } from './types';
import { SECTIONS, addFeed, readFeedNow, toArticle, type Article } from './paper';
import { feedLink, isFeed } from './rss';

export type ReaderFeed = { id: number; title: string; url: string; section: string; sectionName: string; unread: number; total: number; problem: string | null };
export type ReaderIndex = { feeds: ReaderFeed[]; unread: number; saved: number; sections: { id: string; name: string }[] };
export type ReaderList = { articles: Article[]; more: boolean };

const PAGE = 60;

/** Every feed that is switched on, with how many of its articles are unread. Grouped in the paper's section order. */
export async function readerIndex(db: Db): Promise<ReaderIndex> {
  const r = await db.query<any>(
    `select f.id, f.title, f.url, f.section, f.last_error, count(a.id) as total, count(a.id) filter (where not a.read) as unread
     from feeds f left join articles a on a.feed_id = f.id where f.enabled group by f.id`);
  const order = new Map(SECTIONS.map((s, i) => [s.id, i]));
  const name = new Map(SECTIONS.map((s) => [s.id, s.name]));
  const feeds: ReaderFeed[] = r.rows.map((f) => ({
    id: f.id, title: f.title || f.url, url: f.url, section: f.section, sectionName: name.get(f.section) || f.section,
    unread: Number(f.unread), total: Number(f.total), problem: f.last_error,
  })).sort((a, b) => (order.get(a.section) ?? 99) - (order.get(b.section) ?? 99) || a.title.localeCompare(b.title));
  const saved = await db.query<any>('select count(*) as n from articles where saved');
  return { feeds, unread: feeds.reduce((n, f) => n + f.unread, 0), saved: Number(saved.rows[0].n), sections: SECTIONS.map((s) => ({ id: s.id, name: s.name })) };
}

export type ReaderQuery = { feed: number | 'all' | 'saved'; unreadOnly?: boolean; offset?: number };

/** Articles newest first: from one feed, from all of them, or the saved ones. Sixty at a time. */
export async function readerArticles(db: Db, q: ReaderQuery): Promise<ReaderList> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (q.feed === 'saved') where.push('a.saved');
  else {
    where.push('f.enabled');
    if (q.feed !== 'all') { params.push(q.feed); where.push(`a.feed_id = $${params.length}`); }
    if (q.unreadOnly) where.push('not a.read');
  }
  params.push(PAGE + 1, Math.max(0, Math.floor(q.offset || 0)));
  const r = await db.query<any>(
    `select a.* from articles a left join feeds f on f.id = a.feed_id where ${where.join(' and ')}
     order by coalesce(a.published_at, a.fetched_at) desc, a.id desc limit $${params.length - 1} offset $${params.length}`, params);
  return { articles: r.rows.slice(0, PAGE).map((x) => toArticle(x)), more: r.rows.length > PAGE };
}

/** Marks everything in one feed, or in all of them, as read. Returns how many changed. */
export async function markAllRead(db: Db, feed: number | 'all'): Promise<number> {
  const r = feed === 'all'
    ? await db.query<any>('update articles set read = true where not read returning id')
    : await db.query<any>('update articles set read = true where not read and feed_id = $1 returning id', [feed]);
  return r.rows.length;
}

export type Subscribed = { ok: true; url: string; added: number } | { ok: false; message: string };

async function fetchText(deps: Deps, url: string): Promise<string | null> {
  try {
    const res = await deps.fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: { 'user-agent': 'Static/1.0 (personal feed reader)', accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, */*' },
    });
    return res.ok ? (await res.text()).slice(0, 2_000_000) : null;
  } catch { return null; }
}

/**
 * Subscribes to a feed from whatever he pasted: the feed's own link, or a site's address (the site's page says where
 * its feed is). The feed is read right away so its articles are there when the list reloads.
 */
export async function subscribe(deps: Deps, input: string, section: string): Promise<Subscribed> {
  let url = input.trim();
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(url)) return { ok: false, message: 'That needs a web address, like https://example.com/feed.' };
  if (!SECTIONS.some((s) => s.id === section)) return { ok: false, message: 'Pick a section for it.' };
  const first = await fetchText(deps, url);
  if (first === null) return { ok: false, message: "That address didn't answer. Check the link and try again." };
  if (!isFeed(first)) {
    const found = feedLink(first, url);
    const second = found ? await fetchText(deps, found) : null;
    if (!found || second === null || !isFeed(second)) return { ok: false, message: "Couldn't find a feed at that address. Look for an RSS link on the site and paste that." };
    url = found;
  }
  if (!(await addFeed(deps.db, url, section))) return { ok: false, message: 'That link is not one Static can save.' };
  return { ok: true, url, added: await readFeedNow(deps, url) };
}
