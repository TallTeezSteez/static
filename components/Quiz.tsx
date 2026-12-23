'use client';
import { useEffect, useRef, useState } from 'react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { formatDuration } from '@/lib/duration';
import { EXTRA_SHELVES } from '@/lib/taste';
import { compact, eventsSent, get, post, sendEvent, settingsSaved, type Pick, type Settings, type SettingsBundle, type Taste } from './api';
import type { SaveFn } from './Customize';
import { sharp } from './thumbs';

type Props = { bundle: SettingsBundle; save: SaveFn; onDataChanged: () => void; onDone: () => void; toast: (m: string) => void };
type Step = 'result' | 'topics' | 'habits' | 'videos';
type Say = 'love' | 'never';

const MIXES = [{ id: 0.2, name: 'Channels I know' }, { id: 0.5, name: 'Half and half' }, { id: 0.8, name: 'Mostly new ones' }];
const LENGTHS: { id: Taste['length']; name: string }[] = [
  { id: 'any', name: 'Any length' }, { id: 'short', name: 'Under 20 minutes' }, { id: 'medium', name: '20 minutes to an hour' }, { id: 'long', name: 'Over an hour' },
];
const AGES: { id: Taste['age']; name: string }[] = [
  { id: 'fresh', name: 'Just came out' }, { id: 'any', name: 'A mix' }, { id: 'older', name: 'Older is fine if it\u2019s good' },
];
const DOTS: Step[] = ['topics', 'habits', 'videos'];

function Choice<T extends string | number>({ ask, items, value, onPick }: { ask: string; items: { id: T; name: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <div className="ask" role="group" aria-label={ask}>
      <b>{ask}</b>
      <div className="choices">
        {items.map((i) => <button key={i.id} className={`btn${i.id === value ? ' soft' : ''}`} aria-pressed={i.id === value} onClick={() => onPick(i.id)}>{i.name}</button>)}
      </div>
    </div>
  );
}

const names = (list: string[]) => list.join(', ');

/** What the answers did, in words. Reads the saved settings, so it's also right on a later visit. */
function Result({ s, onRetake, onDone, justNow }: { s: Settings; onRetake: () => void; onDone: () => void; justNow: boolean }) {
  const love = s.topics.filter((t) => s.taste.love.includes(t.id) && !s.hiddenTopics.includes(t.id)).map((t) => t.name);
  const never = s.topics.filter((t) => s.hiddenTopics.includes(t.id)).map((t) => t.name);
  const rows: [string, string][] = [
    ['More of', names(love) || 'Nothing in particular'],
    ['Never', names(never) || 'Nothing ruled out'],
    ['Length', LENGTHS.find((l) => l.id === s.taste.length)!.name],
    ['Channels', `${Math.round(s.mixNew * 100)}% new to you`],
    ['How new', AGES.find((a) => a.id === s.taste.age)!.name],
  ];
  return (
    <>
      <h3>{justNow ? 'Your picks are tuned' : 'Taste quiz'}</h3>
      <p className="muted">{justNow
        ? 'This is what Static goes by now. Thumbs up and down on any video keep teaching it.'
        : 'This is what your picks go by. Take the quiz again any time your taste changes.'}</p>
      {rows.map(([name, value]) => <div className="field" key={name}><label>{name}</label><span className="answer">{value}</span></div>)}
      <div className="inline spaced">
        <button className="btn" onClick={onRetake}>Retake the quiz</button>
        <span className="grow" />
        <button className="btn primary" onClick={onDone}>Show me my picks</button>
      </div>
    </>
  );
}

/** Three short rounds: topics, habits, then real videos. Each round is saved as he leaves it, so stopping early keeps what's done. */
export default function Quiz({ bundle, save, onDataChanged, onDone, toast }: Props) {
  const s = bundle.settings;
  const first = !s.setupDone;
  const [step, setStep] = useState<Step>(s.taste.at ? 'result' : 'topics');
  const [justNow, setJustNow] = useState(false);
  const topics = [...s.topics, ...EXTRA_SHELVES.filter((x) => !s.topics.some((t) => t.id === x.id))];
  const saved = (): Record<string, Say> => Object.fromEntries([
    ...s.taste.love.map((id) => [id, 'love'] as const), ...s.hiddenTopics.map((id) => [id, 'never'] as const)]);
  const [say, setSay] = useState(saved);
  const [mix, setMix] = useState(s.mixNew);
  const [length, setLength] = useState(s.taste.length);
  const [age, setAge] = useState(s.taste.age);
  const [videos, setVideos] = useState<Pick[] | null>(null);
  const [at, setAt] = useState(0);
  const top = useRef<HTMLDivElement>(null);

  // The pages behind reload once, on the way out, like in Customize.
  const changed = useRef(false);
  const reload = useRef(onDataChanged);
  reload.current = onDataChanged;
  useEffect(() => () => {
    if (!changed.current) return;
    changed.current = false;
    Promise.all([settingsSaved(), eventsSent()]).then(() => reload.current());
  }, []);
  useEffect(() => { top.current?.closest('.setpane')?.scrollTo({ top: 0 }); }, [step]);

  const tap = (id: string, v: Say) => setSay((cur) => {
    const next = { ...cur };
    if (next[id] === v) delete next[id];
    else next[id] = v;
    return next;
  });

  function saveTopics() {
    const added = EXTRA_SHELVES.filter((x) => say[x.id] && !s.topics.some((t) => t.id === x.id));
    const known = [...s.topics, ...added];
    changed.current = true;
    save({
      topics: known,
      hiddenTopics: known.filter((t) => say[t.id] === 'never').map((t) => t.id),
      taste: { ...s.taste, love: known.filter((t) => say[t.id] === 'love').map((t) => t.id), at: new Date().toISOString() },
    });
    // Someone new gets their whole first batch when they leave Settings, so there's nothing to fill yet.
    if (added.length && !first) {
      settingsSaved().then(() => post<any>('/api/refresh', { shelves: added.map((t) => t.id) })).then((r) => {
        const n = r.gather?.search?.videos || 0;
        if (n > 0) { toast(`Found ${n} videos for your new topics`); reload.current(); }
      }).catch(() => undefined); // they fill up with the next update instead
    }
    setStep('habits');
  }

  async function saveHabits() {
    changed.current = true;
    save({ mixNew: mix, taste: { ...s.taste, length, age, at: new Date().toISOString() } });
    setAt(0);
    setVideos(null);
    setStep('videos');
    await settingsSaved();
    const r = await get<{ picks: Pick[] }>('/api/quiz').catch(() => ({ picks: [] }));
    if (r.picks.length) setVideos(r.picks);
    else finish(); // nothing in the catalog yet
  }

  function finish() { setJustNow(true); setStep('result'); }

  function answer(type: 'up' | 'down' | null) {
    if (type) { changed.current = true; sendEvent({ type, videoId: videos![at].id }); }
    if (at + 1 < videos!.length) setAt(at + 1);
    else finish();
  }

  if (step === 'result') return <div ref={top}><Result s={s} justNow={justNow} onDone={onDone} onRetake={() => { setSay(saved()); setMix(s.mixNew); setStep('topics'); }} /></div>;

  const n = DOTS.indexOf(step);
  const v = videos?.[at];
  return (
    <div className="quiz" ref={top}>
      <div className="muted">Part {n + 1} of 3</div>
      {step === 'topics' && (
        <>
          <h3>What are you into?</h3>
          <p className="muted">Thumbs up what you love, thumbs down what you never want to see. Leave the rest alone and it can still show up now and then.</p>
          <div className="tastes">
            {topics.map((t) => (
              <div key={t.id} className={`taste ${say[t.id] || ''}`}>
                <span className="grow">{t.name}</span>
                <button className="iconbtn small" aria-pressed={say[t.id] === 'love'} aria-label={`Love ${t.name}`} onClick={() => tap(t.id, 'love')}><ThumbsUp className="icon" /></button>
                <button className="iconbtn small" aria-pressed={say[t.id] === 'never'} aria-label={`Never show ${t.name}`} onClick={() => tap(t.id, 'never')}><ThumbsDown className="icon" /></button>
              </div>
            ))}
          </div>
          <div className="quizfoot"><span className="grow" /><button className="btn primary" onClick={saveTopics}>Next</button></div>
        </>
      )}
      {step === 'habits' && (
        <>
          <h3>How do you like to watch?</h3>
          <Choice ask="Who should the videos be from?" items={MIXES} value={mix} onPick={setMix} />
          <Choice ask="How long is a good video?" items={LENGTHS} value={length} onPick={setLength} />
          <Choice ask="How new should they be?" items={AGES} value={age} onPick={setAge} />
          <div className="quizfoot"><button className="btn" onClick={() => setStep('topics')}>Back</button><span className="grow" /><button className="btn primary" onClick={saveHabits}>Next</button></div>
        </>
      )}
      {step === 'videos' && (
        <>
          <h3>Would you watch this?</h3>
          {v ? (
            <>
              <div className="progress" role="progressbar" aria-label="Videos rated" aria-valuemin={0} aria-valuemax={videos!.length} aria-valuenow={at}><i style={{ width: `${(at / videos!.length) * 100}%` }} /></div>
              <div className="quizvideo" key={v.id}>
                <div className="thumb">{v.thumb && <img src={sharp(v.thumb)} alt="" />}<span className="dur frost">{formatDuration(v.durationS)}</span></div>
                <b>{v.title}</b>
                <span className="muted">{v.channelTitle}, {compact(v.views)} views</span>
              </div>
              <div className="quizfoot">
                <button className="btn large" onClick={() => answer('down')}><ThumbsDown className="icon" /> No</button>
                <button className="btn large" onClick={() => answer('up')}><ThumbsUp className="icon" /> Yes</button>
                <button className="btn ghost" onClick={() => answer(null)}>Not sure</button>
                <span className="grow" />
                <button className="btn ghost" onClick={finish}>Finish now</button>
              </div>
            </>
          ) : <p className="muted"><span className="spinner" /> Picking some videos to ask about</p>}
        </>
      )}
    </div>
  );
}
