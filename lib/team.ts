import type { Deps, Pick, Team } from './types';
import { kvGet, kvSet } from './db';
import { countSearch, spendSearches, upsertVideos } from './gather';
import { LEAGUES } from './leagues';
import { bing, dropRepeats, leadWithPhoto, splitOutlet, spreadSources } from './paper';
import { worthKeepingFromSearch } from './quality';
import { parseFeed, toSummary } from './rss';
import { loadResults } from './search';
import { loadSecrets, loadSettings } from './settings';
import { espn, normalizeGames, teamLogo, type Game } from './sports';
import { QuotaError, YouTube } from './youtube';

export type Story = { url: string; title: string; summary: string; image: string; source: string; publishedAt: string | null };

export type TeamPage = {
  team: Team;
  record: string; // "4-9"
  standing: string; // "4th in NFC East"
  live: Game | null;
  next: Game[];
  results: Game[]; // newest first
  scoresOk: boolean;
  news: Story[];
  videos: Pick[];
  videoNote: 'no-key' | 'quota' | 'unavailable' | null;
};

const TEAMS_MS = 7 * 86400_000;
const GAMES_MS = 60_000;
const NEWS_MS = 15 * 60_000;
const VIDEOS_MS = 12 * 3600_000; // a look costs one of YouTube's 100 searches a day, so twice a day per team
const NEWS_DAYS = 7;
const NEWS_MAX = 24;
const VIDEO_DAYS = 10;
const VIDEO_MAX = 12;

type Stamped<T> = { at: string; value: T };

/** The saved copy while it's fresh, else a new one. A failed update hands back the last good copy, or throws when there is none. */
async function cached<T>(deps: Deps, key: string, maxAgeMs: number, make: () => Promise<T>): Promise<T> {
  const now = deps.now();
  const saved = await kvGet<Stamped<T>>(deps.db, key);
  if (saved && now.getTime() - Date.parse(saved.at) < maxAgeMs) return saved.value;
  try {
    const value = await make();
    await kvSet(deps.db, key, { at: now.toISOString(), value } satisfies Stamped<T>);
    return value;
  } catch (e) {
    if (saved) return saved.value;
    throw e;
  }
}

/** Every team in a league, by name. */
export async function listTeams(deps: Deps, league: string): Promise<Team[]> {
  return cached(deps, `teams:${league}`, TEAMS_MS, async () => {
    const json = await espn(deps, `${LEAGUES[league].path}/teams?limit=100`);
    const rows: any[] = Array.isArray(json?.sports?.[0]?.leagues?.[0]?.teams) ? json.sports[0].leagues[0].teams : [];
    const teams = rows.map((r) => r?.team).filter((t) => t?.id && t.displayName && t.isActive !== false && t.isAllStar !== true)
      .map((t): Team => ({ league, id: String(t.id), name: String(t.displayName), short: String(t.shortDisplayName || t.displayName), logo: teamLogo(t) }));
    if (teams.length === 0) throw new Error('no teams came back');
    return teams.sort((a, b) => a.name.localeCompare(b.name));
  });
}

type Season = { record: string; standing: string; games: Game[] };

async function loadSeason(deps: Deps, team: Team): Promise<Season> {
  return cached(deps, `team:games:${team.league}:${team.id}`, GAMES_MS, async () => {
    const { path, sport } = LEAGUES[team.league];
    const base = `${path}/teams/${team.id}`;
    // A soccer schedule is only the games already played; the ones to come are asked for separately.
    const [info, ...schedules] = await Promise.allSettled([
      espn(deps, base), espn(deps, `${base}/schedule`), ...(sport === 'soccer' ? [espn(deps, `${base}/schedule?fixture=true`)] : []),
    ]);
    const t = info.status === 'fulfilled' ? info.value?.team : null;
    const games = new Map<string, Game>();
    for (const s of schedules) if (s.status === 'fulfilled') for (const g of normalizeGames(s.value, team.league)) games.set(g.id, g);
    // the team's own page carries the current or latest game, and is the fresher of the two while it's being played
    for (const g of normalizeGames({ events: t?.nextEvent }, team.league)) games.set(g.id, g);
    if (!t && games.size === 0) throw new Error('ESPN has nothing for this team');
    const items: any[] = Array.isArray(t?.record?.items) ? t.record.items : [];
    return {
      record: String((items.find((i) => i?.type === 'total') || items[0])?.summary || ''),
      standing: String(t?.standingSummary || ''),
      games: [...games.values()].sort((a, b) => a.start.localeCompare(b.start)),
    };
  });
}

async function feed(deps: Deps, url: string): Promise<string> {
  const res = await deps.fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { 'user-agent': 'Static/1.0 (personal feed reader)', accept: 'application/rss+xml, application/xml, text/xml, */*' },
  });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return res.text();
}

/** ESPN tags a story with every team it touches, so only the ones that name this team are its news. */
function espnStories(json: any, team: Team): Story[] {
  const names = [team.name.toLowerCase(), team.short.toLowerCase()];
  return (Array.isArray(json?.articles) ? json.articles : []).flatMap((a: any): Story[] => {
    const title = toSummary(String(a?.headline || ''));
    const url = String(a?.links?.web?.href || '');
    const summary = toSummary(String(a?.description || ''));
    if (!title || !url.startsWith('https://') || !names.some((n) => `${title} ${summary}`.toLowerCase().includes(n))) return [];
    const at = Date.parse(a.published);
    const image = String(a.images?.[0]?.url || '');
    return [{ url, title, summary, image: image.startsWith('https://') ? image : '', source: 'ESPN', publishedAt: Number.isNaN(at) ? null : new Date(at).toISOString() }];
  });
}

/** The last week's stories about one team, from ESPN and two news searches (Bing's come with pictures, Google's with more outlets). */
async function loadNews(deps: Deps, team: Team): Promise<Story[]> {
  return cached(deps, `team:news:${team.league}:${team.id}`, NEWS_MS, async () => {
    const { path, sport } = LEAGUES[team.league];
    // "Arsenal" or "Chicago Fire" alone brings in more than soccer
    const q = `"${team.name}"${sport === 'soccer' ? ' soccer' : ''}`;
    const google = `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:3d`)}&hl=en-US&gl=US&ceid=US:en`;
    const found = await Promise.allSettled([
      espn(deps, `${path}/news?team=${team.id}&limit=30`).then((j) => espnStories(j, team)),
      feed(deps, bing(q)).then((xml) => parseFeed(xml, bing(q)).map((i): Story => ({ url: i.url, title: i.title, summary: i.summary, image: i.image, source: i.source || 'News', publishedAt: i.publishedAt }))),
      feed(deps, google).then((xml) => parseFeed(xml, google).map((i): Story => {
        const split = splitOutlet(i.title);
        return { url: i.url, title: split?.title || i.title, summary: '', image: '', source: split?.outlet || 'News', publishedAt: i.publishedAt };
      })),
    ]);
    if (found.every((f) => f.status === 'rejected')) throw new Error('no news source answered');
    const oldest = deps.now().getTime() - NEWS_DAYS * 86400_000;
    const fresh = found.flatMap((f) => (f.status === 'fulfilled' ? f.value : []))
      .filter((s) => s.publishedAt && Date.parse(s.publishedAt) > oldest)
      .sort((a, b) => b.publishedAt!.localeCompare(a.publishedAt!));
    return leadWithPhoto(spreadSources(dropRepeats(fresh), NEWS_MAX));
  });
}

/**
 * Recent videos about the team, newest first. They are saved the way a typed search is ('lookup'): thumbs, Watch
 * Later and progress work on them, and they stay out of Tonight's picks.
 */
async function loadVideos(deps: Deps, team: Team): Promise<{ videos: Pick[]; note: TeamPage['videoNote'] }> {
  const { db } = deps;
  const { youtubeKey } = await loadSecrets(db);
  if (!youtubeKey) return { videos: [], note: 'no-key' };
  try {
    const ids = await cached(deps, `team:videos:${team.league}:${team.id}`, VIDEOS_MS, async () => {
      const now = deps.now();
      const { topics, blockWords } = await loadSettings(db);
      const yt = new YouTube(youtubeKey, deps.fetch);
      const q = `${team.name} ${LEAGUES[team.league].name}`;
      const found = await yt.search(q, { publishedAfter: new Date(now.getTime() - VIDEO_DAYS * 86400_000), order: 'relevance', max: 40 });
      await countSearch(db, now);
      const videos = (await yt.videoDetails(found)).filter((v) => worthKeepingFromSearch(v, blockWords))
        .sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt))).slice(0, VIDEO_MAX);
      await upsertVideos(db, videos, topics, 'lookup');
      return videos.map((v) => v.id);
    });
    // what he turned down here, and channels he hid, stay gone
    const kept = await db.query<{ id: string }>(
      `select v.id from videos v left join channels c on c.id = v.channel_id left join vstate s on s.video_id = v.id
       where v.id = any($1) and not coalesce(c.hidden, false) and not coalesce(s.skipped, false)`, [ids]);
    const ok = new Set(kept.rows.map((r) => r.id));
    return { videos: await loadResults(deps, ids.filter((id) => ok.has(id))), note: null };
  } catch (e) {
    if (e instanceof QuotaError) { await spendSearches(db, deps.now()); return { videos: [], note: 'quota' }; }
    return { videos: [], note: 'unavailable' };
  }
}

/** Everything on a team's page. Scores, news and videos each fail on their own. */
export async function getTeamPage(deps: Deps, team: Team): Promise<TeamPage> {
  const [season, news, clips] = await Promise.all([
    loadSeason(deps, team).catch((): null => null), loadNews(deps, team).catch((): Story[] => []), loadVideos(deps, team),
  ]);
  const games = season?.games || [];
  const today = deps.now().getTime() - 12 * 3600_000; // a game that was called off stays "to come" forever: leave it out once its day is over
  return {
    team, record: season?.record || '', standing: season?.standing || '', scoresOk: !!season,
    live: games.find((g) => g.state === 'in') || null,
    next: games.filter((g) => g.state === 'pre' && Date.parse(g.start) > today).slice(0, 3),
    results: games.filter((g) => g.state === 'post').reverse().slice(0, 3),
    news, videos: clips.videos, videoNote: clips.note,
  };
}
