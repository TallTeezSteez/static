'use client';
// What's on Watch Later, Favorites and the playlists, kept in one place so every Save button and the Library agree.
import { useEffect, useSyncExternalStore } from 'react';
import { api, get, post, sendEvent, type Pick, type VideoList } from './api';

type State = {
  lists: VideoList[] | null; // null until they arrive; Favorites is always first
  later: Record<string, boolean>; // Watch Later changes made since the page opened; anything not here is as the server said
  version: number; // goes up once a change is saved, so the Library knows to look again
};
const EMPTY: State = { lists: null, later: {}, version: 0 };
let state = EMPTY;
let loading = false;
const listeners = new Set<() => void>();

function set(next: Partial<State>): void {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** Something saved has changed on the server: the Library should look again. */
export const saved = () => set({ version: state.version + 1 });

async function load(): Promise<void> {
  if (loading) return;
  loading = true;
  try { set({ lists: (await get<{ lists: VideoList[] }>('/api/lists')).lists }); }
  catch { /* the next Save button to appear asks again */ }
  loading = false;
}

if (typeof window !== 'undefined') {
  window.addEventListener('static:signed-out', () => set(EMPTY)); // the next person to sign in has their own
  // watched or turned down: the server takes it off Watch Later
  window.addEventListener('static:gone', (e) => {
    const { id, channelId } = (e as CustomEvent).detail as { id: string; channelId?: string };
    if (!channelId) set({ later: { ...state.later, [id]: false } });
  });
}

export function useSaved(): State {
  const s = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  const missing = s.lists === null;
  useEffect(() => { if (missing) load(); }, [missing]);
  return s;
}

export const isLater = (s: State, pick: Pick) => s.later[pick.id] ?? pick.later;

export function setLater(pick: Pick, on: boolean): void {
  set({ later: { ...state.later, [pick.id]: on } });
  sendEvent({ type: on ? 'later' : 'unlater', videoId: pick.id }).then(saved);
}

/** Shows the change right away. If the server says no, the lists go back to what it has and the reason is thrown. */
export async function setOnList(listId: string, videoId: string, on: boolean): Promise<void> {
  const change = (ids: string[]) => (!on ? ids.filter((v) => v !== videoId) : ids.includes(videoId) ? ids : [...ids, videoId]);
  set({ lists: state.lists?.map((l) => (l.id === listId ? { ...l, ids: change(l.ids) } : l)) ?? null });
  try { await api('PUT', '/api/lists', { id: listId, videoId, on }); }
  catch (e) { await load(); throw e; }
  saved();
}

export async function newList(name: string): Promise<VideoList> {
  const list = await post<VideoList>('/api/lists', { name });
  if (state.lists) set({ lists: [...state.lists, list] });
  saved();
  return list;
}

export async function renameList(id: string, name: string): Promise<void> {
  const r = await api<{ name: string }>('PUT', '/api/lists', { id, name });
  set({ lists: state.lists?.map((l) => (l.id === id ? { ...l, name: r.name } : l)) ?? null });
  saved();
}

export async function deleteList(id: string): Promise<void> {
  await api('DELETE', `/api/lists?id=${id}`);
  set({ lists: state.lists?.filter((l) => l.id !== id) ?? null });
  saved();
}

export async function swapOnList(id: string, videoId: string, swap: string): Promise<void> {
  await api('PUT', '/api/lists', { id, videoId, swap });
}
