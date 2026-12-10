import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/types';
import { buildEdition, refreshFeeds } from '@/lib/paper';
import { feedLink } from '@/lib/rss';
import { call, closeDb, fakeFetch, makeDeps, NOW, signIn, testDb } from './helpers';

const feed = (host: string, titles: string[]) => `<?xml version="1.0"?><rss version="2.0"><channel><title>${host}</title>
${titles.map((t, i) => `<item><title>${t}</title><link>https://${host}/${i}</link><pubDate>${new Date(NOW.getTime() - (i + 1) * 3600_000).toUTCString()}</pubDate><description>Body</description></item>`).join('')}
</channel></rss>`;

describe('reader', () => {
  let db: Db;
  beforeEach(async () => { db = await testDb(); await db.query(`insert into kv (key, value) values ('feeds:seeded', '5')`); });
  afterAll(closeDb);

  it("finds a site's feed link", () => {
    expect(feedLink('<link rel="stylesheet" href="/a.css"><link rel="alternate" type="application/rss+xml" title="x" href="/feed.xml?a=1&amp;b=2">', 'https://site.example/blog/'))
      .toBe('https://site.example/feed.xml?a=1&b=2');
    expect(feedLink('<link type="application/atom+xml" rel="alternate" href="https://other.example/atom">', 'https://site.example/')).toBe('https://other.example/atom');
    expect(feedLink('<link rel="alternate" hreflang="es" href="/es">', 'https://site.example/')).toBe('');
  });

  it('lists feeds with unread counts, pages through articles, and marks them read', async () => {
    await db.query(`insert into feeds (url, title, section, enabled) values ('https://a.example/feed', 'A Site', 'ai', true), ('https://b.example/feed', 'B Site', 'tech', true), ('https://off.example/feed', 'Off', 'tech', false)`);
    const f = fakeFetch([['a.example/feed', () => feed('a.example', ['A1', 'A2', 'A3'])], ['b.example/feed', () => feed('b.example', ['B1'])]]);
    const deps = makeDeps(db, { fetch: f });
    await refreshFeeds(deps);
    const cookie = await signIn(deps);
    expect((await call(deps, 'GET', '/api/reader')).status).toBe(401);

    let idx = (await call(deps, 'GET', '/api/reader', undefined, cookie)).body;
    expect(idx.feeds.map((x: any) => [x.title, x.sectionName, x.unread, x.total])).toEqual([['A Site', 'AI', 3, 3], ['B Site', 'Tech', 1, 1]]);
    expect([idx.unread, idx.saved]).toEqual([4, 0]);

    const all = (await call(deps, 'GET', '/api/reader/articles?feed=all&unread=1', undefined, cookie)).body;
    expect(all.articles.map((a: any) => a.title)).toEqual(['B1', 'A1', 'A2', 'A3']); // same minute: the one that came in last is first
    expect(all.more).toBe(false);
    const aId = idx.feeds[0].id;
    expect(all.articles[1].feedId).toBe(aId);

    await call(deps, 'POST', '/api/article', { id: all.articles[1].id, read: true }, cookie);
    await call(deps, 'POST', '/api/article', { id: all.articles[0].id, saved: true }, cookie);
    expect((await call(deps, 'GET', `/api/reader/articles?feed=${aId}&unread=1`, undefined, cookie)).body.articles.map((a: any) => a.title)).toEqual(['A2', 'A3']);
    expect((await call(deps, 'GET', `/api/reader/articles?feed=${aId}`, undefined, cookie)).body.articles).toHaveLength(3);
    expect((await call(deps, 'GET', '/api/reader/articles?feed=saved', undefined, cookie)).body.articles.map((a: any) => a.title)).toEqual(['B1']);
    expect((await call(deps, 'GET', '/api/reader/articles?feed=nope', undefined, cookie)).status).toBe(400);

    expect((await call(deps, 'POST', '/api/reader/read', { feed: aId }, cookie)).body.marked).toBe(2);
    idx = (await call(deps, 'GET', '/api/reader', undefined, cookie)).body;
    expect([idx.unread, idx.saved, idx.feeds[0].unread]).toEqual([1, 1, 0]);
    expect((await call(deps, 'POST', '/api/reader/read', { feed: 'all' }, cookie)).body.marked).toBe(1);
    expect((await call(deps, 'POST', '/api/reader/read', {}, cookie)).status).toBe(400);
  });

  it('shows sixty at a time and says when there are more', async () => {
    await db.query(`insert into feeds (url, title, section) values ('https://a.example/feed', 'A Site', 'ai')`);
    await db.query(`insert into articles (feed_id, url, title, section, source, published_at) select 1, 'https://a.example/' || n, 'T' || n, 'ai', 'A Site', $1::timestamptz - (n || ' minutes')::interval from generate_series(1, 70) n`, [NOW]);
    const deps = makeDeps(db);
    const cookie = await signIn(deps);
    const one = (await call(deps, 'GET', '/api/reader/articles?feed=all', undefined, cookie)).body;
    expect([one.articles.length, one.more, one.articles[0].title]).toEqual([60, true, 'T1']);
    const two = (await call(deps, 'GET', '/api/reader/articles?feed=all&offset=60', undefined, cookie)).body;
    expect([two.articles.length, two.more, two.articles[9].title]).toEqual([10, false, 'T70']);
  });

  it('subscribes from a site address, reads it right away, and keeps reader-only feeds out of the paper', async () => {
    const f = fakeFetch([
      ['blog.example/feed.xml', () => feed('blog.example', ['Post one', 'Post two'])],
      ['blog.example', () => '<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head><body>Hi</body></html>'],
      ['nofeed.example', () => '<html><body>No feed here</body></html>'],
    ]);
    const deps = makeDeps(db, { fetch: f });
    const cookie = await signIn(deps);
    const r = await call(deps, 'POST', '/api/reader/subscribe', { url: 'blog.example' }, cookie);
    expect(r.body).toEqual({ ok: true, url: 'https://blog.example/feed.xml', added: 2 });
    const idx = (await call(deps, 'GET', '/api/reader', undefined, cookie)).body;
    expect(idx.feeds.map((x: any) => [x.title, x.sectionName, x.unread])).toEqual([['blog.example', 'Reader only', 2]]);
    expect((await buildEdition(deps)).sections).toEqual([]);

    expect((await call(deps, 'POST', '/api/reader/subscribe', { url: 'https://nofeed.example/' }, cookie)).body.error).toMatch(/Couldn't find a feed/);
    expect((await call(deps, 'POST', '/api/reader/subscribe', { url: 'https://down.example/' }, cookie)).body.error).toMatch(/didn't answer/);
    expect((await call(deps, 'POST', '/api/reader/subscribe', { url: 'not a link' }, cookie)).status).toBe(400);
    expect((await call(deps, 'POST', '/api/reader/subscribe', { url: 'https://blog.example/feed.xml', section: 'bogus' }, cookie)).status).toBe(400);
  });
});
