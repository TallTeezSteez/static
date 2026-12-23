import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Deps } from '@/lib/types';
import { splitText } from '@/lib/linkify';
import { saveSecrets } from '@/lib/settings';
import { call, chanId, closeDb, fakeFetch, makeDeps, signIn, testDb, vidId } from './helpers';

const comment = (id: string, by: string, over: any = {}) => ({ id, snippet: { authorDisplayName: '@someone', authorProfileImageUrl: 'https://yt3.ggpht.com/x', authorChannelId: { value: by },
  textDisplay: 'Nice', likeCount: 3, publishedAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', ...over } });
const refused = (status: number, reason: string, message = 'no') => new Response(JSON.stringify({ error: { errors: [{ reason }], message } }), { status });

describe('what is under a video', () => {
  let deps: Deps; let cookie: string; let net: ReturnType<typeof fakeFetch>;
  let threads: () => unknown; let videos: unknown[];
  beforeEach(async () => {
    const db = await testDb();
    videos = [{ id: vidId(1), snippet: { description: 'x'.repeat(2000), publishedAt: '2026-11-01T00:00:00Z' }, statistics: { viewCount: '1200' } }];
    threads = () => ({ nextPageToken: 'P2', items: [
      { snippet: { channelId: chanId('A'), totalReplyCount: 2, topLevelComment: comment('thread-one-id', chanId('A')) } },
      { snippet: { channelId: chanId('A'), totalReplyCount: 0, topLevelComment: comment('thread-two-id', chanId('B'), { updatedAt: '2026-11-02T00:00:00Z' }) } }] });
    net = fakeFetch([
      ['/commentThreads?', () => threads()],
      ['/comments?', () => ({ items: [comment('thread-one-id.reply', chanId('B'))] })],
      ['/videos?', () => ({ items: videos })],
    ]);
    deps = makeDeps(db, { fetch: net });
    cookie = await signIn(deps);
    await saveSecrets(db, { youtubeKey: 'KEY' });
  });
  afterAll(closeDb);
  const ask = (path: string) => call(deps, 'GET', `/api/video/${path}`, undefined, cookie);

  it('gives the whole description, and no count for what the channel hides', async () => {
    const r = await ask(`about?id=${vidId(1)}`);
    expect(r.body.description).toHaveLength(2000);
    expect(r.body).toMatchObject({ views: 1200, likes: null, comments: null });
    videos = [];
    expect((await ask(`about?id=${vidId(1)}`)).status).toBe(404);
  });

  it('lists comments a page at a time and marks the creator', async () => {
    const r = await ask(`comments?id=${vidId(1)}&page=P1`);
    expect(net.calls[0]).toContain('pageToken=P1');
    expect(r.body.next).toBe('P2');
    expect(r.body.comments).toMatchObject([{ creator: true, replies: 2, edited: false, likes: 3, text: 'Nice' }, { creator: false, replies: 0, edited: true }]);
  });

  it('gives the replies to one comment', async () => {
    const r = await ask('replies?id=thread-one-id');
    expect(net.calls[0]).toContain('parentId=thread-one-id');
    expect(r.body).toMatchObject({ next: null, comments: [{ id: 'thread-one-id.reply', replies: 0 }] });
  });

  it('tells comments that are off apart from a failure', async () => {
    threads = () => refused(403, 'commentsDisabled');
    expect(await ask(`comments?id=${vidId(1)}`)).toMatchObject({ status: 200, body: { comments: [], off: true } });
    threads = () => refused(403, 'quotaExceeded');
    expect((await ask(`comments?id=${vidId(1)}`)).status).toBe(429);
    threads = () => refused(500, 'backendError', 'broken');
    expect(await ask(`comments?id=${vidId(1)}`)).toMatchObject({ status: 502, body: { error: 'YouTube said: broken' } });
  });

  it('needs a sign-in, a key and a real id', async () => {
    expect((await call(deps, 'GET', `/api/video/comments?id=${vidId(1)}`)).status).toBe(401);
    expect((await ask('comments?id=nope')).status).toBe(400);
    expect((await ask('replies?id=a%26b')).status).toBe(400);
    await saveSecrets(deps.db, { youtubeKey: '' });
    expect((await ask(`about?id=${vidId(1)}`)).status).toBe(400);
    expect(net.calls).toHaveLength(0);
  });
});

describe('links and times in text', () => {
  it('finds links without the punctuation after them', () => {
    expect(splitText('See https://a.com/b?c=1, or (https://d.com).', 600)).toEqual([
      { text: 'See ' }, { text: 'https://a.com/b?c=1', url: 'https://a.com/b?c=1' }, { text: ', or (' }, { text: 'https://d.com', url: 'https://d.com' }, { text: ').' }]);
    expect(splitText('https://en.wikipedia.org/wiki/A_(b)', 0)[0].url).toBe('https://en.wikipedia.org/wiki/A_(b)');
  });
  it('finds times inside the video only', () => {
    expect(splitText('1:05 best part, 1:02:03 end', 3800).filter((p) => p.seconds !== undefined)).toEqual([{ text: '1:05', seconds: 65 }, { text: '1:02:03', seconds: 3723 }]);
    expect(splitText('at 45:00, ratio 16:9, 12:75', 600)).toEqual([{ text: 'at 45:00, ratio 16:9, 12:75' }]);
  });
});
