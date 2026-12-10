import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/types';
import { buildGames, normalizeReleases, refreshReleases } from '@/lib/games';
import { buildEdition, leadWithPhoto, refreshFeeds, type Article } from '@/lib/paper';
import { pageImage } from '@/lib/rss';
import { saveSecrets } from '@/lib/settings';
import { call, closeDb, fakeFetch, makeDeps, NOW, signIn, testDb } from './helpers';

const secs = (iso: string) => Date.parse(iso) / 1000;
const row = (over: any = {}) => ({
  id: 1, date: secs('2026-12-12T00:00:00Z'), human: 'Dec 12, 2026', platform: 6,
  game: { id: 100, name: 'Big Game', url: 'https://www.igdb.com/games/big-game', hypes: 40, cover: { id: 9, image_id: 'co1abc' } }, ...over,
});

describe('release dates', () => {
  it('folds platform and region rows into one row per game and day', () => {
    const out = normalizeReleases([
      row(), row({ platform: 167 }), row({ platform: 169 }), row({ platform: 49 }), row({ platform: 167 }),
      row({ platform: 130 }), // Switch: not one of his
      row({ date: secs('2027-03-31T00:00:00Z'), human: 'Q1 2027', platform: 48, game: { id: 200, name: 'Later Game', hypes: 3 } }),
    ]);
    expect(out).toEqual([
      { gameId: 100, day: '2026-12-12', name: 'Big Game', url: 'https://www.igdb.com/games/big-game', cover: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co1abc.jpg', hypes: 40, platforms: ['pc', 'xbox', 'ps'], label: 'Dec 12, 2026', exact: true },
      { gameId: 200, day: '2027-03-31', name: 'Later Game', url: '', cover: '', hypes: 3, platforms: ['ps'], label: 'Q1 2027', exact: false },
    ]);
  });

  it('drops rows it cannot use, and garbage gives nothing', () => {
    expect(normalizeReleases([row({ game: 5 }), row({ date: null }), row({ game: { id: 1, name: '  ' } }), row({ game: { id: 2, name: 'X', url: 'javascript:1', cover: { image_id: '../x' } } })]))
      .toEqual([expect.objectContaining({ gameId: 2, url: '', cover: '' })]);
    expect(normalizeReleases(null)).toEqual([]);
    expect(normalizeReleases({ message: 'nope' })).toEqual([]);
  });
});

describe('games page', () => {
  let db: Db;
  beforeEach(async () => { db = await testDb(); await db.query(`insert into kv (key, value) values ('feeds:seeded', '3')`); });
  afterAll(closeDb);

  const twitch: [string, () => unknown] = ['id.twitch.tv', () => ({ access_token: 'tok', expires_in: 5000 })];

  it('does nothing without Twitch keys, and says so', async () => {
    const deps = makeDeps(db);
    expect(await refreshReleases(deps)).toEqual({ ok: false, count: 0, skipped: 'no-keys' });
    const page = await buildGames(deps);
    expect(page).toMatchObject({ keys: false, releases: [], releasesAt: null, news: [] });
  });

  it('saves what IGDB sends, hides days gone by, and waits 12 hours before asking again', async () => {
    await saveSecrets(db, { twitchId: 'cid', twitchSecret: 'sec' });
    const f = fakeFetch([twitch, ['api.igdb.com', (_u, init) => {
      expect(String(init?.body)).toContain('platform = (6,48,49,167,169)');
      expect((init?.headers as any)['client-id']).toBe('cid');
      return [row(), row({ platform: 169 }), row({ date: secs('2026-11-15T00:00:00Z'), human: 'Nov 15, 2026', game: { id: 300, name: 'Out Today', hypes: 12 } })];
    }]]);
    const deps = makeDeps(db, { fetch: f });
    expect(await refreshReleases(deps)).toEqual({ ok: true, count: 2 });
    expect(await refreshReleases(deps)).toEqual({ ok: true, count: 0, skipped: 'fresh' });
    const page = await buildGames(deps);
    expect(page.today).toBe('2026-11-15'); // 1 PM in Denver
    expect(page.releases.map((r) => [r.name, r.day, r.platforms])).toEqual([['Out Today', '2026-11-15', ['pc']], ['Big Game', '2026-12-12', ['pc', 'xbox']]]);
    expect(page.releasesAt).toBe(NOW.toISOString());
  });

  it('a date that moved replaces the old one; a failed update keeps the list and reports why', async () => {
    await saveSecrets(db, { twitchId: 'cid', twitchSecret: 'sec' });
    await refreshReleases(makeDeps(db, { fetch: fakeFetch([twitch, ['api.igdb.com', () => [row()]]]) }));
    const later = () => new Date(NOW.getTime() + 13 * 3600_000);
    const down = makeDeps(db, { now: later, fetch: fakeFetch([twitch, ['api.igdb.com', () => new Response('no', { status: 500 })]]) });
    expect(await refreshReleases(down)).toEqual({ ok: false, count: 0, error: 'the game database answered 500' });
    const page = await buildGames(down);
    expect(page.releases).toHaveLength(1);
    expect(page.releasesError).toBe('the game database answered 500');
    const moved = makeDeps(db, { now: later, fetch: fakeFetch([twitch, ['api.igdb.com', () => [row({ date: secs('2027-02-05T00:00:00Z'), human: 'Feb 05, 2027' })]]]) });
    expect(await refreshReleases(moved, { force: true })).toEqual({ ok: true, count: 1 });
    const after = await buildGames(moved);
    expect(after.releases.map((r) => r.day)).toEqual(['2027-02-05']);
    expect(after.releasesError).toBeNull();
  });

  it('prints gaming news on the Games page and keeps it out of the paper', async () => {
    await db.query(`insert into feeds (url, title, section) values ('https://xb.example/feed', 'Xbox Site', 'xbox'), ('https://ai.example/feed', 'AI Site', 'ai')`);
    const feed = (host: string, t: string) => `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>
      <item><title>${t}</title><link>https://${host}/a</link><pubDate>${new Date(NOW.getTime() - 3600_000).toUTCString()}</pubDate><description>Body</description></item></channel></rss>`;
    const f = fakeFetch([
      ['xb.example/feed', () => feed('xb.example', 'Xbox story')], ['ai.example/feed', () => feed('ai.example', 'AI story')],
      ['xb.example/a', () => '<html><head><meta property="og:image" content="https://img.example/x.jpg"></head></html>'],
    ]);
    const deps = makeDeps(db, { fetch: f });
    await refreshFeeds(deps);
    const cookie = await signIn(deps);
    const page = (await call(deps, 'GET', '/api/games', undefined, cookie)).body;
    expect(page.news).toEqual([expect.objectContaining({ id: 'xbox', name: 'Xbox', platform: 'xbox' })]);
    expect(page.news[0].articles.map((a: Article) => [a.title, a.image])).toEqual([['Xbox story', 'https://img.example/x.jpg']]);
    expect((await buildEdition(deps)).sections.map((s) => s.id)).toEqual(['ai']);
    expect((await call(deps, 'GET', '/api/games')).status).toBe(401);
  });
});

describe('photos', () => {
  it("finds a page's preview picture", () => {
    expect(pageImage('<meta name="twitter:image" content="/t.png"><meta content="https://cdn.example/a.jpg?w=1&amp;h=2" property="og:image">', 'https://site.example/post'))
      .toBe('https://cdn.example/a.jpg?w=1&h=2');
    expect(pageImage('<meta name="twitter:image" content="/t.png">', 'https://site.example/post')).toBe('https://site.example/t.png');
    expect(pageImage('<meta property="og:image" content="http://plain.example/a.jpg">', 'https://site.example/')).toBe('');
    expect(pageImage('<p>nothing</p>', 'https://site.example/')).toBe('');
  });

  it('leads a section with the newest story that has a picture', () => {
    const a = (id: number, image: string) => ({ id, image }) as Article;
    expect(leadWithPhoto([a(1, ''), a(2, ''), a(3, 'p'), a(4, 'q')]).map((x) => x.id)).toEqual([3, 1, 2, 4]);
    expect(leadWithPhoto([a(1, ''), a(2, '')]).map((x) => x.id)).toEqual([1, 2]);
  });
});
