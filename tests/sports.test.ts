import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db, Deps } from '@/lib/types';
import { DEFAULT_SETTINGS, mergeSettings, saveSecrets, saveSettings } from '@/lib/settings';
import { getScores, normalizeGames } from '@/lib/sports';
import { getTeamPage, listTeams } from '@/lib/team';
import { call, chanId, closeDb, fakeFetch, makeDeps, NOW, signIn, testDb, vidId } from './helpers';

const EAGLES = DEFAULT_SETTINGS.teams[0];
const down = () => new Response('oops', { status: 503 });

/** One game the way a scoreboard has it; `schedule` gives the shape a team's schedule uses instead. */
const event = (id: string, date: string, state: string, home = '0', away = '0', schedule = false) => {
  const side = (homeAway: string, tid: string, name: string, score: string) => ({
    homeAway, team: { id: tid, abbreviation: name.slice(0, 3).toUpperCase(), shortDisplayName: name, ...(schedule ? { logos: [{ href: `https://x/${tid}.png` }] } : { logo: `https://x/${tid}.png` }) },
    ...(schedule ? (state === 'pre' ? {} : { score: { value: Number(score), displayValue: score } }) : { score }),
  });
  return {
    id, date, links: [{ href: `https://www.espn.com/game/${id}` }],
    competitions: [{ timeValid: true, competitors: [side('home', '21', 'Eagles', home), side('away', '6', 'Cowboys', away)],
      status: { type: { state, shortDetail: state === 'post' ? 'Final' : '' } }, broadcasts: schedule ? [{ media: { shortName: 'FOX' } }] : [{ names: ['FOX'] }] }],
  };
};

describe('scores for each sport', () => {
  let db: Db;
  beforeEach(async () => { db = await testDb(); });
  afterAll(closeDb);

  it("reads a schedule's score, logo and channel the same as a scoreboard's", () => {
    const board = normalizeGames({ events: [event('1', '2026-11-15T18:00Z', 'post', '20', '24')] }, 'nfl');
    const schedule = normalizeGames({ events: [event('1', '2026-11-15T18:00Z', 'post', '20', '24', true)] }, 'nfl');
    expect(schedule).toEqual(board);
    expect(board[0]).toMatchObject({ league: 'NFL', broadcast: 'FOX', url: 'https://www.espn.com/game/1', timeSet: true, home: { score: 20, logo: 'https://x/21.png' }, away: { score: 24 } });
    expect(normalizeGames({ events: [event('2', '2026-11-22T18:00Z', 'pre', '', '', true)] }, 'nfl')[0].home.score).toBe(0);
  });

  it('knows when only the day of a game is settled', () => {
    const e = event('1', '2027-02-19T05:00Z', 'pre');
    e.competitions[0].status.type.shortDetail = 'TBD';
    expect(normalizeGames({ events: [e] }, 'mlb')[0].timeSet).toBe(false);
  });

  it('puts the soccer leagues on one board and carries on when one of them fails', async () => {
    const f = fakeFetch([
      ['soccer/usa.1/', () => ({ events: [event('m', '2026-11-15T21:00Z', 'pre')] })],
      ['soccer/eng.1/', () => ({ events: [event('p', '2026-11-15T19:00Z', 'in')] })],
      ['soccer/uefa.champions/', down],
    ]);
    const s = await getScores(makeDeps(db, { fetch: f }), 'soccer');
    expect(s.ok).toBe(true);
    expect(s.games.map((g) => `${g.id} ${g.league}`)).toEqual(['p Premier League', 'm MLS']);
    expect((await getScores(makeDeps(db, { now: () => new Date(NOW.getTime() + 60_000), fetch: fakeFetch([['espn', down]]) }), 'soccer')).ok).toBe(false);
  });

  it('keeps each sport apart and refuses one it does not know', async () => {
    const deps = makeDeps(db, { fetch: fakeFetch([['hockey/nhl', () => ({ events: [event('h', '2026-11-15T21:00Z', 'pre')] })], ['basketball/nba', () => ({ events: [] })]]) });
    const cookie = await signIn(deps);
    expect((await call(deps, 'GET', '/api/scores?sport=nhl', undefined, cookie)).body.games).toHaveLength(1);
    expect((await call(deps, 'GET', '/api/scores?sport=basketball', undefined, cookie)).body).toMatchObject({ ok: true, games: [] });
    expect((await call(deps, 'GET', '/api/scores?sport=curling', undefined, cookie)).status).toBe(400);
  });
});

describe('sports settings', () => {
  it('starts with every sport on and the Eagles, and lets both be emptied', () => {
    expect(DEFAULT_SETTINGS.sports).toEqual(['football', 'baseball', 'nhl', 'soccer', 'basketball']);
    expect(mergeSettings(DEFAULT_SETTINGS, {}).teams.map((t) => t.name)).toEqual(['Philadelphia Eagles']);
    expect(mergeSettings(DEFAULT_SETTINGS, { sports: [], teams: [] })).toMatchObject({ sports: [], teams: [] });
  });

  it('drops made-up sports, bad teams and repeats', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, {
      sports: ['basketball', 'curling', 'football'],
      teams: [EAGLES, EAGLES, { league: 'constructor', id: '1', name: 'X' }, { league: 'nba', id: '../1', name: 'X' }, { league: 'nba', id: '20', name: '76ers', logo: 'javascript:x' }],
    });
    expect(s.sports).toEqual(['football', 'basketball']);
    expect(s.teams).toEqual([EAGLES, { league: 'nba', id: '20', name: '76ers', short: '76ers', logo: '' }]);
  });
});

describe('a team page', () => {
  let db: Db;
  beforeEach(async () => { db = await testDb(); });
  afterAll(closeDb);

  const rss = (items: string) => `<rss><channel><title>n</title>${items}</channel></rss>`;
  const story = (title: string, link: string, date: string, extra = '') => `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate>${extra}</item>`;
  const routes = (over: Record<string, () => unknown> = {}): [string, (url: string) => unknown][] => [
    ['/teams/21/schedule', over.schedule || (() => ({ events: [
      event('old', '2026-11-01T18:00Z', 'post', '10', '7', true), event('last', '2026-11-08T18:00Z', 'post', '20', '24', true),
      event('now', '2026-11-15T18:00Z', 'pre', '', '', true), event('off', '2026-10-01T18:00Z', 'pre', '', '', true), event('soon', '2026-11-22T18:00Z', 'pre', '', '', true),
    ] }))],
    ['/teams/21', over.team || (() => ({ team: { record: { items: [{ type: 'home', summary: '2-5' }, { type: 'total', summary: '4-9' }] }, standingSummary: '4th in NFC East', nextEvent: [event('now', '2026-11-15T18:00Z', 'in', '14', '3', true)] } }))],
    ['nfl/news', over.espn || (() => ({ articles: [
      { headline: 'Eagles sign a kicker', description: 'd', published: '2026-11-15T10:00:00Z', images: [{ url: 'https://img/1.jpg' }], links: { web: { href: 'https://espn.com/1' } } },
      { headline: 'Week 11 odds for every game', description: 'Lines', published: '2026-11-15T11:00:00Z', links: { web: { href: 'https://espn.com/2' } } },
    ] }))],
    ['bing.com', over.bing || (() => rss(story('Hurts is back at practice', 'https://a.com/1', 'Sun, 15 Nov 2026 12:00:00 GMT') + story('Seahawks vs Eagles preview', 'https://a.com/2', 'Mon, 18 Dec 2023 11:15:00 GMT')))],
    ['news.google.com', over.google || (() => rss(story('Hurts is back at practice - The Inquirer', 'https://news.google.com/x', 'Sun, 15 Nov 2026 11:00:00 GMT')))],
    ['/search?', over.search || (() => ({ items: [{ id: { videoId: vidId(1) } }, { id: { videoId: vidId(2) } }, { id: { videoId: vidId(3) } }] }))],
    ['/videos?', () => ({ items: [[1, 'Eagles film room', 'PT12M', 13], [2, 'Eagles clip', 'PT40S', 14], [3, 'Eagles postgame', 'PT9M', 14]].map(([n, title, duration, day]) => ({
      id: vidId(n as number), snippet: { channelId: chanId('E'), channelTitle: 'Birds', title, publishedAt: `2026-11-${day}T00:00:00Z` }, contentDetails: { duration }, statistics: { viewCount: '90000' }, status: { embeddable: true },
    })) })],
  ];
  const at = (deps: Deps, mins: number): Deps => ({ ...deps, now: () => new Date(NOW.getTime() + mins * 60_000) });

  it('shows the record, the game being played, what is next and the last results', async () => {
    const p = await getTeamPage(makeDeps(db, { fetch: fakeFetch(routes()) }), EAGLES);
    expect(p).toMatchObject({ record: '4-9', standing: '4th in NFC East', scoresOk: true, live: { id: 'now', home: { score: 14 } } });
    expect(p.next.map((g) => g.id)).toEqual(['soon']); // the called-off October game stays out
    expect(p.results.map((g) => g.id)).toEqual(['last', 'old']);
  });

  it('gathers a week of news about the team only, each story once, led by one with a picture', async () => {
    const p = await getTeamPage(makeDeps(db, { fetch: fakeFetch(routes()) }), EAGLES);
    expect(p.news.map((s) => s.title)).toEqual(['Eagles sign a kicker', 'Hurts is back at practice']);
    expect(p.news[0]).toMatchObject({ source: 'ESPN', image: 'https://img/1.jpg' });
  });

  it('lists videos newest first with no Shorts, spends one search per half day, and leaves the picks alone', async () => {
    await saveSecrets(db, { youtubeKey: 'KEY' });
    const f = fakeFetch(routes());
    const deps = makeDeps(db, { fetch: f });
    const cookie = await signIn(deps);
    expect((await getTeamPage(deps, EAGLES)).videos.map((v) => v.id)).toEqual([vidId(3), vidId(1)]);
    await getTeamPage(at(deps, 11 * 60), EAGLES);
    expect(f.calls.filter((u) => u.includes('youtube/v3/search?'))).toHaveLength(1);
    expect((await call(deps, 'GET', '/api/picks?n=20', undefined, cookie)).body.picks).toEqual([]);
    await call(deps, 'POST', '/api/event', { type: 'down', videoId: vidId(3) }, cookie);
    expect((await getTeamPage(deps, EAGLES)).videos.map((v) => v.id)).toEqual([vidId(1)]);
  });

  it('says what is missing without a key or when the free searches are gone', async () => {
    const quota = () => new Response(JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 });
    const deps = makeDeps(db, { fetch: fakeFetch(routes({ search: quota })) });
    expect((await getTeamPage(deps, EAGLES)).videoNote).toBe('no-key');
    await saveSecrets(db, { youtubeKey: 'KEY' });
    const p = await getTeamPage(deps, EAGLES);
    expect(p).toMatchObject({ videoNote: 'quota', videos: [], scoresOk: true });
    expect(p.news.length).toBeGreaterThan(0);
  });

  it('keeps the last good page when everything goes down, and still answers with nothing saved', async () => {
    const dead = fakeFetch([['', down]]);
    expect(await getTeamPage(makeDeps(db, { fetch: dead }), EAGLES)).toMatchObject({ scoresOk: false, news: [], next: [], live: null });
    const good = makeDeps(db, { fetch: fakeFetch(routes()) });
    await getTeamPage(good, EAGLES);
    const later = await getTeamPage(at({ ...good, fetch: dead }, 120), EAGLES);
    expect(later).toMatchObject({ record: '4-9', scoresOk: true });
    expect(later.news).toHaveLength(2);
  });

  it('only opens for a team that is his', async () => {
    const deps = makeDeps(db, { fetch: fakeFetch(routes()) });
    const cookie = await signIn(deps);
    expect((await call(deps, 'GET', '/api/team?league=nfl&id=21', undefined, cookie)).body.team.name).toBe('Philadelphia Eagles');
    await saveSettings(db, { teams: [] });
    expect((await call(deps, 'GET', '/api/team?league=nfl&id=21', undefined, cookie)).status).toBe(404);
  });

  it('asks for a soccer team\'s coming games separately', async () => {
    const f = fakeFetch([['schedule?fixture=true', () => ({ events: [event('next', '2026-11-20T15:00Z', 'pre', '', '', true)] })], ['/schedule', () => ({ events: [event('done', '2026-11-10T15:00Z', 'post', '1', '0', true)] })], ['', down]]);
    const p = await getTeamPage(makeDeps(db, { fetch: f }), { league: 'eng.1', id: '359', name: 'Arsenal', short: 'Arsenal', logo: '' });
    expect(p.next.map((g) => g.id)).toEqual(['next']);
    expect(p.results.map((g) => g.id)).toEqual(['done']);
  });

  it('lists a league\'s teams for the picker, by name, without all-star squads', async () => {
    const team = (id: string, displayName: string, extra = {}) => ({ team: { id, displayName, shortDisplayName: displayName, logos: [{ href: 'https://x/l.png' }], ...extra } });
    const f = fakeFetch([['nfl/teams', () => ({ sports: [{ leagues: [{ teams: [team('21', 'Philadelphia Eagles'), team('22', 'Arizona Cardinals'), team('31', 'AFC', { isAllStar: true })] }] }] })]]);
    expect((await listTeams(makeDeps(db, { fetch: f }), 'nfl')).map((t) => t.name)).toEqual(['Arizona Cardinals', 'Philadelphia Eagles']);
  });
});
