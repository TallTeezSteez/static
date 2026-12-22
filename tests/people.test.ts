import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db, Deps } from '@/lib/types';
import { kvGet, kvSet } from '@/lib/db';
import { runGather, upsertVideos } from '@/lib/gather';
import { ensurePerson, personDb } from '@/lib/people';
import { saveSettings } from '@/lib/settings';
import { DEFAULT_TOPICS } from '@/lib/topics';
import { call, chanId, closeDb, fakeFetch, makeDeps, NOW, signIn, testDb, vidId, video } from './helpers';

let db: Db;
let deps: Deps;
let owner: string;
beforeEach(async () => { db = await testDb(); deps = makeDeps(db); owner = await signIn(deps); });
afterAll(closeDb);

const PW = 'battery staple';
async function invite(name = 'Sam', d = deps): Promise<string> {
  const r = await call(d, 'POST', '/api/people/invite', { name }, owner);
  expect(r.status).toBe(200);
  return new URL(r.body.link).searchParams.get('invite')!;
}
async function joinAs(name = 'Sam'): Promise<string> {
  const r = await call(deps, 'POST', '/api/join', { token: await invite(name), name, password: PW });
  expect(r.status).toBe(200);
  return r.cookie!;
}
const idOf = async (name: string) => (await db.query<any>('select id from people where name = $1', [name])).rows[0].id as string;
const settingsOf = async (cookie: string) => (await call(deps, 'GET', '/api/settings', undefined, cookie)).body;

describe('invite links', () => {
  it('lets someone in with their own name and password', async () => {
    const token = await invite();
    expect((await call(deps, 'GET', `/api/invite?token=${token}`)).body).toEqual({ name: 'Sam', reset: false });
    const r = await call(deps, 'POST', '/api/join', { token, name: 'Sammy', password: PW });
    expect(r.body).toEqual({ ok: true, name: 'Sammy' });
    expect((await settingsOf(r.cookie!)).me).toEqual({ owner: false, name: 'Sammy' });
    expect((await settingsOf(owner)).me).toEqual({ owner: true, name: '' });
  });

  it('works once, even when opened twice at the same moment', async () => {
    const token = await invite();
    const both = await Promise.all([1, 2].map((i) => call(deps, 'POST', '/api/join', { token, name: `Sam ${i}`, password: PW })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 410]);
    expect((await call(deps, 'GET', `/api/invite?token=${token}`)).status).toBe(410);
  });

  it('stops working after 7 days, when canceled, and when made up', async () => {
    const token = await invite();
    const later = makeDeps(db, { now: () => new Date(NOW.getTime() + 8 * 86400_000) });
    expect((await call(later, 'POST', '/api/join', { token, password: PW })).status).toBe(410);
    const { invites } = (await call(deps, 'GET', '/api/people', undefined, owner)).body;
    await call(deps, 'DELETE', `/api/people/invite?id=${invites[0].id}`, undefined, owner);
    expect((await call(deps, 'POST', '/api/join', { token, password: PW })).status).toBe(410);
    expect((await call(deps, 'POST', '/api/join', { token: 'f'.repeat(48), password: PW })).status).toBe(410);
  });

  it('keeps the link good after a short password or a taken name', async () => {
    await joinAs('Sam');
    const token = await invite('Alex');
    expect((await call(deps, 'POST', '/api/join', { token, name: 'Alex', password: 'short' })).status).toBe(400);
    expect((await call(deps, 'POST', '/api/join', { token, name: ' sam ', password: PW })).status).toBe(409);
    expect((await call(deps, 'POST', '/api/join', { token, name: 'Alex', password: PW })).status).toBe(200);
  });

  it('points at the public address, whichever one the owner is using', async () => {
    const live = makeDeps(db, { env: { VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'static.example' } });
    expect((await call(live, 'POST', '/api/people/invite', { name: 'Sam' }, owner)).body.link).toMatch(/^https:\/\/static\.example\/\?invite=[0-9a-f]{48}$/);
  });

  it('never saves the link itself', async () => {
    const token = await invite();
    expect(JSON.stringify((await db.query('select * from invites')).rows)).not.toContain(token);
  });
});

describe('signing in', () => {
  it('takes a name for people who were invited, and none for the owner', async () => {
    await joinAs();
    const login = (body: unknown) => call(deps, 'POST', '/api/login', body);
    const sam = await login({ name: 'sam', password: PW });
    expect((await settingsOf(sam.cookie!)).me.owner).toBe(false);
    const me = await login({ password: 'correct horse' });
    expect((await settingsOf(me.cookie!)).me.owner).toBe(true);
    expect((await login({ password: PW })).status).toBe(401);
    expect((await login({ name: 'Sam', password: 'correct horse' })).status).toBe(401);
    expect((await login({ name: 'Nobody', password: 'correct horse' })).status).toBe(401);
  });

  it("doesn't lock the owner out when someone else mistypes", async () => {
    await joinAs();
    for (let i = 0; i < 10; i++) await call(deps, 'POST', '/api/login', { name: 'Sam', password: 'nope nope' });
    expect((await call(deps, 'POST', '/api/login', { name: 'Sam', password: PW })).status).toBe(429);
    expect((await call(deps, 'POST', '/api/login', { password: 'correct horse' })).status).toBe(200);
  });

  it('gives a new password through a new link, keeping their choices and ending old sign-ins', async () => {
    const old = await joinAs();
    await call(deps, 'PUT', '/api/settings', { settings: { theme: 'spruce' } }, old);
    const r = await call(deps, 'POST', '/api/people/invite', { person: await idOf('Sam') }, owner);
    const token = new URL(r.body.link).searchParams.get('invite');
    const joined = await call(deps, 'POST', '/api/join', { token, name: 'ignored', password: 'a new password' });
    expect(joined.body.name).toBe('Sam');
    expect((await settingsOf(joined.cookie!)).settings.theme).toBe('spruce');
    expect((await call(deps, 'GET', '/api/settings', undefined, old)).status).toBe(401);
    expect((await call(deps, 'POST', '/api/login', { name: 'Sam', password: PW })).status).toBe(401);
  });
});

describe('everyone has their own Static', () => {
  it('keeps settings, thumbs, history and feeds apart both ways', async () => {
    await upsertVideos(db, [video({ id: vidId(1), channelId: chanId('A') })], DEFAULT_TOPICS, 'uploads');
    await db.query(`insert into channels (id, title, source, topic) values ($1, 'Chan A', 'default', 'tech')`, [chanId('A')]);
    const sam = await joinAs();
    await call(deps, 'PUT', '/api/settings', { settings: { theme: 'spruce', hiddenTabs: ['sports'] } }, sam);
    await call(deps, 'POST', '/api/event', { type: 'down', videoId: vidId(1) }, sam);
    const feeds = (await call(deps, 'GET', '/api/feeds', undefined, sam)).body.feeds;
    await call(deps, 'DELETE', `/api/feeds?id=${feeds[0].id}`, undefined, sam);

    const mine = await settingsOf(owner);
    expect(mine.settings).toMatchObject({ theme: 'mocha', hiddenTabs: [] });
    expect((await call(deps, 'GET', '/api/home', undefined, owner)).body.tonight.map((p: any) => p.id)).toEqual([vidId(1)]);
    expect((await call(deps, 'GET', '/api/home', undefined, sam)).body.tonight).toEqual([]);
    expect((await call(deps, 'GET', '/api/feeds', undefined, owner)).body.feeds.map((f: any) => f.url)).toContain(feeds[0].url);

    await call(deps, 'PUT', '/api/settings', { settings: { mixNew: 1 } }, owner);
    expect((await settingsOf(sam)).settings).toMatchObject({ theme: 'spruce', mixNew: 0.5 });
  });

  it('starts with starter videos and articles, and nothing that shows what the owner watches', async () => {
    const chans: [string, string, string | null, number][] = [['A', 'default', 'tech', 0], ['B', 'history', null, 40], ['C', 'search', null, 0], ['D', 'search', null, 3], ['E', 'history', 'ai', 90]];
    for (const [c, source, topic, count] of chans) await db.query('insert into channels (id, title, source, topic, watch_count) values ($1, $2, $3, $4, $5)', [chanId(c), c, source, topic, count]);
    await upsertVideos(db, chans.map(([c], i) => video({ id: vidId(i), channelId: chanId(c) })), DEFAULT_TOPICS, 'uploads');
    await upsertVideos(db, [video({ id: vidId(9), channelId: chanId('A') })], DEFAULT_TOPICS, 'lookup');
    await call(deps, 'GET', '/api/feeds', undefined, owner);
    await db.query(`insert into feeds (url, title, section) values ('https://private.example/feed', 'Private', 'tech')`);
    await db.query(`insert into articles (feed_id, url, title, section, saved, read, published_at) select id, url || '/story', title, section, true, true, $1 from feeds where title in ('Ars Technica', 'Private')`, [NOW]);

    await joinAs();
    const p = personDb(db, await idOf('Sam'));
    expect((await p.query<any>('select id from videos order by id')).rows.map((r) => r.id)).toEqual([0, 2, 4].map(vidId));
    expect((await p.query<any>('select title, source, watch_count from channels order by title')).rows).toEqual([
      { title: 'A', source: 'default', watch_count: 0 }, { title: 'C', source: 'search', watch_count: 0 }, { title: 'E', source: 'default', watch_count: 0 }]);
    expect((await p.query<any>('select a.source, a.title, a.saved, a.read, f.title as feed from articles a join feeds f on f.id = a.feed_id')).rows)
      .toEqual([{ source: '', title: 'Ars Technica', saved: false, read: false, feed: 'Ars Technica' }]);
  });

  it('starts at Customize with none of the owner\'s teams or watch words', async () => {
    const { settings } = await settingsOf(await joinAs());
    expect(settings).toMatchObject({ setupDone: false, watchWords: [], teams: [] });
    expect((await settingsOf(owner)).settings.setupDone).toBe(true);
  });

  it('uses the owner\'s keys without showing them or letting anyone change them', async () => {
    await call(deps, 'PUT', '/api/settings', { secrets: { youtubeKey: 'AIzaSECRETKEY' } }, owner);
    const sam = await joinAs();
    const bundle = await settingsOf(sam);
    expect(bundle.has.youtubeKey).toBe(true);
    expect(JSON.stringify(bundle)).not.toContain('AIzaSECRETKEY');
    expect((await call(deps, 'PUT', '/api/settings', { secrets: { youtubeKey: 'x' } }, sam)).status).toBe(403);
    expect((await kvGet<any>(db, 'secrets')).youtubeKey).toBe('AIzaSECRETKEY');
  });

  it('keeps the people pages to the owner', async () => {
    const sam = await joinAs();
    for (const [method, path] of [['GET', '/api/people'], ['POST', '/api/people/invite'], ['DELETE', '/api/people?id=x'], ['DELETE', '/api/people/invite?id=x'], ['POST', '/api/test-key']]) {
      expect((await call(deps, method, path, method === 'POST' ? { name: 'Eve' } : undefined, sam)).status).toBe(403);
      expect((await call(deps, method, path, method === 'POST' ? { name: 'Eve' } : undefined)).status).toBe(401);
    }
  });

  it('removes a person completely, and only them', async () => {
    const sam = await joinAs('Sam');
    const alex = await joinAs('Alex');
    const id = await idOf('Sam');
    expect((await call(deps, 'DELETE', `/api/people?id=${id}`, undefined, owner)).status).toBe(200);
    expect((await call(deps, 'GET', '/api/settings', undefined, sam)).status).toBe(401);
    expect((await call(deps, 'GET', '/api/settings', undefined, alex)).status).toBe(200);
    expect((await call(deps, 'GET', '/api/settings', undefined, owner)).status).toBe(200);
    expect((await db.query('select 1 from pg_namespace where nspname = $1', [id])).rows).toEqual([]);
    expect((await call(deps, 'DELETE', '/api/people?id=public', undefined, owner)).status).toBe(404);
  });

  it('refuses an id that is not one of its own', () => {
    expect(() => personDb(db, 'public"; drop table kv; --')).toThrow();
  });

  it('leaves the connection clean after a failed query', async () => {
    await joinAs();
    const p = personDb(db, await idOf('Sam'));
    await expect(p.query('select nonsense from nowhere')).rejects.toThrow();
    await ensurePerson(db, await idOf('Sam'));
    for (let i = 0; i < 4; i++) expect((await db.query<any>('show search_path')).rows[0].search_path).toContain('public');
  });
});

describe('sharing the daily YouTube searches', () => {
  const quietYouTube = () => fakeFetch([['googleapis.com', () => ({ items: [] })]]);
  const topics = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, keywords: [`t${i}`], queries: [1, 2, 3, 4].map((q) => `t${i} ${q}`), minMinutes: 8 }));

  it('counts everyone together and always leaves the owner a full run', async () => {
    await kvSet(db, 'secrets', { youtubeKey: 'k' });
    await joinAs();
    const p = personDb(db, await idOf('Sam'));
    await saveSettings(p, { topics });
    await saveSettings(db, { topics });
    const run = (d: Db) => runGather(makeDeps(d, { fetch: quietYouTube() }), { force: true, kinds: ['search'] });
    expect((await run(p)).search?.queries).toBe(24);
    expect((await run(p)).search?.queries).toBe(24);
    expect((await run(p)).skipped).toContain('search-limit');
    expect((await run(db)).search?.queries).toBe(24);
    expect(await kvGet(p, 'search:day')).toBeNull();
  });

  it('does not search for shelves that are switched off', async () => {
    await kvSet(db, 'secrets', { youtubeKey: 'k' });
    await saveSettings(db, { topics: topics.slice(0, 2), hiddenTopics: ['t0'] });
    const fetch = quietYouTube();
    await runGather(makeDeps(db, { fetch }), { force: true, kinds: ['search'] });
    const asked = fetch.calls.filter((u) => u.includes('/search')).map((u) => new URL(u).searchParams.get('q')).sort();
    expect(asked).toEqual(['t1 1', 't1 2', 't1 3', 't1 4']);
  });
});

describe('Customize', () => {
  it('drops a switched-off shelf and its videos, and brings them back', async () => {
    await upsertVideos(db, [
      video({ id: vidId(1), channelId: chanId('A'), title: 'NFL film breakdown', categoryId: '17' }),
      video({ id: vidId(2), channelId: chanId('B'), title: 'Homelab build', categoryId: '28' }),
      video({ id: vidId(3), channelId: chanId('C'), title: 'Something else', categoryId: '22' }),
    ], DEFAULT_TOPICS, 'uploads');
    const home = async () => (await call(deps, 'GET', '/api/home', undefined, owner)).body;
    const on = async () => (await home()).tonight.map((p: any) => p.id).sort();
    expect(await on()).toEqual([1, 2, 3].map(vidId));
    await call(deps, 'PUT', '/api/settings', { settings: { hiddenTopics: ['football'] } }, owner);
    expect(await on()).toEqual([2, 3].map(vidId));
    expect((await home()).shelves.map((s: any) => s.id)).not.toContain('football');
    await call(deps, 'PUT', '/api/settings', { settings: { hiddenTopics: [] } }, owner);
    expect(await on()).toEqual([1, 2, 3].map(vidId));
  });

  it('drops a switched-off paper section, from Following too', async () => {
    const feed = fakeFetch([['', () => ({})]]);
    const d = makeDeps(db, { fetch: feed });
    await call(d, 'GET', '/api/feeds', undefined, owner);
    await db.query(`insert into articles (feed_id, url, title, section, published_at) values (1, 'https://a.example/1', 'Homebrew on Xbox', 'scene', $1), (1, 'https://a.example/2', 'New chip', 'tech', $1), (1, 'https://a.example/3', 'Xbox sale', 'xbox', $1)`, [NOW]);
    await saveSettings(db, { hiddenSections: ['scene', 'xbox'] });
    const paper = (await call(d, 'GET', '/api/paper', undefined, owner)).body;
    expect(paper.following).toEqual([]);
    expect(paper.sections.map((s: any) => s.id)).toEqual(['tech']);
    expect((await call(d, 'GET', '/api/games', undefined, owner)).body.news).toEqual([]);
  });

  it('keeps only sensible ids', async () => {
    const r = await call(deps, 'PUT', '/api/settings', { settings: { hiddenTabs: ['live', 'live', 7, '<b>', ''] } }, owner);
    expect(r.body.settings.hiddenTabs).toEqual(['live']);
  });
});
