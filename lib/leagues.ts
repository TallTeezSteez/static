// Plain lists with no server code, so the page and the server can both use them.
import type { SportId } from './types';

/** The sports he can have a tab for, and the ESPN boards each one reads. Soccer is several leagues on one page. */
export const SPORTS: { id: SportId; name: string; leagues: string[] }[] = [
  { id: 'football', name: 'Football', leagues: ['nfl'] },
  { id: 'baseball', name: 'Baseball', leagues: ['mlb'] },
  { id: 'nhl', name: 'NHL', leagues: ['nhl'] },
  { id: 'soccer', name: 'Soccer', leagues: ['usa.1', 'eng.1', 'uefa.champions'] },
  { id: 'basketball', name: 'Basketball', leagues: ['nba'] },
];

/** `path` is where ESPN keeps the league. The ones with `teams` are offered when he picks a favorite team. */
export const LEAGUES: Record<string, { name: string; path: string; sport: SportId; teams: boolean }> = {
  nfl: { name: 'NFL', path: 'football/nfl', sport: 'football', teams: true },
  mlb: { name: 'MLB', path: 'baseball/mlb', sport: 'baseball', teams: true },
  nhl: { name: 'NHL', path: 'hockey/nhl', sport: 'nhl', teams: true },
  nba: { name: 'NBA', path: 'basketball/nba', sport: 'basketball', teams: true },
  'usa.1': { name: 'MLS', path: 'soccer/usa.1', sport: 'soccer', teams: true },
  'eng.1': { name: 'Premier League', path: 'soccer/eng.1', sport: 'soccer', teams: true },
  'uefa.champions': { name: 'Champions League', path: 'soccer/uefa.champions', sport: 'soccer', teams: false },
};
export const isLeague = (id: string): boolean => Object.hasOwn(LEAGUES, id);
export const isSport = (id: unknown): id is SportId => SPORTS.some((s) => s.id === id);
