import type { Deps, SportId } from './types';
import { kvGet, kvSet } from './db';
import { LEAGUES, SPORTS } from './leagues';

export type Side = { abbr: string; name: string; score: number; logo: string; record: string };
export type Game = {
  id: string;
  state: 'pre' | 'in' | 'post';
  detail: string; // "Q3 4:12", "Final", "Sun 2:25 PM"
  clock: string;
  period: number;
  start: string;
  timeSet: boolean; // false while the league has only settled on the day
  home: Side;
  away: Side;
  possession: 'home' | 'away' | null;
  redZone: boolean;
  downDistance: string;
  lastPlay: string;
  broadcast: string;
  url: string; // ESPN's page for the game
  league: string; // "NFL", "Premier League"
};

export type Scores = { ok: boolean; games: Game[]; fetchedAt: string; week?: string };

export const ESPN = 'https://site.api.espn.com/apis/site/v2/sports';
const CACHE_MS = 20_000;

const httpsOnly = (v: unknown): string => (typeof v === 'string' && v.startsWith('https://') ? v : '');
/** A scoreboard names one logo; every other ESPN page gives a list of them. */
export const teamLogo = (t: any): string => httpsOnly(t?.logo) || httpsOnly(t?.logos?.[0]?.href);

function side(c: any): Side {
  const t = c?.team || {};
  // the scoreboard says "17"; a team's schedule says { value: 17 }
  const score = Number(c?.score?.value ?? c?.score ?? 0);
  return {
    abbr: String(t.abbreviation || '?'),
    name: String(t.shortDisplayName || t.displayName || t.name || '?'),
    score: Number.isFinite(score) ? score : 0,
    logo: teamLogo(t),
    record: String(c?.records?.[0]?.summary || ''),
  };
}

/** ESPN's list of games, boiled down, in the order it came. Anything that doesn't look like a game is skipped; garbage in gives []. */
export function normalizeGames(json: any, league = ''): Game[] {
  const events = Array.isArray(json?.events) ? json.events : [];
  const games: Game[] = [];
  for (const e of events) {
    const comp = e?.competitions?.[0];
    const competitors = Array.isArray(comp?.competitors) ? comp.competitors : [];
    const home = competitors.find((c: any) => c?.homeAway === 'home');
    const away = competitors.find((c: any) => c?.homeAway === 'away');
    if (!home || !away) continue;
    const status = comp.status || e.status || {};
    const rawState = status?.type?.state;
    const state: Game['state'] = rawState === 'in' || rawState === 'post' ? rawState : 'pre';
    const sit = comp.situation || {};
    const possession = !sit.possession ? null : String(sit.possession) === String(home.team?.id || home.id) ? 'home' : String(sit.possession) === String(away.team?.id || away.id) ? 'away' : null;
    games.push({
      id: String(e.id),
      state,
      detail: String(status?.type?.shortDetail || status?.type?.detail || ''),
      clock: String(status?.displayClock || ''),
      period: Number(status?.period || 0),
      start: String(e.date || comp.date || ''),
      timeSet: comp.timeValid !== false && e.timeValid !== false && !/^TBD$/i.test(String(status?.type?.shortDetail || '')),
      home: side(home),
      away: side(away),
      possession: state === 'in' ? possession : null,
      redZone: state === 'in' && sit.isRedZone === true,
      downDistance: state === 'in' ? String(sit.downDistanceText || sit.shortDownDistanceText || '') : '',
      lastPlay: state === 'in' ? String(sit.lastPlay?.text || '') : '',
      broadcast: String(comp.broadcasts?.[0]?.names?.[0] || comp.broadcasts?.[0]?.media?.shortName || comp.broadcast || ''),
      url: httpsOnly(e.links?.[0]?.href),
      league: LEAGUES[league]?.name || '',
    });
  }
  return games;
}

/** The board's order: red-zone games, then live, upcoming and finished. */
export function boardOrder(games: Game[]): Game[] {
  const order = { in: 0, pre: 1, post: 2 } as const;
  return [...games].sort((a, b) => Number(b.redZone) - Number(a.redZone) || order[a.state] - order[b.state] || a.start.localeCompare(b.start));
}

export async function espn(deps: Deps, path: string): Promise<any> {
  const res = await deps.fetch(`${ESPN}/${path}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`ESPN answered ${res.status}`);
  return res.json();
}

/** One sport's live scores. When ESPN is down or changes shape, the board gets ok=false and an empty list, never an error. */
export async function getScores(deps: Deps, sport: SportId): Promise<Scores> {
  const now = deps.now();
  const key = `scores:${sport}`;
  const cached = await kvGet<Scores>(deps.db, key);
  if (cached && now.getTime() - Date.parse(cached.fetchedAt) < CACHE_MS) return cached;
  const { leagues } = SPORTS.find((s) => s.id === sport)!;
  const boards = await Promise.allSettled(leagues.map(async (league) => {
    const json = await espn(deps, `${LEAGUES[league].path}/scoreboard`);
    if (!Array.isArray(json?.events)) throw new Error('unexpected shape');
    return { games: normalizeGames(json, league), week: json?.week?.number };
  }));
  const good = boards.flatMap((b) => (b.status === 'fulfilled' ? [b.value] : []));
  if (good.length === 0) return { ok: false, games: [], fetchedAt: now.toISOString() }; // not cached: try again on the next poll
  const data: Scores = { ok: true, games: boardOrder(good.flatMap((b) => b.games)), fetchedAt: now.toISOString() };
  if (sport === 'football' && good[0].week) data.week = `Week ${good[0].week}`;
  await kvSet(deps.db, key, data);
  return data;
}
