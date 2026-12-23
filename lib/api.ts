import type { Deps, TimeBucket } from './types';
import { COOKIE, checkPassword, createSession, dropSession, findSession, hasPassword, readCookie, sessionCookie, setPassword } from './auth';
import { jsonParam, kvGet, kvSet } from './db';
import { cancelInvite, checkPersonPassword, cleanName, createInvite, ensurePerson, failsKey, findByName, forEachPerson, getPerson, join, listPeople, personDb, readInvite, removePerson, touchPerson, type Person } from './people';
import { getAbout, getComments, getReplies } from './comments';
import { applyEvent } from './events';
import { buildGames, refreshReleases } from './games';
import { fillShelves, pruneCatalog, runGather } from './gather';
import { createList, deleteList, getLibraryPage, getListPage, isListId, loadLists, moveInList, renameList, setInList } from './lists';
import { getLive } from './live';
import { SECTIONS, addFeed, buildEdition, listFeeds, refreshFeeds } from './paper';
import { getHome, getPicks, getQuizVideos } from './picks';
import { markAllRead, readerArticles, readerIndex, subscribe } from './reader';
import { MAX_QUERY, searchFilters, searchYouTube } from './search';
import { searchLive } from './searchlive';
import { loadSecrets, loadSettings, saveSecrets, saveSettings, secretFlags } from './settings';
import { isLeague, isSport } from './leagues';
import { getScores } from './sports';
import { connectAccount, disconnectAccount, getSubChannel, getSubVideos, getSubs, setSubscribed } from './subs';
import { getTeamPage, listTeams } from './team';
import { cleanLogin, followsAuthUrl, importFollows, listTwitchChannels } from './twitch';
import { QuotaError, YouTube, YouTubeError } from './youtube';

type Ctx = Deps & { req: Request; url: URL; body: any; token: string | undefined; secure: boolean; origin: string; person: Person | null };
type Handler = (c: Ctx) => Promise<Response> | Response;

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
}
const bad = (message: string, status = 400) => json({ error: message }, status);
const answer = (r: object | { error: string; status: number }) => ('error' in r && 'status' in r ? bad(String(r.error), Number(r.status)) : json(r));
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });

const MAX_LOGIN_FAILS = 10;
const LOCK_MS = 15 * 60_000;

const PUBLIC: Record<string, Handler> = {
  'GET /api/status': async (c) => json({ db: true, setup: await hasPassword(c.db), authed: !!(await findSession(c.db, c.token, c.now())) }),

  'POST /api/setup': async (c) => {
    if (await hasPassword(c.db)) return bad('A password is already set.', 409);
    const pw = typeof c.body?.password === 'string' ? c.body.password : '';
    if (pw.length < 8) return bad('Use at least 8 characters.');
    await setPassword(c.db, pw);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(await createSession(c.db, c.now()), c.secure) });
  },

  'POST /api/login': async (c) => {
    const nowMs = c.now().getTime();
    // no name means the owner; people the owner invited sign in with theirs
    const name = cleanName(c.body?.name);
    const person = name ? await findByName(c.db, name) : null;
    const wrong = name ? 'Wrong name or password.' : 'Wrong password.';
    if (name && !person) return bad(wrong, 401);
    const key = failsKey(person);
    const fails = (await kvGet<{ n: number; at: number }>(c.db, key)) || { n: 0, at: 0 };
    if (fails.n >= MAX_LOGIN_FAILS && nowMs - fails.at < LOCK_MS) return bad('Too many wrong tries. Wait 15 minutes.', 429);
    const pw = String(c.body?.password || '');
    if (!(person ? await checkPersonPassword(c.db, person, pw) : await checkPassword(c.db, pw))) {
      await kvSet(c.db, key, { n: nowMs - fails.at < LOCK_MS ? fails.n + 1 : 1, at: nowMs });
      return bad(wrong, 401);
    }
    if (fails.n) await kvSet(c.db, key, { n: 0, at: 0 });
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(await createSession(c.db, c.now(), person), c.secure) });
  },

  // Opening an invite link: who it's for, then making the password that goes with it.
  'GET /api/invite': async (c) => {
    const invite = await readInvite(c.db, c.url.searchParams.get('token') || '', c.now());
    return invite ? json(invite) : bad('This link was already used or has expired. Ask for a new one.', 410);
  },

  'POST /api/join': async (c) => {
    const r = await join(c.db, c.body || {}, c.now());
    if ('error' in r) return bad(r.error, r.status);
    return json({ ok: true, name: r.name }, 200, { 'set-cookie': sessionCookie(r.session, c.secure) });
  },

  'POST /api/logout': async (c) => {
    await dropSession(c.db, c.token);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', c.secure) });
  },

  // The once-a-day job Vercel calls. With CRON_SECRET set, only Vercel can run it.
  'GET /api/cron': async (c) => {
    const secret = c.env.CRON_SECRET;
    if (secret && c.req.headers.get('authorization') !== `Bearer ${secret}`) return bad('Not allowed.', 401);
    if (!secret) {
      const last = await kvGet<{ at: string }>(c.db, 'cron:last');
      if (last && c.now().getTime() - Date.parse(last.at) < 3600_000) return json({ skipped: 'ran-recently' });
    }
    await kvSet(c.db, 'cron:last', { at: c.now().toISOString() });
    const gather = await runGather(c, { force: true });
    const feeds = await refreshFeeds(c, { force: true });
    const releases = await refreshReleases(c, { force: true });
    await pruneCatalog(c.db, c.now());
    // everyone else's videos and articles come in when they open Static; here theirs only get tidied
    await forEachPerson(c.db, (db) => pruneCatalog(db, c.now()));
    return json({ gather, feeds, releases });
  },
};

const PRIVATE: Record<string, Handler> = {
  'GET /api/settings': async (c) => {
    if (c.person) await touchPerson(c.db.owner!, c.person.id, c.now());
    return json({
      settings: await loadSettings(c.db), has: secretFlags(await loadSecrets(c.db)), sections: SECTIONS,
      me: { owner: !c.person, name: c.person?.name || '' },
    });
  },

  'PUT /api/settings': async (c) => {
    if (c.body?.secrets && c.person) return bad('Only the owner can change the keys.', 403);
    const settings = c.body?.settings ? await saveSettings(c.db, c.body.settings) : await loadSettings(c.db);
    const secrets = c.body?.secrets ? await saveSecrets(c.db, c.body.secrets) : await loadSecrets(c.db);
    return json({ settings, has: secretFlags(secrets) });
  },

  'GET /api/people': async (c) => json(await listPeople(c.db, c.now())),

  // The link is in this one answer and nowhere else: only a fingerprint of it is kept.
  'POST /api/people/invite': async (c) => {
    const r = await createInvite(c.db, { name: c.body?.name, person: c.body?.person }, c.now());
    // Vercel asks visitors to log in on a site's other addresses, so the link always uses the public one
    const live = c.env.VERCEL_ENV === 'production' ? c.env.VERCEL_PROJECT_PRODUCTION_URL : '';
    return 'error' in r ? bad(r.error) : json({ link: `${live ? `https://${live}` : c.origin}/?invite=${r.token}` });
  },

  'DELETE /api/people/invite': async (c) => {
    await cancelInvite(c.db, c.url.searchParams.get('id') || '');
    return json({ ok: true });
  },

  'DELETE /api/people': async (c) => ((await removePerson(c.db, c.url.searchParams.get('id') || '')) ? json({ ok: true }) : bad('That person is gone already.', 404)),

  // One cheap call to YouTube, so Settings can say right away whether a pasted key works.
  'POST /api/test-key': async (c) => {
    const { youtubeKey } = await loadSecrets(c.db);
    if (!youtubeKey) return json({ ok: false, message: 'No key saved yet.' });
    try {
      const found = await new YouTube(youtubeKey, c.fetch).resolveChannel('UC_x5XG1OV2P6uZZ5FSM9Ttw');
      return json({ ok: !!found, message: found ? 'Key works.' : 'YouTube answered, but not as expected.' });
    } catch (e) {
      return json({ ok: false, message: e instanceof QuotaError ? "Key works, but today's free limit is used up." : `YouTube said: ${(e as Error).message}` });
    }
  },

  'POST /api/import': async (c) => {
    const b = c.body || {};
    const counts = { subscriptions: 0, channels: 0, seen: 0 };
    const idOk = (id: unknown) => typeof id === 'string' && /^UC[A-Za-z0-9_-]{22}$/.test(id);
    if (Array.isArray(b.subscriptions)) {
      const rows = b.subscriptions.filter((s: any) => idOk(s?.id)).slice(0, 5000).map((s: any) => ({ id: s.id, title: String(s.title || '').slice(0, 200) }));
      if (rows.length) {
        await c.db.query(
          `insert into channels (id, title, source, subscribed) select x.id, x.title, 'sub', true
           from jsonb_to_recordset($1::jsonb) as x(id text, title text)
           on conflict (id) do update set subscribed = true, title = case when excluded.title <> '' then excluded.title else channels.title end`,
          [jsonParam(rows)]);
      }
      counts.subscriptions = rows.length;
    }
    if (Array.isArray(b.channels)) {
      const rows = b.channels.filter((s: any) => idOk(s?.id)).slice(0, 5000).map((s: any) => ({
        id: s.id, title: String(s.title || '').slice(0, 200), count: Math.max(0, Math.round(Number(s.count) || 0)),
        recent: Math.max(0, Math.round(Number(s.recent) || 0)), last: Number.isNaN(Date.parse(s.last)) ? null : s.last,
      }));
      if (rows.length) {
        // counts are set, not added, so importing the same export twice changes nothing
        await c.db.query(
          `insert into channels (id, title, source, watch_count, recent_count, last_watched)
           select x.id, x.title, 'history', x.count, x.recent, x.last
           from jsonb_to_recordset($1::jsonb) as x(id text, title text, count int, recent int, last timestamptz)
           on conflict (id) do update set
             watch_count = greatest(channels.watch_count, excluded.watch_count),
             recent_count = greatest(channels.recent_count, excluded.recent_count),
             last_watched = greatest(channels.last_watched, excluded.last_watched),
             title = case when channels.title = '' then excluded.title else channels.title end`,
          [jsonParam(rows)]);
      }
      counts.channels = rows.length;
    }
    if (Array.isArray(b.seen)) {
      const rows = b.seen.filter((s: any) => typeof s?.id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(s.id)).slice(0, 5000)
        .map((s: any) => ({ id: s.id, at: Number.isNaN(Date.parse(s.at)) ? c.now().toISOString() : s.at }));
      if (rows.length) {
        await c.db.query(
          `insert into seen (video_id, at, source) select x.id, x.at, 'import'
           from jsonb_to_recordset($1::jsonb) as x(id text, at timestamptz) on conflict (video_id) do nothing`,
          [jsonParam(rows)]);
      }
      counts.seen = rows.length;
    }
    if (b.done) await kvSet(c.db, 'import:last', { at: c.now().toISOString() });
    return json({ ok: true, counts });
  },

  'GET /api/home': async (c) => json(await getHome(c, !!(await loadSecrets(c.db)).youtubeKey)),

  'GET /api/picks': async (c) => {
    const p = c.url.searchParams;
    const time = p.get('time');
    return json(await getPicks(c, {
      shelf: p.get('shelf') || undefined,
      time: time === 'short' || time === 'hour' || time === 'long' ? (time as TimeBucket) : undefined,
      n: p.get('n') ? Number(p.get('n')) : undefined,
      sort: p.get('sort') === 'new' ? 'new' : undefined,
      count: p.get('sort') !== 'new', // reading the newest list isn't passing a video over
      exclude: (p.get('exclude') || '').split(',').filter(Boolean).slice(0, 600),
    }));
  },

  // The taste quiz's "would you watch this?" round. The answers come back as ordinary thumbs.
  'GET /api/quiz': async (c) => json({ picks: await getQuizVideos(c) }),

  // Searches all of YouTube. Runs only when asked (Enter, or More results): YouTube allows about 100 a day.
  'GET /api/search': async (c) => {
    const q = (c.url.searchParams.get('q') || '').trim();
    if (!q) return bad('Type something to search for.');
    const { youtubeKey } = await loadSecrets(c.db);
    if (!youtubeKey) return bad('Add your YouTube key first (Settings > Sources).');
    const p = c.url.searchParams;
    try { return json(await searchYouTube(c, youtubeKey, q, searchFilters(p.get('sort'), p.get('when')), p.get('page') || '')); }
    catch (e) {
      if (e instanceof QuotaError) return bad("Today's free YouTube searches are used up. They start over at midnight Pacific.", 429);
      if (e instanceof YouTubeError) return bad(`YouTube said: ${e.message}`, 502);
      throw e;
    }
  },

  // The live half of a search, asked for on its own so it shows up without waiting for YouTube. Costs no YouTube searches.
  'GET /api/search/live': async (c) => {
    const q = (c.url.searchParams.get('q') || '').trim().slice(0, MAX_QUERY);
    return q ? json(await searchLive(c, q)) : bad('Type something to search for.');
  },

  // What's under a video in the player: its description, its comments, and the replies to one comment.
  'GET /api/video/about': async (c) => answer(await getAbout(c, c.url.searchParams.get('id') || '')),
  'GET /api/video/comments': async (c) => answer(await getComments(c, c.url.searchParams.get('id') || '', c.url.searchParams.get('page') || '')),
  'GET /api/video/replies': async (c) => answer(await getReplies(c, c.url.searchParams.get('id') || '', c.url.searchParams.get('page') || '')),

  'POST /api/event': async (c) => ((await applyEvent(c, c.body || {})) ? json({ ok: true }) : bad('That did not make sense.')),

  'GET /api/library': async (c) => json(await getLibraryPage(c)),

  // One list's own page: later, continue, recent, favorites, or a playlist's id.
  'GET /api/library/list': async (c) => {
    const page = await getListPage(c, c.url.searchParams.get('id') || '');
    return page ? json(page) : bad('That playlist is gone.', 404);
  },

  // Favorites and playlists with their video ids, so every Save button knows what is on what.
  'GET /api/lists': async (c) => json({ lists: await loadLists(c.db) }),

  'POST /api/lists': async (c) => {
    const r = await createList(c, c.body?.name);
    return 'error' in r ? bad(r.error) : json(r);
  },

  // Rename it ({ name }), put a video on or take it off ({ videoId, on }), or trade two videos' places ({ videoId, swap }).
  'PUT /api/lists': async (c) => {
    const b = c.body || {};
    if (!isListId(b.id)) return bad('Which list?');
    const r = b.name !== undefined ? await renameList(c.db, b.id, b.name)
      : b.swap !== undefined ? await moveInList(c.db, b.id, b.videoId, b.swap)
        : typeof b.on === 'boolean' ? await setInList(c, b.id, b.videoId, b.on) : { error: 'That did not make sense.' };
    return 'error' in r ? bad(r.error) : json(r);
  },

  'DELETE /api/lists': async (c) => {
    const id = c.url.searchParams.get('id');
    return isListId(id) && (await deleteList(c.db, id)) ? json({ ok: true }) : bad('That playlist is gone already.', 404);
  },

  'GET /api/channels': async (c) => {
    const r = await c.db.query<any>(
      `select id, title, source, subscribed, watch_count, recent_count, rating, hidden from channels
       where subscribed or watch_count > 0 or rating <> 0 or hidden or source in ('manual', 'default')
       order by hidden, recent_count desc, watch_count desc, title limit 500`);
    const total = await c.db.query<any>('select count(*) as n from channels');
    return json({ channels: r.rows, total: Number(total.rows[0].n) });
  },

  'POST /api/channels': async (c) => {
    const { youtubeKey } = await loadSecrets(c.db);
    if (!youtubeKey) return bad('Add your YouTube key first (Settings > Sources).');
    let found: { id: string; title: string } | null;
    try { found = await new YouTube(youtubeKey, c.fetch).resolveChannel(String(c.body?.input || '')); }
    catch (e) { return bad(e instanceof QuotaError ? "Today's free YouTube limit is used up. Try tomorrow." : 'YouTube could not look that up.', 502); }
    if (!found) return bad("Couldn't find that channel. Paste its link or @handle.", 404);
    await c.db.query(
      `insert into channels (id, title, source, rating) values ($1, $2, 'manual', 1)
       on conflict (id) do update set rating = greatest(channels.rating, 1), title = excluded.title`,
      [found.id, found.title]);
    await setSubscribed(c.db, found.id, true);
    return json({ ok: true, channel: found });
  },

  'GET /api/subs': async (c) => json(await getSubs(c)),

  'GET /api/subs/videos': async (c) => json(await getSubVideos(c, c.url.searchParams.get('after') || '')),

  'GET /api/subs/channel': async (c) => {
    const page = await getSubChannel(c, c.url.searchParams.get('id') || '');
    return page ? json(page) : bad("Static doesn't have that channel.", 404);
  },

  'PUT /api/subs': async (c) => {
    if (typeof c.body?.id !== 'string' || typeof c.body.on !== 'boolean') return bad('Which channel?');
    return (await setSubscribed(c.db, c.body.id, c.body.on)) ? json({ ok: true }) : bad("Static doesn't have that channel.", 404);
  },

  // Matching a YouTube account's public subscriptions: once now, then daily with the gather.
  'POST /api/subs/account': async (c) => {
    const r = await connectAccount(c, String(c.body?.input || ''));
    return 'error' in r ? bad(r.error) : json(r);
  },

  'DELETE /api/subs/account': async (c) => { await disconnectAccount(c.db); return json({ ok: true }); },

  'POST /api/refresh': async (c) => {
    // "only" lets the page ask for videos and the paper in two short requests instead of one long one.
    // "shelves" fills just those, for shelves the taste quiz added a moment ago.
    if (Array.isArray(c.body?.shelves)) return json({ gather: await fillShelves(c, c.body.shelves.filter((s: unknown) => typeof s === 'string')) });
    const force = !!c.body?.force;
    const only = c.body?.only;
    // "channels" checks his channels without spending any of the day's searches.
    const gather = only === 'paper' ? undefined : await runGather(c, { force, kinds: only === 'channels' ? ['uploads'] : undefined });
    const feeds = only === 'videos' || only === 'channels' ? undefined : await refreshFeeds(c, { force });
    return json({ gather, feeds });
  },

  'GET /api/gatherlog': async (c) => {
    const r = await c.db.query<any>('select kind, started_at, finished_at, ok, detail from gather_log order by id desc limit 12');
    return json({ runs: r.rows, importedAt: (await kvGet<{ at: string }>(c.db, 'import:last'))?.at || null });
  },

  'GET /api/live': async (c) => json(await getLive(c, { force: c.url.searchParams.get('force') === '1' })),

  'GET /api/twitch/channels': async (c) => json({ channels: await listTwitchChannels(c.db) }),

  'POST /api/twitch/channels': async (c) => {
    const login = cleanLogin(String(c.body?.login || ''));
    if (!login) return bad('Type a Twitch channel name, like "shroud".');
    await c.db.query(`insert into twitch_channels (login, display_name) values ($1, $1) on conflict (login) do nothing`, [login]);
    await c.db.query(`delete from kv where key = 'live:cache'`);
    return json({ ok: true, login });
  },

  'DELETE /api/twitch/channels': async (c) => {
    await c.db.query('delete from twitch_channels where login = $1', [String(c.url.searchParams.get('login') || '').toLowerCase()]);
    await c.db.query(`delete from kv where key = 'live:cache'`);
    return json({ ok: true });
  },

  'GET /api/twitch/auth': async (c) => {
    try { return redirect(await followsAuthUrl(c, c.origin)); }
    catch { return redirect('/?twitch=not-set-up'); }
  },

  'GET /api/twitch/callback': async (c) => {
    const p = c.url.searchParams;
    if (!p.get('code')) return redirect('/?twitch=cancelled');
    try {
      const n = await importFollows(c, c.origin, p.get('code')!, p.get('state') || '');
      await c.db.query(`delete from kv where key = 'live:cache'`);
      return redirect(`/?twitch=${n}`);
    } catch { return redirect('/?twitch=failed'); }
  },

  'GET /api/scores': async (c) => {
    const sport = c.url.searchParams.get('sport');
    return isSport(sport) ? json(await getScores(c, sport)) : bad('Which sport?');
  },

  // Every team in a league, for the picker in Settings.
  'GET /api/teams': async (c) => {
    const league = c.url.searchParams.get('league') || '';
    if (!isLeague(league)) return bad('Which league?');
    try { return json({ teams: await listTeams(c, league) }); }
    catch { return bad("ESPN's team list isn't answering. Try again in a minute.", 502); }
  },

  // Only his own teams: a page costs a YouTube search, so it isn't open to any id that gets typed.
  'GET /api/team': async (c) => {
    const p = c.url.searchParams;
    const team = (await loadSettings(c.db)).teams.find((t) => t.league === p.get('league') && t.id === p.get('id'));
    return team ? json(await getTeamPage(c, team)) : bad('That team is not one of yours. Add it in Settings > Sports.', 404);
  },

  'GET /api/paper': async (c) => json(await buildEdition(c, { visit: true })),

  // Opening the Games page also tops up the release dates when they are more than half a day old.
  'GET /api/games': async (c) => {
    await refreshReleases(c);
    return json(await buildGames(c));
  },

  'POST /api/games/refresh': async (c) => json({ releases: await refreshReleases(c, { force: true }), feeds: await refreshFeeds(c, { force: true }) }),

  'POST /api/article': async (c) => {
    const id = Number(c.body?.id);
    if (!Number.isInteger(id)) return bad('Which article?');
    if (typeof c.body.saved === 'boolean') await c.db.query('update articles set saved = $2 where id = $1', [id, c.body.saved]);
    if (typeof c.body.read === 'boolean') await c.db.query('update articles set read = $2 where id = $1', [id, c.body.read]);
    return json({ ok: true });
  },

  'GET /api/reader': async (c) => json(await readerIndex(c.db)),

  'GET /api/reader/articles': async (c) => {
    const p = c.url.searchParams;
    const f = p.get('feed') || 'all';
    const feed = f === 'all' || f === 'saved' ? f : Number(f);
    if (typeof feed === 'number' && !Number.isInteger(feed)) return bad('Which feed?');
    return json(await readerArticles(c.db, { feed, unreadOnly: p.get('unread') === '1', offset: Number(p.get('offset')) || 0 }));
  },

  'POST /api/reader/read': async (c) => {
    const feed = c.body?.feed === 'all' ? 'all' : Number(c.body?.feed);
    if (feed !== 'all' && !Number.isInteger(feed)) return bad('Which feed?');
    return json({ ok: true, marked: await markAllRead(c.db, feed) });
  },

  'POST /api/reader/subscribe': async (c) => {
    const r = await subscribe(c, String(c.body?.url || ''), String(c.body?.section || 'reader'));
    return r.ok ? json(r) : bad(r.message);
  },

  'GET /api/feeds': async (c) => json({ feeds: await listFeeds(c.db), sections: SECTIONS }),

  'POST /api/feeds': async (c) => {
    if (Number.isInteger(c.body?.id) && typeof c.body.enabled === 'boolean') {
      await c.db.query('update feeds set enabled = $2 where id = $1', [c.body.id, c.body.enabled]);
      return json({ ok: true });
    }
    return (await addFeed(c.db, String(c.body?.url || '').trim(), String(c.body?.section || ''))) ? json({ ok: true }) : bad('That needs a feed link (https://…) and a section.');
  },

  'DELETE /api/feeds': async (c) => {
    const id = Number(c.url.searchParams.get('id'));
    await c.db.query('delete from articles where feed_id = $1 and not saved', [id]);
    await c.db.query('delete from feeds where id = $1', [id]);
    return json({ ok: true });
  },
};

/** Routes people the owner invited can't use. */
const OWNER_ONLY = new Set(['GET /api/people', 'POST /api/people/invite', 'DELETE /api/people/invite', 'DELETE /api/people', 'POST /api/test-key']);

/**
 * Every API request comes through here. Anything not listed as public needs the session cookie. For someone the
 * owner invited, `db` is swapped for their own tables before the route runs, so no route has to think about it.
 */
export async function handle(req: Request, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const key = `${req.method} ${url.pathname.replace(/\/+$/, '')}`;
  const isLocal = /^(localhost|127\.0\.0\.1)$/.test(url.hostname);
  const origin = isLocal ? url.origin : `https://${req.headers.get('x-forwarded-host') || url.host}`;
  let body: any = null;
  if (req.method !== 'GET' && req.method !== 'DELETE') {
    try { body = await req.json(); } catch { body = null; }
  }
  const ctx: Ctx = { ...deps, req, url, body, token: readCookie(req, COOKIE), secure: !isLocal, origin, person: null };
  try {
    if (PUBLIC[key]) return await PUBLIC[key](ctx);
    const handler = PRIVATE[key];
    if (!handler) return bad('Not found.', 404);
    const session = await findSession(deps.db, ctx.token, deps.now());
    if (!session) return bad('Sign in first.', 401);
    if (session.person) {
      ctx.person = await getPerson(deps.db, session.person);
      if (!ctx.person) return bad('Sign in first.', 401);
      if (OWNER_ONLY.has(key)) return bad('Only the owner can do that.', 403);
      await ensurePerson(deps.db, session.person);
      ctx.db = personDb(deps.db, session.person);
    }
    return await handler(ctx);
  } catch (e) {
    console.error(key, e);
    return bad('Something went wrong on the server.', 500);
  }
}
