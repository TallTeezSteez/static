import type { Db, Settings, Taste, Topic } from './types';

// What the taste quiz (Settings > Taste quiz) learns, and how that steers the picks.

export const NO_TASTE: Taste = { love: [], length: 'any', age: 'any', at: '' };

export const LENGTHS = ['any', 'short', 'medium', 'long'] as const;
export const AGES = ['any', 'fresh', 'older'] as const;

/** Topics the quiz asks about on top of the shelves someone already has. One they answer becomes a shelf. */
export const EXTRA_SHELVES: Topic[] = [
  { id: 'comedy', name: 'Comedy', minMinutes: 5, keywords: ['stand-up', 'stand up comedy', 'standup', 'comedian', 'comedy', 'sketch', 'improv'], queries: ['stand up comedy full special', 'comedy sketch', 'comedian podcast funny'] },
  { id: 'music', name: 'Music', minMinutes: 3, keywords: ['official video', 'music video', 'live performance', 'concert', 'album', 'guitar', 'tiny desk', 'live session'], queries: ['live session full performance', 'full concert', 'the making of an album'] },
  { id: 'science', name: 'Science & space', minMinutes: 8, keywords: ['science', 'space', 'nasa', 'physics', 'astronomy', 'black hole', 'universe', 'telescope', 'rocket', 'spacex', 'chemistry', 'biology'], queries: ['space documentary', 'physics explained', 'rocket launch explained'] },
  { id: 'history', name: 'History', minMinutes: 10, keywords: ['history', 'ancient', 'medieval', 'roman empire', 'world war', 'ww2', 'wwii', 'civil war', 'archaeology'], queries: ['history documentary', 'ancient history explained', 'world war 2 documentary'] },
  { id: 'military', name: 'Military & aviation', minMinutes: 8, keywords: ['military', 'navy', 'air force', 'marines', 'fighter jet', 'aircraft', 'aviation', 'pilot', 'plane crash', 'submarine', 'aircraft carrier'], queries: ['military aviation documentary', 'air crash investigation', 'fighter jet pilot interview'] },
  { id: 'cooking', name: 'Cooking & BBQ', minMinutes: 5, keywords: ['recipe', 'cooking', 'cook', 'chef', 'kitchen', 'bbq', 'barbecue', 'brisket', 'grilling', 'smoker', 'restaurant'], queries: ['bbq smoked brisket recipe', 'chef cooks at home', 'best restaurant kitchen'] },
  { id: 'making', name: 'Woodworking & making', minMinutes: 8, keywords: ['woodworking', 'welding', 'machining', 'blacksmith', 'workshop', '3d printing', '3d printer', '3d printed', 'cnc', 'diy'], queries: ['woodworking project build', 'metal fabrication build', '3d printing project'] },
  { id: 'home', name: 'Houses & building', minMinutes: 8, keywords: ['house build', 'home build', 'renovation', 'remodel', 'cabin', 'homestead', 'construction', 'tiny house', 'plumbing', 'electrician'], queries: ['cabin build start to finish', 'home renovation', 'house construction explained'] },
  { id: 'cars', name: 'Cars & racing', minMinutes: 8, keywords: ['car review', 'supercar', 'formula 1', 'f1', 'nascar', 'drag race', 'horsepower', 'turbo', 'car build', 'rally', 'motorcycle'], queries: ['car review', 'project car build', 'formula 1 race analysis'] },
  { id: 'survival', name: 'Survival & bushcraft', minMinutes: 10, keywords: ['survival', 'bushcraft', 'shelter build', 'off grid', 'off-grid', 'winter camping', 'solo camping', 'wilderness'], queries: ['solo winter camping', 'bushcraft shelter build', 'off grid living alaska'] },
  { id: 'nature', name: 'Animals & nature', minMinutes: 8, keywords: ['wildlife', 'animals', 'nature documentary', 'predator', 'shark', 'bears', 'wolves', 'ocean', 'national park'], queries: ['wildlife documentary', 'deep ocean documentary', 'national park documentary'] },
  { id: 'travel', name: 'Travel', minMinutes: 10, keywords: ['travel', 'road trip', 'visiting', 'train ride', 'travel guide', 'expedition'], queries: ['travel documentary', 'road trip film', 'remote places documentary'] },
  { id: 'fitness', name: 'Fitness & health', minMinutes: 8, keywords: ['workout', 'fitness', 'strength training', 'bodybuilding', 'marathon', 'nutrition', 'exercise', 'gym'], queries: ['strength training explained', 'nutrition science explained', 'home workout'] },
  { id: 'movies', name: 'Movies & TV', minMinutes: 8, keywords: ['movie', 'movies', 'film analysis', 'trailer', 'behind the scenes', 'tv show', 'box office', 'video essay', 'cinema'], queries: ['movie analysis video essay', 'behind the scenes making of film', 'movie review'] },
  { id: 'interviews', name: 'Podcasts & interviews', minMinutes: 20, keywords: ['podcast', 'interview', 'full episode', 'in conversation', 'joe rogan'], queries: ['long form interview', 'podcast full episode', 'interview navy seal'] },
];

const oneOf = <T extends string>(v: unknown, from: readonly T[], or: T): T => (from.includes(v as T) ? (v as T) : or);

/** Forces whatever was sent into a real answer sheet. */
export function cleanTaste(t: any): Taste {
  const love = Array.isArray(t?.love) ? t.love.filter((x: unknown): x is string => typeof x === 'string' && /^[a-z0-9]{1,30}$/.test(x)) : [];
  return {
    love: [...new Set<string>(love)].slice(0, 40),
    length: oneOf(t?.length, LENGTHS, 'any'),
    age: oneOf(t?.age, AGES, 'any'),
    at: typeof t?.at === 'string' && !Number.isNaN(Date.parse(t.at)) ? t.at.slice(0, 30) : '',
  };
}

/** What scoring needs to know about someone. Leaving it out scores a video the way it was before anyone took a quiz. */
export type Tuning = {
  love: Map<string, string>; // shelf id to its name
  length: Taste['length'];
  age: Taste['age'];
  lean: Map<string, number>; // per shelf, from -1 (thumbs down every time) to 1
};

/** Which way someone's thumbs lean on each shelf. A handful of votes only nudges it. */
async function loadLean(db: Db): Promise<Map<string, number>> {
  const r = await db.query<{ topic: string; up: string; down: string }>(
    `select t.topic, count(*) filter (where s.vote > 0) as up, count(*) filter (where s.vote < 0) as down
     from vstate s join videos v on v.id = s.video_id cross join lateral unnest(v.topics) as t(topic)
     where s.vote <> 0 group by t.topic`);
  return new Map(r.rows.map((x) => [x.topic, (Number(x.up) - Number(x.down)) / (Number(x.up) + Number(x.down) + 4)]));
}

export async function loadTuning(db: Db, settings: Settings): Promise<Tuning> {
  const { love, length, age } = settings.taste;
  return { love: new Map(settings.topics.filter((t) => love.includes(t.id)).map((t) => [t.id, t.name])), length, age, lean: await loadLean(db) };
}
