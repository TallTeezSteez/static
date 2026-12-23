import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db, Deps } from '@/lib/types';
import { kvGet } from '@/lib/db';
import { pruneCatalog, runGather, upsertVideos } from '@/lib/gather';
import { saveSecrets } from '@/lib/settings';
import { DEFAULT_TOPICS } from '@/lib/topics';
import { call, chanId, closeDb, fakeFetch, makeDeps, NOW, signIn, testDb, vidId, video } from './helpers';

const item = (id: string, over: any = {}) => ({
  id,
  snippet: { channelId: over.channelId || chanId('S'), channelTitle: 'Searched Chan', title: over.title || `Result ${id}`, description: over.description || '',
    publishedAt: '2019-01-01T00:00:00Z', categoryId: '28', liveBroadcastContent: over.live || 'none' },
  contentDetails: { duration: over.duration || 'PT25M' }, statistics: { viewCount: '10' }, status: { embeddable: true },
});

describe('searching YouTube', () => {
  let db: Db; let deps: Deps; let cookie: string; let net: ReturnType<typeof fakeFetch>;
  let found: string[]; let details: Record<string, any>;
  beforeEach(async () => {
    db = await testDb();
    found = [vidId(3), vidId(1), vidId(2)];
    details = {};
    net = fakeFetch([
      ['/search?', (url) => ({ items: found.map((videoId) => ({ id: { videoId } })), nextPageToken: url.includes('pageToken') ? undefined : 'PAGE2' })],
      ['/videos?', (url) => ({ items: new URL(url).searchParams.get('id')!.split(',').sort().map((id) => item(id, details[id])) })],
    ]);
    deps = makeDeps(db, { fetch: net });
    cookie = await signIn(deps);
    await saveSecrets(db, { youtubeKey: 'KEY' });
  });
  afterAll(closeDb);

  const search = (qs: string) => call(deps, 'GET', `/api/search?${qs}`, undefined, cookie);
  const event = (body: any) => call(deps, 'POST', '/api/event', body, cookie);
  const searches = () => net.calls.filter((u) => u.includes('/search?')).length;
  const ids = (r: any) => r.body.results.map((p: any) => p.id);
  const pickIds = async () => (await call(deps, 'GET', '/api/picks?n=60', undefined, cookie)).body.picks.map((p: any) => p.id);

  it("returns results in YouTube's order, whatever their age, views or blocked words", async () => {
    details[vidId(1)] = { title: 'Fortnite prank' };
    const r = await search('q=canal');
    expect(ids(r)).toEqual([vidId(3), vidId(1), vidId(2)]);
    expect(r.body.next).toBe('PAGE2');
    expect(r.body.results[0]).toMatchObject({ isNew: false, reason: '', durationS: 1500 });
    expect(net.calls[0]).not.toContain('videoEmbeddable');
  });

  it('needs a sign-in, a key and some words', async () => {
    expect((await call(deps, 'GET', '/api/search?q=x')).status).toBe(401);
    expect((await search('q=%20')).status).toBe(400);
    await saveSecrets(db, { youtubeKey: '' });
    expect((await search('q=x')).status).toBe(400);
    expect(net.calls).toHaveLength(0);
  });

  it('answers a repeated search without spending another, and counts the ones it spends', async () => {
    await search('q=Panama%20Canal');
    expect(ids(await search('q=panama%20%20canal'))).toHaveLength(3);
    expect(searches()).toBe(1);
    await search('q=panama%20canal&page=PAGE2');
    expect(searches()).toBe(2);
    expect(await kvGet(db, 'search:day')).toMatchObject({ n: 2 });
  });

  it('passes the sort and upload date on to YouTube, and keeps each combination apart', async () => {
    const asked = () => new URL(net.calls.filter((u) => u.includes('/search?')).at(-1)!).searchParams;
    await search('q=x');
    expect([asked().get('order'), asked().get('publishedAfter')]).toEqual(['relevance', null]);
    await search('q=x&sort=viewCount&when=week');
    expect([asked().get('order'), asked().get('publishedAfter')]).toEqual(['viewCount', '2026-11-08T20:00:00.000Z']);
    await search('q=x&sort=viewCount&when=week');
    expect(searches()).toBe(2);
    await search('q=x&sort=bogus&when=toString'); // unknown filters are the plain search, already answered
    expect(searches()).toBe(2);
  });

  it('asks for the same stretch of time on page two, and forgets newest-first sooner', async () => {
    const at = (ms: number) => { deps.now = () => new Date(NOW.getTime() + ms); };
    await search('q=x&sort=date&when=today');
    at(10 * 60_000);
    await search('q=x&sort=date&when=today&page=PAGE2');
    const after = net.calls.filter((u) => u.includes('/search?')).map((u) => new URL(u).searchParams.get('publishedAfter'));
    expect(after).toEqual(['2026-11-14T20:00:00.000Z', '2026-11-14T20:00:00.000Z']);
    at(2 * 3600_000);
    await search('q=x&sort=date&when=today');
    expect(searches()).toBe(3);
  });

  it('leaves out tagged Shorts, keeps short clips and marks live streams', async () => {
    details[vidId(1)] = { duration: 'PT40S', description: 'wow #shorts' };
    details[vidId(2)] = { duration: 'PT40S' };
    details[vidId(3)] = { duration: 'P0D', live: 'live' };
    const r = await search('q=x');
    expect(ids(r)).toEqual([vidId(3), vidId(2)]);
    expect(r.body.results[0].live).toBe('live');
    expect(r.body.results[1].live).toBeUndefined();
  });

  it('says so when the day is used up, and tells the gather to stop trying', async () => {
    deps.fetch = fakeFetch([['/search?', () => new Response(JSON.stringify({ error: { message: 'Quota exceeded for quota metric' } }), { status: 429 })]]);
    const r = await search('q=x');
    expect(r.status).toBe(429);
    expect(r.body.error).toMatch(/used up/);
    expect((await runGather(deps, { force: true, kinds: ['search'] })).skipped).toContain('search-limit');
  });

  it('keeps searched videos out of the picks until a gather finds them too', async () => {
    await search('q=x');
    expect(await pickIds()).toEqual([]);
    expect((await call(deps, 'GET', '/api/home', undefined, cookie)).body.counts.catalog).toBe(0);
    await upsertVideos(db, [video({ id: vidId(1) })], DEFAULT_TOPICS, 'uploads');
    expect(await pickIds()).toEqual([vidId(1)]);
    await search('q=y'); // finding it again must not take it back out
    expect(await pickIds()).toEqual([vidId(1)]);
  });

  it('works with Watch Later, thumbs, hiding and finishing', async () => {
    details[vidId(2)] = { channelId: chanId('T') };
    await search('q=x');
    await event({ type: 'later', videoId: vidId(1) });
    await event({ type: 'up', videoId: vidId(1) });
    await event({ type: 'seen', videoId: vidId(3) });
    await event({ type: 'hide_channel', channelId: chanId('T') });
    const lib = (await call(deps, 'GET', '/api/library', undefined, cookie)).body;
    expect(lib.later.map((p: any) => p.id)).toEqual([vidId(1)]);
    expect(lib.recent.map((p: any) => p.id)).toEqual([vidId(3)]);
    expect(lib.hiddenChannels).toEqual([{ id: chanId('T'), title: 'Searched Chan' }]);
    expect((await db.query('select rating, watch_count from channels where id = $1', [chanId('S')])).rows[0]).toEqual({ rating: 1, watch_count: 1 });
    expect((await search('q=x')).body.results[0].reason).toBe('You watched this');
  });

  it('clears out old results nobody touched and keeps the rest', async () => {
    await search('q=x');
    await event({ type: 'later', videoId: vidId(1) });
    await event({ type: 'seen', videoId: vidId(2) });
    await db.query(`update videos set fetched_at = $1`, [new Date(NOW.getTime() - 3 * 86400_000)]);
    await pruneCatalog(db, NOW);
    expect((await db.query<any>('select id from videos order by id')).rows.map((x) => x.id)).toEqual([vidId(1), vidId(2)]);
  });
});

describe('the live half of a search', () => {
  let db: Db; let deps: Deps; let cookie: string; let net: ReturnType<typeof fakeFetch>;
  const chan = (login: string, over: any = {}) => ({ broadcaster_login: login, display_name: login, game_name: 'Chess', thumbnail_url: `https://t/${login}.png`, ...over });
  const stream = (login: string, viewers: number, over: any = {}) => ({ user_login: login, user_name: login, title: 'hello', game_name: 'Just Chatting', viewer_count: viewers, started_at: '2026-11-15T19:00:00Z', thumbnail_url: 'https://t/{width}x{height}.jpg', ...over });
  let on: any[]; let twitchDown: boolean;
  beforeEach(async () => {
    db = await testDb();
    on = [stream('shroud', 50), stream('shroudfan', 900), stream('random', 5000)];
    twitchDown = false;
    net = fakeFetch([
      ['oauth2/token', () => ({ access_token: 'T', expires_in: 3600 })],
      ['search/channels', () => (twitchDown ? new Response('no', { status: 500 }) : { data: [chan('shroudfan'), chan('shroud'), chan('random'), chan('shroud_clips')] })],
      ['search/categories', () => ({ data: [{ id: '7', name: 'Valorant' }, { id: '8', name: 'Valorant Mobile' }] })],
      ['game_id=7', () => ({ data: [stream('tenz', 3000, { game_name: 'Valorant' })] })],
      ['helix/users', () => ({ data: [{ login: 'tenz', profile_image_url: 'tenz.png' }] })],
      ['helix/streams', (url) => { const asked = new URL(url).searchParams.getAll('user_login'); return { data: on.filter((s) => asked.includes(s.user_login)) }; }],
    ]);
    deps = makeDeps(db, { fetch: net });
    cookie = await signIn(deps);
    await saveSecrets(db, { twitchId: 'id', twitchSecret: 'secret' });
  });
  afterAll(closeDb);
  const find = async (q: string) => (await call(deps, 'GET', `/api/search/live?q=${encodeURIComponent(q)}`, undefined, cookie)).body;

  it('puts the exact name first, then viewers, and leaves out loose matches', async () => {
    const r = await find('Shroud');
    expect(r.live.map((i: any) => i.id)).toEqual(['shroud', 'shroudfan']);
    expect(r.live[0]).toMatchObject({ platform: 'twitch', viewers: 50, followed: false, thumb: 'https://t/440x248.jpg', face: 'https://t/shroud.png' });
    expect(r.channels.map((c: any) => [c.login, c.live])).toEqual([['shroud', true], ['shroudfan', true], ['shroud_clips', false]]);
    expect(net.calls.some((u) => u.includes('googleapis'))).toBe(false);
  });

  it('puts his own live channels ahead of everyone, once each', async () => {
    await call(deps, 'POST', '/api/twitch/channels', { login: 'shroudfan' }, cookie);
    const r = await find('shroud');
    expect(r.live.map((i: any) => [i.id, i.followed])).toEqual([['shroudfan', true], ['shroud', false]]);
    expect(r.channels.find((c: any) => c.login === 'shroudfan').followed).toBe(true);
  });

  it("shows a game's biggest streams when the search is that game", async () => {
    expect((await find('valorant')).live.map((i: any) => [i.id, i.face])).toEqual([['tenz', 'tenz.png']]);
  });

  it('keeps going when Twitch is down or not set up', async () => {
    twitchDown = true;
    expect(await find('shroud')).toEqual({ live: [], channels: [], notes: ['twitch-unavailable'] });
    await saveSecrets(db, { twitchId: '', twitchSecret: '' });
    expect((await find('shroud')).notes).toEqual(['twitch-not-set-up']);
    expect((await call(deps, 'GET', '/api/search/live?q=x')).status).toBe(401);
  });
});
