'use client';
import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { post, settingsSaved, type Settings, type SettingsBundle, type Topic } from './api';

export type SaveFn = (patch: Partial<Settings>) => Promise<void>;
export type TabInfo = { id: string; name: string };
type HideKey = 'hiddenTabs' | 'hiddenTopics' | 'hiddenSections';

/** A shelf from just a name: videos with that word go on it, and Static searches YouTube for it. */
export function AddShelf({ topics, save }: { topics: Topic[]; save: (topics: Topic[]) => void }) {
  const [name, setName] = useState('');
  return (
    <form className="inline" onSubmit={(e) => {
      e.preventDefault();
      const id = name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24) || `shelf${topics.length}`;
      if (!name.trim() || topics.some((t) => t.id === id)) return;
      save([...topics, { id, name: name.trim(), keywords: [name.trim().toLowerCase()], queries: [name.trim().toLowerCase()], minMinutes: 8 }]);
      setName('');
    }}>
      <input type="text" placeholder="New shelf name, like Woodworking" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn" disabled={!name.trim()}>Add shelf</button>
    </form>
  );
}

export function AddChannel({ toast, onAdded }: { toast: (m: string) => void; onAdded: () => void }) {
  const [channel, setChannel] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form className="inline" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      try { const r = await post<any>('/api/channels', { input: channel }); toast(`Added ${r.channel.title}`); setChannel(''); onAdded(); }
      catch (err) { toast((err as Error).message); }
      setBusy(false);
    }}>
      <input type="text" placeholder="Paste a channel link or @handle" value={channel} onChange={(e) => setChannel(e.target.value)} />
      <button className="btn" disabled={!channel.trim() || busy}>{busy ? <span className="spinner" /> : null} Add</button>
    </form>
  );
}

function Switches({ items, hidden, onChange, keepOne }: { items: TabInfo[]; hidden: string[]; onChange: (hidden: string[]) => void; keepOne?: boolean }) {
  const on = items.filter((i) => !hidden.includes(i.id));
  return (
    <div className="switches">
      {items.map((i) => {
        const checked = !hidden.includes(i.id);
        return (
          <div className="listrow" key={i.id}>
            <span className={`name${checked ? '' : ' muted'}`}>{i.name}</span>
            <label className="toggle">
              <input type="checkbox" aria-label={i.name} checked={checked} disabled={keepOne && checked && on.length === 1}
                onChange={(e) => onChange(e.target.checked ? hidden.filter((h) => h !== i.id) : [...hidden, i.id])} />
              <span />
            </label>
          </div>
        );
      })}
    </div>
  );
}

type Props = { bundle: SettingsBundle; tabs: TabInfo[]; save: SaveFn; onDataChanged: () => void; onSection: (s: string) => void; onDone: () => void; toast: (m: string) => void };

/** What shows up in this person's Static. New people land here first. */
export default function Customize({ bundle, tabs, save, onDataChanged, onSection, onDone, toast }: Props) {
  const s = bundle.settings;
  const first = !s.setupDone;
  const changed = useRef(false);
  const reload = useRef(onDataChanged);
  reload.current = onDataChanged;
  // The pages behind reload once, on the way out. Every reload counts as having been shown those picks, so not per switch.
  useEffect(() => () => {
    if (!changed.current) return;
    changed.current = false;
    settingsSaved().then(() => {
      reload.current();
      window.dispatchEvent(new Event('static:paper-updated'));
    });
  }, []);
  const set = (key: HideKey, hidden: string[]) => {
    if (key !== 'hiddenTabs') changed.current = true;
    save({ [key]: hidden });
  };
  const paper = bundle.sections.filter((x) => !x.page);
  const games = bundle.sections.filter((x) => x.page === 'games');
  return (
    <>
      <h3>{first ? `Welcome${bundle.me.name ? `, ${bundle.me.name}` : ''}` : 'Customize'}</h3>
      <p className="muted">{first
        ? 'This is your own Static. Switch off what you don\u2019t care about and add what you do. Nobody else sees your choices, and you can change them any time in Settings.'
        : 'Pick what shows up in your Static. Switched-off things come back just as they were when you switch them on again.'}</p>

      <div className="setcard">
        <div className="grow"><div className="ptitle">Tune it to you</div><div className="muted">A two-minute quiz about what you like. Your picks follow the answers.</div></div>
        <button className="btn soft" onClick={() => onSection('quiz')}><Sparkles className="icon" /> {s.taste.at ? 'Retake the quiz' : 'Take the quiz'}</button>
      </div>

      <h4>Videos</h4>
      <p className="muted">Each one is a row on the Watch page. Switch one off and its videos stay out of your picks too.</p>
      <Switches items={s.topics} hidden={s.hiddenTopics} onChange={(h) => set('hiddenTopics', h)} />
      <div className="spaced"><AddShelf topics={s.topics} save={(topics) => { changed.current = true; save({ topics }); toast(first ? 'Added. It fills up when you press Done.' : 'Added. It fills up with the next update.'); }} /></div>

      <h4>Add a YouTube channel you like</h4>
      <AddChannel toast={toast} onAdded={() => { changed.current = true; }} />

      <h4>Pages</h4>
      <Switches items={tabs} hidden={s.hiddenTabs} keepOne onChange={(h) => set('hiddenTabs', h)} />

      <h4>Paper sections</h4>
      <Switches items={paper} hidden={s.hiddenSections} onChange={(h) => set('hiddenSections', h)} />
      <h4>Games news</h4>
      <Switches items={games} hidden={s.hiddenSections} onChange={(h) => set('hiddenSections', h)} />

      <h4>More</h4>
      <div className="inline">
        <button className="btn" onClick={() => onSection('sports')}>Sports and teams</button>
        <button className="btn" onClick={() => onSection('look')}>Theme</button>
        <button className="btn" onClick={() => onSection('picks')}>Fine-tune shelves</button>
        <button className="btn" onClick={() => onSection('paper')}>Weather and news feeds</button>
      </div>
      {first && <div className="inline spaced"><span className="grow" /><button className="btn primary large" onClick={onDone}>Done, show me my Static</button></div>}
    </>
  );
}
