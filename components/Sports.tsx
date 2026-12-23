'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, ExternalLink, Plus, SlidersHorizontal, Tv } from 'lucide-react';
import { SPORTS } from '@/lib/leagues';
import { ago, get, type Game, type Scores, type Settings, type SportId, type Story, type Team, type TeamPage } from './api';
import { PickCard, type PickActions } from './PickCard';
import Row from './Row';
import Tabs from './Tabs';

/** A short two-tone chime for a new red-zone trip. No sound file needed. */
function chime() {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    [660, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + i * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.16 + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.16);
      osc.stop(ctx.currentTime + i * 0.16 + 0.32);
    });
  } catch { /* no sound on this device: the red glow still shows */ }
}

/** The link to a game on YouTube: the Sunday Ticket link, narrowed to this matchup when it's a search link. */
export function gameLink(nflLink: string, g: Game): string {
  try {
    const u = new URL(nflLink);
    const q = u.searchParams.get('search_query');
    if (q !== null) { u.searchParams.set('search_query', `${q} ${g.away.name} ${g.home.name}`); return u.toString(); }
  } catch { /* fall through to the plain link */ }
  return nflLink;
}
const highlightsLink = (g: Game) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${g.league} ${g.away.name} vs ${g.home.name} highlights`)}`;

/** "Sun 2:25 PM" this week, "Sat, Jan 2, 8:00 AM" further out, and only the day when no time is set yet. */
function startText(g: Game, tz: string): string {
  const at = new Date(g.start);
  if (Number.isNaN(at.getTime())) return '';
  // ESPN writes "time not set" as midnight in New York, which is still the evening before in Utah
  if (!g.timeSet) return `${at.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/New_York' })}, time not set`;
  const far = Math.abs(at.getTime() - Date.now()) > 6 * 86400_000;
  return at.toLocaleString([], { weekday: 'short', ...(far ? { month: 'short', day: 'numeric' } : {}), hour: 'numeric', minute: '2-digit', timeZone: tz });
}

function GameCard({ g, nflLink, tz, showLeague, showDay }: { g: Game; nflLink: string; tz: string; showLeague?: boolean; showDay?: boolean }) {
  const nfl = g.league === 'NFL';
  const day = g.state === 'post' && showDay ? new Date(g.start).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz }) : '';
  const lost = (mine: number, theirs: number) => g.state === 'post' && mine < theirs;
  const row = (side: 'away' | 'home') => {
    const t = g[side];
    const other = g[side === 'away' ? 'home' : 'away'];
    return (
      <div className={`team${lost(t.score, other.score) ? ' lose' : ''}`}>
        {t.logo ? <img src={t.logo} alt="" loading="lazy" /> : <span />}
        <span className="name">{t.name} {g.possession === side && <span className="ball" title="Has the ball" />}<span className="rec">{t.record}</span></span>
        <span className="score">{g.state === 'pre' ? '' : t.score}</span>
      </div>
    );
  };
  return (
    <div className={`game ${g.state}${g.redZone ? ' rz' : ''}`}>
      <div className="top">
        {g.redZone && <span className="pill err">Red zone</span>}
        <span className="clock">{g.state === 'pre' ? startText(g, tz) : day ? `${g.detail}, ${day}` : g.detail}</span>
        <span className="grow" />
        <span>{[showLeague && g.league, g.broadcast].filter(Boolean).join(', ')}</span>
      </div>
      <div className="teams">{row('away')}{row('home')}</div>
      {g.state === 'in' && (g.downDistance || g.lastPlay) && <div className="sit"><b>{g.downDistance}</b> {g.lastPlay}</div>}
      <div className="cluster">
        {g.state === 'post'
          ? <a className="btn small" href={highlightsLink(g)} target="_blank" rel="noopener noreferrer"><ExternalLink className="icon" /> Highlights</a>
          : nfl && <a className={`btn small${g.redZone ? ' soft' : ''}`} href={gameLink(nflLink, g)} target="_blank" rel="noopener noreferrer"><Tv className="icon" /> {g.state === 'in' ? 'Watch this game' : 'Find this game'}</a>}
        {g.url && !(nfl && g.state === 'pre') && <a className="btn small ghost" href={g.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="icon" /> Game details</a>}
      </div>
    </div>
  );
}

/** Loads now, then again on a timer while the page is showing: every 30 seconds during a game, every 5 minutes otherwise. */
function usePolling(load: () => void, live: boolean) {
  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, live ? 30_000 : 5 * 60_000);
    return () => clearInterval(timer);
  }, [load, live]);
}

/** One sport's scores. In football, games inside the 20 light up, move to the top and can chime. */
function Board({ sport, name, nflLink, tz }: { sport: SportId; name: string; nflLink: string; tz: string }) {
  const [data, setData] = useState<Scores | null>(null);
  const [sound, setSound] = useState(false);
  const inRedZone = useRef<Set<string>>(new Set());
  const soundRef = useRef(false);
  soundRef.current = sound;
  const football = sport === 'football';

  useEffect(() => { try { setSound(localStorage.getItem('static-rz-sound') === 'on'); } catch { /* private mode */ } }, []);

  const load = useCallback(async () => {
    try {
      const d = await get<Scores>(`/api/scores?sport=${sport}`);
      const now = new Set(d.games.filter((g) => g.redZone).map((g) => g.id));
      if (soundRef.current && [...now].some((id) => !inRedZone.current.has(id))) chime();
      inRedZone.current = now;
      setData(d);
    } catch { setData((prev) => prev ? { ...prev, ok: false } : { ok: false, games: [], fetchedAt: new Date().toISOString() }); }
  }, [sport]);
  usePolling(load, !!data?.games.some((g) => g.state === 'in'));

  if (!data) return <div className="center"><span className="spinner" /></div>;
  const live = data.games.filter((g) => g.state === 'in');
  const rest = data.games.filter((g) => g.state !== 'in');
  const cards = (games: Game[]) => <div className="games">{games.map((g) => <GameCard key={g.id} g={g} nflLink={nflLink} tz={tz} showLeague={sport === 'soccer'} />)}</div>;

  return (
    <>
      <div className="pagehead">
        <h1>{name}</h1>
        <span className="sub">{data.week ? `${data.week}, ` : ''}scores {ago(data.fetchedAt) === '1 min ago' ? 'just now' : ago(data.fetchedAt)}</span>
        <span className="grow" />
        {football && (
          <>
            <button className={`iconbtn${sound ? ' on' : ''}`} data-tip={sound ? 'Red zone sound is on' : 'Red zone sound is off'} aria-label="Red zone sound"
              onClick={() => { const next = !sound; setSound(next); try { localStorage.setItem('static-rz-sound', next ? 'on' : 'off'); } catch { /* fine */ } if (next) chime(); }}>
              {sound ? <Bell className="icon" /> : <BellOff className="icon" />}
            </button>
            <a className="btn primary" href={nflLink} target="_blank" rel="noopener noreferrer"><Tv className="icon" /> Open Sunday Ticket</a>
          </>
        )}
      </div>
      {!data.ok && <div className="notice warn">Scores aren&apos;t available right now. ESPN&apos;s free feed isn&apos;t answering.{football && ' The Sunday Ticket button still works.'}</div>}
      {data.ok && data.games.length === 0 && <div className="muted">No games on the board right now.</div>}
      {live.length > 0 && <><div className="rowhead"><h2>On now</h2></div>{cards(live)}</>}
      {rest.length > 0 && <><div className="rowhead"><h2>{live.length ? 'Later and finished' : football ? 'This week' : 'Games'}</h2></div>{cards(rest)}</>}
    </>
  );
}

function StoryLine({ s, lead }: { s: Story; lead?: boolean }) {
  const link = (inside: React.ReactNode) => <a href={s.url} target="_blank" rel="noopener noreferrer">{inside}</a>;
  const byline = <div className="byline"><b>{s.source}</b><span>{ago(s.publishedAt)}</span></div>;
  if (!lead) return <div className="art"><div><h4>{link(s.title)}</h4>{byline}</div></div>;
  return (
    <div className="lead">
      {s.image && link(<img src={s.image} alt="" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />)}
      <h3>{link(s.title)}</h3>
      {s.summary && <div className="sum">{s.summary}</div>}
      {byline}
    </div>
  );
}

const NEWS_FIRST = 8;

/** A favorite team's own page: how they're doing, who's next, the news and the videos. */
function TeamView({ team, settings, actions, openSettings }: { team: Team; settings: Settings; actions: PickActions; openSettings: (section: string) => void }) {
  const [data, setData] = useState<TeamPage | null>(null);
  const [error, setError] = useState('');
  const [allNews, setAllNews] = useState(false);
  const load = useCallback(() => {
    get<TeamPage>(`/api/team?${new URLSearchParams({ league: team.league, id: team.id })}`).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message));
  }, [team.league, team.id]);
  usePolling(load, !!data?.live);
  useEffect(() => {
    const onGone = (e: Event) => {
      const { id, channelId } = (e as CustomEvent).detail;
      setData((d) => d && { ...d, videos: d.videos.filter((v) => v.id !== id && (!channelId || v.channelId !== channelId)) });
    };
    window.addEventListener('static:gone', onGone);
    return () => window.removeEventListener('static:gone', onGone);
  }, []);

  if (error && !data) return <div className="notice err">{error}</div>;
  if (!data) return <div className="center"><span className="spinner" /></div>;
  const cards = (games: Game[]) => <div className="games">{games.map((g) => <GameCard key={g.id} g={g} nflLink={settings.nflLink} tz={settings.tz} showLeague={team.league.includes('.')} showDay />)}</div>;
  const [first, ...others] = data.news;
  const shown = allNews ? others : others.slice(0, NEWS_FIRST);

  return (
    <>
      <div className="teamhead">
        {team.logo && <img className="mark" src={team.logo} alt="" aria-hidden="true" />}
        {team.logo && <img src={team.logo} alt="" />}
        <div>
          <h1>{team.name}</h1>
          <div className="sub">{data.record && <b>{data.record}</b>} {data.standing}</div>
        </div>
      </div>
      {!data.scoresOk && <div className="notice warn">Games aren&apos;t available right now. ESPN&apos;s free feed isn&apos;t answering.</div>}
      {data.live && <><div className="rowhead"><h2>On now</h2></div>{cards([data.live])}</>}
      {data.next.length > 0 && <><div className="rowhead"><h2>Coming up</h2></div>{cards(data.next)}</>}

      {(data.videos.length === 0 || data.videoNote) && <div className="rowhead"><h2>Videos</h2></div>}
      {data.videoNote === 'no-key' && <div className="notice">Videos need your free YouTube key. <button className="btn small" onClick={() => openSettings('sources')}>Add key</button></div>}
      {data.videoNote === 'quota' && <div className="notice">Today&apos;s free YouTube searches are used up. Videos come back after midnight Pacific.</div>}
      {data.videoNote === 'unavailable' && <div className="notice warn">YouTube isn&apos;t answering right now.</div>}
      {!data.videoNote && data.videos.length === 0 && <div className="muted">Nothing new on YouTube from the last 10 days.</div>}
      {data.videos.length > 0 && <Row name="Videos">{data.videos.map((p) => <PickCard key={p.id} pick={p} queue={data.videos} actions={actions} />)}</Row>}

      <div className="rowhead"><h2>News</h2></div>
      {first ? (
        <div className="pcols">
          <StoryLine s={first} lead />
          <div>
            {shown.map((s) => <StoryLine key={s.url} s={s} />)}
            {others.length > shown.length && <button className="btn small" style={{ marginTop: 10 }} onClick={() => setAllNews(true)}>Show {others.length - shown.length} more</button>}
          </div>
        </div>
      ) : <div className="muted">No news came in for this team. It checks again every 15 minutes.</div>}

      {data.results.length > 0 && <><div className="rowhead"><h2>Last games</h2></div>{cards(data.results)}</>}
    </>
  );
}

const LAST_TAB = 'static:sports-tab';
const teamKey = (t: Team) => `team:${t.league}:${t.id}`;

/** Sports: a tab per favorite team, then one per sport that is switched on in Settings. */
export default function Sports({ settings, actions, openSettings }: { settings: Settings; actions: PickActions; openSettings: (section: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { try { setPicked(localStorage.getItem(LAST_TAB)); } catch { /* private mode */ } }, []);
  const choose = (id: string) => { setPicked(id); try { localStorage.setItem(LAST_TAB, id); } catch { /* fine */ } };

  const sports = SPORTS.filter((s) => settings.sports.includes(s.id));
  const { teams } = settings;
  // a tab that has since been switched off falls back to the first sport, then the first team
  const ids = [...sports.map((s) => s.id as string), ...teams.map(teamKey)];
  const tab = picked && ids.includes(picked) ? picked : ids[0];
  const team = teams.find((t) => teamKey(t) === tab);
  const sport = sports.find((s) => s.id === tab);

  return (
    <div className="page">
      <Tabs label="Sports" value={tab} onPick={choose}
        items={[...teams.map((t) => ({ id: teamKey(t), name: t.short, logo: t.logo })), ...sports.map((x) => ({ id: x.id as string, name: x.name }))]}>
        <button className="btn ghost gather" onClick={() => openSettings('sports')} aria-label={teams.length ? 'Choose teams and sports' : 'Add your team'}>
          {teams.length ? <SlidersHorizontal className="icon" /> : <Plus className="icon" />} <span>{teams.length ? 'Teams and sports' : 'Add your team'}</span>
        </button>
      </Tabs>
      {sport && <Board key={sport.id} sport={sport.id} name={sport.name} nflLink={settings.nflLink} tz={settings.tz} />}
      {team && <TeamView key={teamKey(team)} team={team} settings={settings} actions={actions} openSettings={openSettings} />}
      {!tab && <div className="notice">Every sport is switched off. <button className="btn small" onClick={() => openSettings('sports')}>Pick some</button></div>}
    </div>
  );
}
