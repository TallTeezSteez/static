import type { Deps } from './types';
import { getFaces, type FaceKey } from './faces';
import { getLive, type LiveItem } from './live';
import { listTwitchChannels, searchTwitch, twitchReady, type TwitchStream } from './twitch';
import { loadSecrets } from './settings';

const MAX_LIVE = 12;
const MAX_CHANNELS = 6;

export type FoundChannel = { login: string; name: string; picture: string; game: string; live: boolean; followed: boolean };
/** `live` is who's on right now, his own channels first. `channels` is Twitch channels with that name, on or off. */
export type LiveSearch = { live: (LiveItem & { followed?: boolean })[]; channels: FoundChannel[]; notes: string[] };

const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const squeezed = (s: string) => plain(s).replace(/ /g, '');

/** Twitch matches loosely, down to words in a channel's description. This keeps what a person would call a match. */
export function matches(query: string, name: string, about = ''): boolean {
  const q = plain(query);
  if (!q) return false;
  if (squeezed(name).includes(squeezed(q))) return true;
  const words = new Set(plain(`${name} ${about}`).split(' '));
  return q.split(' ').every((w) => words.has(w));
}

export const twitchItem = (s: TwitchStream): LiveItem => ({
  platform: 'twitch', id: s.login, title: s.title, channel: s.name, viewers: s.viewers, thumb: s.thumb,
  startsAt: s.startedAt || null, url: `https://www.twitch.tv/${s.login}`, game: s.game,
});

/**
 * Who is live for a search: his own YouTube and Twitch channels that match, then the rest of Twitch.
 * None of this uses up YouTube searches. Each half can fail without taking the other down.
 */
export async function searchLive(deps: Deps, query: string): Promise<LiveSearch> {
  const notes: string[] = [];
  const ready = twitchReady(await loadSecrets(deps.db));
  if (!ready) notes.push('twitch-not-set-up');
  const [ours, twitch, saved] = await Promise.all([
    getLive(deps).catch(() => null),
    ready ? searchTwitch(deps, query).catch(() => { notes.push('twitch-unavailable'); return null; }) : null,
    listTwitchChannels(deps.db),
  ]);
  const follows = new Set(saved.map((c) => c.login));

  const mine = [...(ours?.youtube || []), ...(ours?.twitch || [])].filter((i) => matches(query, i.channel, `${i.title} ${i.game || ''}`));
  const have = new Set(mine.filter((i) => i.platform === 'twitch').map((i) => i.id));
  const rest = (twitch?.streams || [])
    .filter((s) => !have.has(s.login) && (s.game === twitch?.category || matches(query, `${s.name} ${s.login}`, `${s.title} ${s.game}`)))
    .map(twitchItem);
  const byViewers = (a: LiveItem, b: LiveItem) => (b.viewers || 0) - (a.viewers || 0);
  const named = (i: LiveItem) => squeezed(i.channel) === squeezed(query) || (i.platform === 'twitch' && i.id === squeezed(query));
  const live = [
    ...mine.map((i) => ({ ...i, followed: true })),
    ...rest.map((i) => ({ ...i, followed: follows.has(i.id) })),
  ].sort((a, b) => Number(b.followed) - Number(a.followed) || Number(named(b)) - Number(named(a)) || byViewers(a, b)).slice(0, MAX_LIVE);
  const pictures = new Map((twitch?.channels || []).map((c) => [c.login, c.picture])); // the search already brought these
  for (const i of live) if (i.platform === 'twitch') i.face ||= pictures.get(i.id);
  const faceless = live.filter((i) => i.platform === 'twitch' && !i.face);
  const faces = await getFaces(deps, null, faceless.map((i): FaceKey => `twitch:${i.id}`));
  for (const i of faceless) i.face = faces[`twitch:${i.id}`];

  const onNow = new Set([...have, ...(twitch?.streams || []).map((s) => s.login)]);
  const exact = (c: { login: string; name: string }) => c.login === squeezed(query) || squeezed(c.name) === squeezed(query);
  const channels = (twitch?.channels || [])
    .filter((c) => matches(query, `${c.name} ${c.login}`))
    .map((c) => ({ ...c, live: onNow.has(c.login), followed: follows.has(c.login) }))
    .sort((a, b) => Number(exact(b)) - Number(exact(a)) || Number(b.followed) - Number(a.followed))
    .slice(0, MAX_CHANNELS);
  return { live, channels, notes };
}
