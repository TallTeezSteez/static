import type { Deps } from './types';
import { loadSecrets } from './settings';
import { QuotaError, YouTube, YouTubeError } from './youtube';

export type Comment = {
  id: string;
  author: string;
  face: string;
  text: string;
  at: string | null;
  edited: boolean;
  likes: number;
  replies: number; // always 0 on a reply: YouTube only goes one level deep
  creator: boolean; // written by the channel the video is on
};
export type CommentPage = { comments: Comment[]; next: string | null; off?: boolean }; // off: the channel doesn't allow comments on this video
export type VideoAbout = { description: string; publishedAt: string | null; views: number | null; likes: number | null; comments: number | null };
type Failed = { error: string; status: number };

const isVideoId = (id: string) => /^[A-Za-z0-9_-]{11}$/.test(id);
const isCommentId = (id: string) => /^[A-Za-z0-9_.-]{10,100}$/.test(id);

/** Runs one lookup with the owner's key and turns YouTube's refusals into something worth reading. Nothing is saved: each costs 1 of the day's 10,000. */
async function ask<T>(deps: Deps, run: (yt: YouTube) => Promise<T>): Promise<T | Failed> {
  const { youtubeKey } = await loadSecrets(deps.db);
  if (!youtubeKey) return { error: 'Add your YouTube key first (Settings > Sources).', status: 400 };
  try { return await run(new YouTube(youtubeKey, deps.fetch)); }
  catch (e) {
    if (e instanceof QuotaError) return { error: "Today's free YouTube limit is used up. It starts over at midnight Pacific.", status: 429 };
    if (e instanceof YouTubeError) return { error: e.status === 404 ? 'YouTube no longer has this.' : `YouTube said: ${e.message}`, status: 502 };
    throw e;
  }
}

/** The whole description and the counts. The catalog only keeps the start of a description. */
export async function getAbout(deps: Deps, videoId: string): Promise<VideoAbout | Failed> {
  if (!isVideoId(videoId)) return { error: 'Which video?', status: 400 };
  const about = await ask(deps, (yt) => yt.videoAbout(videoId));
  return about ?? { error: 'YouTube no longer has this video.', status: 404 };
}

/** A page of a video's comments, the ones YouTube ranks highest first. */
export async function getComments(deps: Deps, videoId: string, page = ''): Promise<CommentPage | Failed> {
  if (!isVideoId(videoId)) return { error: 'Which video?', status: 400 };
  return ask(deps, async (yt) => {
    try { return await yt.comments(videoId, page); }
    catch (e) {
      if (e instanceof YouTubeError && e.reason === 'commentsDisabled') return { comments: [], next: null, off: true };
      throw e;
    }
  });
}

export async function getReplies(deps: Deps, commentId: string, page = ''): Promise<CommentPage | Failed> {
  if (!isCommentId(commentId)) return { error: 'Which comment?', status: 400 };
  return ask(deps, (yt) => yt.replies(commentId, page));
}
