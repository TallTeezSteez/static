'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Gamepad2, Heart, Library as LibraryIcon, ListVideo, Newspaper, PanelLeftClose, PanelLeftOpen, Rss, PlayCircle, Radio, Search as Glass, Settings as Gear, Trophy, Tv, X, type LucideIcon } from 'lucide-react';
import { installDialogKeys } from '@/theme/dialog-keys.js';
import { get, post, putSettings, type Pick, type SettingsBundle } from './api';
import { Join, NoDatabase, SignIn } from './Gate';
import Games from './Games';
import Library from './Library';
import Live from './Live';
import Paper from './Paper';
import Reader from './Reader';
import Search, { SearchBar } from './Search';
import Player, { type NowPlaying } from './Player';
import Settings, { applyLook } from './Settings';
import Sports from './Sports';
import Subscriptions from './Subscriptions';
import Watch from './Watch';
import type { PickActions } from './PickCard';
import { useSaved } from './saved';

type Status = { db: boolean; setup: boolean; authed: boolean; error?: string };
const TABS = [
  { id: 'watch', name: 'Watch', Icon: PlayCircle },
  { id: 'subs', name: 'Subscriptions', short: 'Subs', Icon: Tv },
  { id: 'live', name: 'Live', Icon: Radio },
  { id: 'sports', name: 'Sports', Icon: Trophy },
  { id: 'paper', name: 'Paper', Icon: Newspaper },
  { id: 'reader', name: 'Reader', Icon: Rss },
  { id: 'games', name: 'Games', Icon: Gamepad2 },
  { id: 'library', name: 'Library', Icon: LibraryIcon },
] as const satisfies readonly { id: string; name: string; short?: string; Icon: LucideIcon }[];
type TabId = (typeof TABS)[number]['id'];
const MENU_KEY = 'static-menu'; // remembered per device: 'mini' or 'full'
const SEARCH_HASH = 'search=';
const isTab = (v: string): v is TabId => TABS.some((t) => t.id === v);

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [bundle, setBundle] = useState<SettingsBundle | null>(null);
  const [tabWanted, setTabState] = useState<TabId>('watch');
  const [invite, setInvite] = useState<string | null>(null); // the secret from an invite link, until it's used or passed over
  const [list, setList] = useState<string | null>(null); // the Library list or the subscribed channel that's open
  const [query, setQuery] = useState(''); // what he searched for; results cover the tab until he picks one
  const [now, setNow] = useState<NowPlaying | null>(null);
  const [settingsAt, setSettingsAt] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [version, setVersion] = useState(0); // bumped when settings or an import change what should show, so Watch reloads
  const [arrived, setArrived] = useState(0); // new videos that came in since he last looked at New
  const [mini, setMini] = useState(false); // the left menu folded down to its icons
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const browseAt = useRef(0); // how far down the page he was when he hit play, so closing the player puts him back

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 3200);
  }, []);

  /** The player sits above the page, so the page starts where the player, and the comments when they're open, end. */
  const playerHeight = () => [...(mainRef.current?.querySelectorAll<HTMLElement>('.playerwrap, .below') || [])].reduce((sum, el) => sum + el.offsetHeight, 0);
  const toPageTop = useCallback(() => {
    browseAt.current = 0;
    mainRef.current?.scrollTo({ top: playerHeight() });
  }, []);

  const setTab = useCallback((t: TabId, openList: string | null = null) => {
    setTabState(t);
    setList(openList);
    setQuery('');
    toPageTop();
    try { history.replaceState(null, '', t === 'watch' ? location.pathname : `#${t}`); } catch { /* fine */ }
  }, [toPageTop]);

  const search = useCallback((q: string) => {
    setQuery(q);
    toPageTop();
    try { history.replaceState(null, '', `#${SEARCH_HASH}${encodeURIComponent(q)}`); } catch { /* fine */ }
  }, [toPageTop]);

  const toggleMenu = useCallback(() => {
    setMini((v) => {
      try { localStorage.setItem(MENU_KEY, v ? 'full' : 'mini'); } catch { /* fine */ }
      return !v;
    });
  }, []);

  const checkStatus = useCallback(() => {
    get<Status>('/api/status').then(setStatus).catch(() => setStatus({ db: false, setup: false, authed: false, error: 'database-unreachable' }));
  }, []);

  useEffect(() => {
    installDialogKeys();
    try { setMini(localStorage.getItem(MENU_KEY) === 'mini'); } catch { /* fine */ }
    checkStatus();
    setInvite(new URLSearchParams(location.search).get('invite'));
    const hash = location.hash.slice(1).replace(/^football$/, 'sports'); // the tab's old name, in case it's bookmarked
    if (isTab(hash)) setTabState(hash);
    else if (hash.startsWith(SEARCH_HASH)) { try { setQuery(decodeURIComponent(hash.slice(SEARCH_HASH.length))); } catch { /* a mangled link */ } }
    const signedOut = () => setStatus((s) => (s ? { ...s, authed: false } : s));
    window.addEventListener('static:signed-out', signedOut);
    return () => window.removeEventListener('static:signed-out', signedOut);
  }, [checkStatus]);

  useEffect(() => {
    if (!status?.authed || invite) return;
    get<SettingsBundle>('/api/settings').then((b) => {
      setBundle(b);
      applyLook(b.settings.theme, b.settings.clean);
      if (!b.settings.setupDone) setSettingsAt('customize');
    }).catch(() => undefined);
    const p = new URLSearchParams(location.search).get('twitch');
    if (p) {
      toast(/^\d+$/.test(p) ? `Pulled in ${p} Twitch channels` : p === 'not-set-up' ? 'Add your Twitch keys first.' : "Twitch didn't finish. Try again.");
      setTab('live');
      history.replaceState(null, '', '/#live');
    }
  }, [status?.authed, invite, toast, setTab]);

  // Then quietly pull in anything new since the last visit. Someone new picks their shelves first, so Static looks for the right things.
  const ready = !!status?.authed && !!bundle?.settings.setupDone;
  useEffect(() => {
    if (!ready) return;
    post<any>('/api/refresh', { only: 'videos' }).then((r) => {
      const found = (r.gather?.uploads?.videos || 0) + (r.gather?.search?.videos || 0);
      if (found > 0) setArrived(found);
    }).catch(() => undefined);
    post<any>('/api/refresh', { only: 'paper' }).then((r) => {
      if (r.feeds?.added > 0) window.dispatchEvent(new Event('static:paper-updated'));
    }).catch(() => undefined);
  }, [ready, toast]);

  const closeSettings = useCallback(() => {
    setSettingsAt(null);
    if (!bundle || bundle.settings.setupDone) return;
    putSettings({ setupDone: true })
      .then((r) => { if (r) setBundle((b) => (b ? { ...b, ...r } : b)); }).catch((e) => toast((e as Error).message));
  }, [bundle, toast]);
  const leaveInvite = useCallback(() => {
    history.replaceState(null, '', location.pathname);
    setInvite(null);
    setBundle(null);
    checkStatus();
  }, [checkStatus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === ',') { e.preventDefault(); setSettingsAt((s) => s || 'look'); }
      if (e.key === 'b' || e.key === 'B') { e.preventDefault(); toggleMenu(); }
      if (e.key === 'k' || e.key === 'K') { e.preventDefault(); setPalette((v) => !v); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleMenu]);

  const start = useCallback((n: NowPlaying) => {
    const main = mainRef.current;
    if (main && main.scrollTop >= playerHeight()) browseAt.current = main.scrollTop - playerHeight();
    setNow(n);
    main?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);
  const play = useCallback((pick: Pick, queue: Pick[]) => {
    start(pick.live ? { kind: 'ytlive', id: pick.id, title: pick.title, channel: pick.channelTitle } : { kind: 'video', pick, queue });
  }, [start]);
  const closePlayer = useCallback(() => {
    const main = mainRef.current;
    const past = main ? main.scrollTop - playerHeight() : 0;
    const back = past >= 0 ? past : browseAt.current;
    setNow(null);
    requestAnimationFrame(() => main?.scrollTo({ top: back }));
  }, []);
  const gone = useCallback((id: string, channelId?: string) => {
    window.dispatchEvent(new CustomEvent('static:gone', { detail: { id, channelId } }));
  }, []);

  if (!status) return <div className="gate"><span className="spinner" /></div>;
  if (!status.db) return <NoDatabase reason={status.error} />;
  if (invite && status.setup) return <Join token={invite} onDone={leaveInvite} />;
  if (!status.setup || !status.authed) return <SignIn firstRun={!status.setup} onDone={checkStatus} />;
  if (!bundle) return <div className="gate"><span className="spinner" /></div>;

  const actions: PickActions = { play, gone, toast };
  const openSettings = (section: string) => setSettingsAt(section);
  const { settings } = bundle;
  const shown = TABS.filter((t) => !settings.hiddenTabs.includes(t.id));
  const tabs = shown.length ? shown : [...TABS];
  const tab = tabs.some((t) => t.id === tabWanted) ? tabWanted : tabs[0].id; // the open page was just switched off
  const commands = [
    ...tabs.map((t) => ({ name: `Go to ${t.name}`, Icon: t.Icon, run: () => setTab(t.id) })),
    { name: 'Settings', Icon: Gear, run: () => setSettingsAt('look') },
    { name: 'Settings: add your YouTube key or import', Icon: Gear, run: () => setSettingsAt('sources') },
    { name: 'Customize what shows up', Icon: Gear, run: () => setSettingsAt('customize') },
    { name: 'Taste quiz: tune your picks', Icon: Gear, run: () => setSettingsAt('quiz') },
    ...(now ? [{ name: 'Close the player', Icon: X, run: closePlayer }] : []),
    { name: mini ? 'Open the left menu' : 'Fold the left menu', Icon: mini ? PanelLeftOpen : PanelLeftClose, run: toggleMenu },
  ];

  return (
    <div className={`shell${mini ? ' mini' : ''}`}>
      <aside className="side">
        <div className="sidetop">
          <div className="brand"><span className="dot" /> Static</div>
          <button className="iconbtn" onClick={toggleMenu} aria-expanded={!mini} aria-label={mini ? 'Open the menu' : 'Fold the menu'} title={`${mini ? 'Open' : 'Fold'} the menu (Ctrl+B)`}>
            {mini ? <PanelLeftOpen className="icon" /> : <PanelLeftClose className="icon" />}
          </button>
        </div>
        {tabs.map(({ id, name, Icon }) => (
          <button key={id} className={`navbtn${tab === id && !query && !(list && id === 'library') ? ' on' : ''}`} aria-current={tab === id && !query ? 'page' : undefined} onClick={() => setTab(id)} aria-label={name} title={mini ? name : undefined}><Icon className="icon" /> <span>{name}</span></button>
        ))}
        {!mini && tabs.some((t) => t.id === 'library') && <SideLists open={tab === 'library' && !query ? list : null} onOpen={(id) => setTab('library', id)} />}
        <span className="grow" />
        <button className="navbtn" onClick={() => setSettingsAt('look')} aria-label="Settings" title={mini ? 'Settings' : undefined}><Gear className="icon" /> <span>Settings</span></button>
      </aside>

      <main className="main" ref={mainRef}>
        {now && (
          <Player now={now} autoplay={settings.autoplay} onPlay={(pick, queue) => setNow({ kind: 'video', pick, queue })} onClose={closePlayer} toast={toast}
            onWatched={(id) => gone(id)} />
        )}
        <div className="topbar">
          <div className="brand"><span className="dot" /> Static</div>
          <SearchBar query={query} onSearch={search} onClear={() => { if (query) setTab(tab); }} />
          <button className="iconbtn" onClick={() => setSettingsAt('look')} aria-label="Settings"><Gear className="icon" /></button>
        </div>
        {query && <Search key={query} query={query} actions={actions} playLive={start} hasKey={bundle.has.youtubeKey} openSettings={openSettings} />}
        {!query && tab === 'watch' && <Watch actions={actions} version={version} arrived={arrived} onNewSeen={() => setArrived(0)} openSettings={openSettings} />}
        {!query && tab === 'subs' && <Subscriptions actions={actions} open={list} onOpen={(id) => setTab('subs', id)} openSettings={openSettings} />}
        {!query && tab === 'live' && <Live playLive={start} openSettings={openSettings} tz={settings.tz} />}
        {!query && tab === 'sports' && <Sports settings={settings} actions={actions} openSettings={openSettings} />}
        {!query && tab === 'paper' && <Paper actions={actions} openSettings={openSettings} tz={settings.tz} />}
        {!query && tab === 'reader' && <Reader toast={toast} openSettings={openSettings} />}
        {!query && tab === 'games' && <Games toast={toast} openSettings={openSettings} />}
        {!query && tab === 'library' && <Library actions={actions} open={list} onOpen={(id) => setTab('library', id)} />}
        <div className="phonenav phone-only">
          <nav className="bottomnav">
            {tabs.map(({ id, name, Icon, ...t }) => (
              <button key={id} className={tab === id && !query ? 'on' : ''} onClick={() => setTab(id)} aria-label={name}><Icon className="icon" /><span>{'short' in t ? t.short : name}</span></button>
            ))}
          </nav>
        </div>
      </main>

      {settingsAt && (
        <Settings bundle={bundle} tabs={TABS.map(({ id, name }) => ({ id, name }))} section={settingsAt} onSection={setSettingsAt} onChange={setBundle} toast={toast}
          onClose={closeSettings} onDataChanged={() => setVersion((v) => v + 1)} />
      )}
      {palette && <Palette commands={commands} onSearch={search} onClose={() => setPalette(false)} />}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </div>
  );
}

const LISTS_SHOWN = 6;
/** Under Library in the left menu: the saved lists, one click away. */
function SideLists({ open, onOpen }: { open: string | null; onOpen: (id: string) => void }) {
  const { lists } = useSaved();
  const row = (id: string, name: string, Icon: LucideIcon) => (
    <button key={id} className={`navbtn sub${open === id ? ' on' : ''}`} aria-current={open === id ? 'page' : undefined} onClick={() => onOpen(id)}><Icon className="icon" /> <span>{name}</span></button>
  );
  return (
    <div className="sidelists">
      {row('later', 'Watch Later', Clock)}
      {(lists || []).slice(0, LISTS_SHOWN).map((l) => row(l.id, l.name, l.id === 'favorites' ? Heart : ListVideo))}
    </div>
  );
}

type Command = { name: string; Icon: LucideIcon; run: () => void };

/** Ctrl+K: type a few letters and press Enter. Whatever he typed can also go straight to a search. */
function Palette({ commands, onSearch, onClose }: { commands: Command[]; onSearch: (q: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const text = q.trim();
  const shown: Command[] = commands.filter((c) => c.name.toLowerCase().includes(text.toLowerCase()));
  if (text) shown.push({ name: `Search YouTube and Twitch for "${text}"`, Icon: Glass, run: () => onSearch(text) });
  const run = (c: Command) => { onClose(); c.run(); };
  const step = (n: number) => setAt((i) => (i + n + shown.length) % shown.length);
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog palette" role="dialog" aria-label="Commands">
        <input autoFocus type="text" placeholder="Go somewhere or search" aria-label="Command" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && shown[at]) { e.preventDefault(); run(shown[at]); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
            else if (e.key === 'Escape') onClose();
          }} />
        <div className="palette-list">
          {shown.map((c, i) => (
            <button key={c.name} ref={(el) => { if (i === at) el?.scrollIntoView({ block: 'nearest' }); }} className={`navbtn${i === at ? ' on' : ''}`} onMouseMove={() => setAt(i)} onClick={() => run(c)}>
              <c.Icon className="icon" /> {c.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
