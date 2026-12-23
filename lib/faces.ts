import type { Deps } from './types';
import { kvGet, kvSet } from './db';
import { twitchFaces } from './twitch';
import type { YouTube } from './youtube';

type Saved = Record<string, { url: string; at: string }>;
export type FaceKey = `youtube:${string}` | `twitch:${string}`; // a YouTube channel id or a Twitch login

const KEY = 'live:faces';
const FRESH_MS = 7 * 86400_000; // people rarely change their picture
const KEEP_MS = 30 * 86400_000; // then forgotten, so passing searches don't pile up

/** Profile pictures for these channels. Each is looked up once a week. A failed lookup just means no picture this time. */
export async function getFaces(deps: Deps, yt: YouTube | null, keys: FaceKey[]): Promise<Record<string, string>> {
  const saved = (await kvGet<Saved>(deps.db, KEY)) || {};
  const now = deps.now();
  const due = [...new Set(keys)].filter((k) => !saved[k] || now.getTime() - Date.parse(saved[k].at) > FRESH_MS);
  const ids = (platform: string) => due.filter((k) => k.startsWith(`${platform}:`)).map((k) => k.slice(platform.length + 1));
  const lookUp = async (platform: string, find: (wanted: string[]) => Promise<Record<string, string>>) => {
    const wanted = ids(platform);
    if (!wanted.length) return false;
    try {
      const found = await find(wanted);
      // someone with no answer is noted too, so they aren't asked about every few minutes
      for (const id of wanted) saved[`${platform}:${id}`] = { url: found[id] || saved[`${platform}:${id}`]?.url || '', at: now.toISOString() };
      return true;
    } catch { return false; }
  };
  const changed = await Promise.all([lookUp('twitch', (w) => twitchFaces(deps, w)), yt ? lookUp('youtube', (w) => yt.channelFaces(w)) : false]);
  if (changed.some(Boolean)) {
    const kept = Object.entries(saved).filter(([, f]) => now.getTime() - Date.parse(f.at) < KEEP_MS);
    await kvSet(deps.db, KEY, Object.fromEntries(kept));
  }
  return Object.fromEntries(keys.map((k) => [k, saved[k]?.url || '']));
}
