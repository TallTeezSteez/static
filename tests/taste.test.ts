import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db, Deps } from '@/lib/types';
import { MAX_SEARCHES_PER_DAY, searchPlan, upsertVideos } from '@/lib/gather';
import { mergeSettings, DEFAULT_SETTINGS, saveSecrets, saveSettings } from '@/lib/settings';
import { scoreVideo, type Candidate } from '@/lib/score';
import { EXTRA_SHELVES, cleanTaste, type Tuning } from '@/lib/taste';
import { DEFAULT_TOPICS } from '@/lib/topics';
import { call, chanId, closeDb, fakeFetch, makeDeps, NOW, signIn, testDb, vidId, video } from './helpers';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400_000).toISOString();
const cand = (over: Partial<Candidate> = {}): Candidate => ({
  id: 'a', title: 't', channelId: chanId('A'), channelTitle: 'A', durationS: 1500, publishedAt: daysAgo(1), views: 10_000, thumb: '', embeddable: true,
  topics: [], subscribed: false, watchCount: 0, recentCount: 0, rating: 0, shown: 0, vote: 0, progressS: 0, later: false, ...over,
});
const tuned = (over: Partial<Tuning> = {}): Tuning => ({ love: new Map(), length: 'any', age: 'any', lean: new Map(), ...over });
const score = (c: Candidate, t?: Tuning) => scoreVideo(c, NOW, t).score;
const cooking = EXTRA_SHELVES.find((t) => t.id === 'cooking')!;

describe('what the answers do to a score', () => {
  it('changes nothing for someone who has not answered anything', () => {
    for (const c of [cand(), cand({ durationS: 200, topics: ['ai'] }), cand({ publishedAt: daysAgo(40), subscribed: true })]) expect(score(c, tuned())).toBe(score(c));
  });
  it('lifts a loved topic and says so', () => {
    const t = tuned({ love: new Map([['ai', 'AI']]) });
    expect(score(cand({ topics: ['ai'] }), t)).toBeGreaterThan(score(cand({ topics: ['tech'] }), t));
    expect(scoreVideo(cand({ topics: ['ai'], views: 5_000_000 }), NOW, t).reason).toBe('New to you · you love AI');
  });
  it('prefers the length that was picked', () => {
    const short = cand({ durationS: 900 }); const long = cand({ durationS: 5400 });
    expect(score(short, tuned({ length: 'short' }))).toBeGreaterThan(score(long, tuned({ length: 'short' })));
    expect(score(long, tuned({ length: 'long' }))).toBeGreaterThan(score(short, tuned({ length: 'long' })));
  });
  it('punishes age more for "just came out" and less for "older is fine"', () => {
    const gap = (age: Tuning['age']) => score(cand({ views: 0 }), tuned({ age })) - score(cand({ views: 0, publishedAt: daysAgo(15) }), tuned({ age }));
    expect(gap('fresh')).toBeGreaterThan(gap('any'));
    expect(gap('any')).toBeGreaterThan(gap('older'));
  });
});

describe('the answer sheet', () => {
  it('forces junk into something safe and keeps real answers', () => {
    expect(cleanTaste({ love: ['ai', 'ai', 5, 'x; drop'], length: 'huge', age: 'fresh', at: 'nope' })).toEqual({ love: ['ai'], length: 'any', age: 'fresh', at: '' });
    expect(mergeSettings(DEFAULT_SETTINGS, { taste: 'junk' }).taste).toEqual(DEFAULT_SETTINGS.taste);
  });
  it('has room for every topic the quiz can add', () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { topics: [...DEFAULT_TOPICS, ...EXTRA_SHELVES] }).topics).toHaveLength(DEFAULT_TOPICS.length + EXTRA_SHELVES.length);
  });
});

describe('searches', () => {
  it('searches a loved topic every day, never twice the same, within the day', () => {
    const topics = [...DEFAULT_TOPICS, ...EXTRA_SHELVES];
    for (let d = 0; d < 12; d++) {
      const plan = searchPlan(topics, new Date(NOW.getTime() + d * 86400_000), ['truecrime', 'cooking']);
      expect(plan).toHaveLength(MAX_SEARCHES_PER_DAY);
      expect(new Set(plan.map((p) => `${p.topic.id} ${p.q}`)).size).toBe(plan.length);
      expect(plan.map((p) => p.topic.id)).toEqual(expect.arrayContaining(['truecrime', 'cooking']));
    }
  });
  it('leaves half the day for the rest when everything is loved', () => {
    const topics = [...DEFAULT_TOPICS, ...EXTRA_SHELVES];
    expect(searchPlan(topics, NOW, topics.map((t) => t.id))).toHaveLength(MAX_SEARCHES_PER_DAY);
  });
});

describe('with a catalog', () => {
  let db: Db; let deps: Deps; let cookie: string;
  beforeEach(async () => { db = await testDb(); deps = makeDeps(db); cookie = await signIn(deps); });
  afterAll(closeDb);
  const seed = (titles: string[]) => upsertVideos(db, titles.map((title, i) =>
    video({ id: vidId(i), channelId: chanId(LETTERS[i % 26]), channelTitle: `Chan ${LETTERS[i % 26]}`, title })), DEFAULT_TOPICS, 'uploads');

  it('fills the wall with more of a loved topic', async () => {
    await seed(Array.from({ length: 26 }, (_, i) => (i % 2 ? `Cold case number ${i}` : `HVAC install number ${i}`)));
    const crime = async () => (await call(deps, 'GET', '/api/picks?n=13', undefined, cookie)).body.picks.filter((p: any) => p.topics.includes('truecrime')).length;
    await saveSettings(db, { taste: { love: ['shoptalk'] } });
    const less = await crime();
    await db.query('delete from vstate');
    await saveSettings(db, { taste: { love: ['truecrime'] } });
    expect(await crime()).toBeGreaterThan(less);
  });

  it('asks about videos without counting them as shown, and not about ones with a thumb', async () => {
    await seed(Array.from({ length: 6 }, (_, i) => `Plain video ${i}`));
    await call(deps, 'POST', '/api/event', { type: 'up', videoId: vidId(0) }, cookie);
    const r = await call(deps, 'GET', '/api/quiz', undefined, cookie);
    expect(r.body.picks.map((p: any) => p.id).sort()).toEqual([1, 2, 3, 4, 5].map(vidId));
    expect((await db.query('select * from vstate where shown > 0')).rows).toHaveLength(0);
  });

  it('learns from thumbs on a topic, across channels', async () => {
    await seed(['Cold case one', 'Cold case two', 'Cold case three', 'Cold case four', 'HVAC install one', 'HVAC install two', 'HVAC install three', 'HVAC install four']);
    for (const i of [0, 1, 2]) await call(deps, 'POST', '/api/event', { type: 'up', videoId: vidId(i) }, cookie);
    for (const i of [4, 5, 6]) await call(deps, 'POST', '/api/event', { type: 'down', videoId: vidId(i) }, cookie);
    const { loadTuning } = await import('@/lib/taste');
    const { lean } = await loadTuning(db, DEFAULT_SETTINGS);
    expect(lean.get('truecrime')).toBeGreaterThan(0);
    expect(lean.get('shoptalk')).toBeLessThan(0);
  });

  it('files a new topic from the catalog at once, searches for it, and keeps a ruled-out one off the wall', async () => {
    await seed(['Smoked brisket recipe', 'Standup special', 'Plain video']);
    await saveSecrets(db, { youtubeKey: 'k' });
    const comedy = EXTRA_SHELVES.find((t) => t.id === 'comedy')!;
    await saveSettings(db, { topics: [...DEFAULT_TOPICS, cooking, comedy], hiddenTopics: ['comedy'], taste: { love: ['cooking'] } });
    const net = fakeFetch([['/search', () => ({ items: [] })]]);
    const r = await call({ ...deps, fetch: net }, 'POST', '/api/refresh', { shelves: ['cooking', 'comedy'] }, cookie);
    expect(r.body.gather.search.queries).toBe(cooking.queries.length); // none spent on the one ruled out
    const ids = (await call(deps, 'GET', '/api/picks?shelf=cooking', undefined, cookie)).body.picks.map((p: any) => p.id);
    expect(ids).toEqual([vidId(0)]);
    expect((await call(deps, 'GET', '/api/picks', undefined, cookie)).body.picks.map((p: any) => p.id)).not.toContain(vidId(1));
  });
});
