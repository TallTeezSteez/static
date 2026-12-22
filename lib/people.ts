import { createHash, randomBytes } from 'node:crypto';
import type { Db } from './types';
import { createSession, hashPassword, verifyPassword } from './auth';
import { seedFeeds } from './paper';
import { SCHEMA } from './schema';
import { saveSettings } from './settings';

// The owner's data lives in the database's normal tables. Everyone they invite gets a full set of the same tables in
// a Postgres schema of their own, so nobody's picks, history or settings can mix with anyone else's, and the rest of
// the code never has to say whose rows it wants. Keys and the day's YouTube searches stay with the owner (Db.owner).

export type Person = { id: string; name: string };
export type PersonRow = Person & { createdAt: string; lastSeen: string | null };
export type Invite = { name: string; reset: boolean };

const PERSON_ID = /^p_[0-9a-f]{16}$/;
const INVITE_DAYS = 7;
export const MAX_PEOPLE = 10; // everyone shares one free database and one free YouTube key

function schemaOf(id: string): string {
  if (!PERSON_ID.test(id)) throw new Error('bad person id');
  return `"${id}"`;
}

/** A database handle that only sees one person's tables. The setting ends with each transaction, which a shared connection pool needs. */
export function personDb(owner: Db, id: string): Db {
  const schema = schemaOf(id);
  return {
    owner,
    async query(text, params) {
      if (!owner.connect) throw new Error('this database handle cannot open connections');
      const client = await owner.connect();
      let broken = false;
      try {
        await client.query(`begin; set local search_path to ${schema}`);
        const r = await client.query(text, params);
        await client.query('commit');
        return r;
      } catch (e) {
        await client.query('rollback').catch(() => { broken = true; });
        throw e;
      } finally {
        client.release(broken);
      }
    },
  };
}

const ready = new Map<string, Promise<void>>();

/** Brings one person's tables up to date, once per server start, the way ensureMigrated does for the owner's. */
export function ensurePerson(owner: Db, id: string): Promise<void> {
  let p = ready.get(id);
  if (!p) {
    p = personDb(owner, id).query(SCHEMA).then(() => undefined);
    ready.set(id, p);
    p.catch(() => ready.delete(id));
  }
  return p;
}

export function cleanName(input: unknown): string {
  return typeof input === 'string' ? input.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
}
const nameKey = (name: string) => cleanName(name).toLowerCase();
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function getPerson(owner: Db, id: string): Promise<Person | null> {
  const r = await owner.query<Person>('select id, name from people where id = $1', [id]);
  return r.rows[0] || null;
}

export async function listPeople(owner: Db, now: Date): Promise<{ people: PersonRow[]; invites: { id: string; name: string; reset: boolean; expiresAt: string }[] }> {
  const people = await owner.query<any>('select id, name, created_at, last_seen from people order by created_at');
  const invites = await owner.query<any>('select token_hash, name, person, expires_at from invites where used_at is null and expires_at > $1 order by created_at', [now]);
  return {
    people: people.rows.map((p) => ({ id: p.id, name: p.name, createdAt: new Date(p.created_at).toISOString(), lastSeen: p.last_seen ? new Date(p.last_seen).toISOString() : null })),
    invites: invites.rows.map((i) => ({ id: i.token_hash, name: i.name, reset: !!i.person, expiresAt: new Date(i.expires_at).toISOString() })),
  };
}

/** Makes a one-time link's secret. Only its fingerprint is saved, so the link can be shown once and never again. */
export async function createInvite(owner: Db, input: { name?: unknown; person?: unknown }, now: Date): Promise<{ token: string } | { error: string }> {
  let name = cleanName(input.name);
  let person: string | null = null;
  if (input.person !== undefined) {
    const p = await getPerson(owner, String(input.person));
    if (!p) return { error: 'That person is gone.' };
    ({ id: person, name } = p);
    await owner.query('delete from invites where person = $1', [person]);
  } else {
    if (!name) return { error: 'Type a name first.' };
    const n = await owner.query<any>('select count(*) as n, count(*) filter (where name_key = $1) as same from people', [nameKey(name)]);
    if (Number(n.rows[0].same) > 0) return { error: 'Someone with that name is already in. Pick a different one.' };
    if (Number(n.rows[0].n) >= MAX_PEOPLE) return { error: `Static holds ${MAX_PEOPLE} people at most.` };
  }
  const token = randomBytes(24).toString('hex');
  await owner.query('insert into invites (token_hash, name, person, created_at, expires_at) values ($1, $2, $3, $4, $5)',
    [tokenHash(token), name, person, now, new Date(now.getTime() + INVITE_DAYS * 86400_000)]);
  return { token };
}

export async function cancelInvite(owner: Db, id: string): Promise<void> {
  await owner.query('delete from invites where token_hash = $1', [id]);
}

export async function readInvite(owner: Db, token: string, now: Date): Promise<Invite | null> {
  const r = await owner.query<any>('select name, person from invites where token_hash = $1 and used_at is null and expires_at > $2', [tokenHash(token), now]);
  return r.rows[0] ? { name: r.rows[0].name, reset: !!r.rows[0].person } : null;
}

export type Joined = { session: string; name: string } | { error: string; status: number };

/** Uses up an invite: a new person gets their own Static, someone who already has one gets a new password. */
export async function join(owner: Db, input: { token?: unknown; name?: unknown; password?: unknown }, now: Date): Promise<Joined> {
  const token = String(input.token || '');
  const invite = await readInvite(owner, token, now);
  if (!invite) return { error: 'This link was already used or has expired. Ask for a new one.', status: 410 };
  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length < 8) return { error: 'Use at least 8 characters.', status: 400 };
  const name = cleanName(input.name) || invite.name;
  if (!invite.reset && (await owner.query('select 1 from people where name_key = $1', [nameKey(name)])).rows.length) {
    return { error: 'That name is taken. Pick a different one.', status: 409 };
  }
  const pw = await hashPassword(password);
  // claimed in one statement, so two taps on Join can't both use it
  const claim = await owner.query<any>('update invites set used_at = $2 where token_hash = $1 and used_at is null returning person', [tokenHash(token), now]);
  if (!claim.rows[0]) return { error: 'This link was already used or has expired. Ask for a new one.', status: 410 };

  let id: string | null = claim.rows[0].person;
  if (id) {
    const r = await owner.query<any>('update people set salt = $2, hash = $3 where id = $1 returning name', [id, pw.salt, pw.hash]);
    if (!r.rows[0]) return { error: 'That person was removed.', status: 410 };
    await owner.query('delete from sessions where person = $1', [id]);
    await owner.query('delete from kv where key = $1', [failsKey(id)]);
    return { session: await createSession(owner, now, id), name: r.rows[0].name };
  }
  id = `p_${randomBytes(8).toString('hex')}`;
  try {
    await buildPerson(owner, id);
    await owner.query('insert into people (id, name, name_key, salt, hash, created_at) values ($1, $2, $3, $4, $5, $6)', [id, name, nameKey(name), pw.salt, pw.hash, now]);
  } catch (e) {
    // nothing half-made is left behind, and the link still works
    ready.delete(id);
    await owner.query(`drop schema if exists ${schemaOf(id)} cascade`);
    await owner.query('update invites set used_at = null where token_hash = $1', [tokenHash(token)]);
    throw e;
  }
  return { session: await createSession(owner, now, id), name };
}

/**
 * A new person's tables, with something to watch and read from the first minute: the starter channels, what the
 * searches found, and the starter feeds' articles. Nothing that shows what the owner watches, follows, likes or
 * looked up comes along, and copying costs none of the day's YouTube allowance.
 */
async function buildPerson(owner: Db, id: string): Promise<void> {
  const s = schemaOf(id);
  await owner.query(`create schema ${s}`);
  await ensurePerson(owner, id);
  const db = personDb(owner, id);
  await owner.query(
    `insert into ${s}.channels (id, title, source, topic, live_prone)
     select id, title, case when topic is not null then 'default' else 'search' end, topic, live_prone from channels
     where topic is not null or (source = 'search' and not subscribed and not hidden and watch_count = 0 and rating = 0)`);
  const cols = `id, channel_id, channel_title, title, description, published_at, duration_s, views, category_id, tags, embeddable,
    live_state, scheduled_start, topics, source, thumb, made_for_kids, lang, fetched_at`;
  await owner.query(
    `insert into ${s}.videos (${cols}) select ${cols} from videos
     where source <> 'lookup' and channel_id in (select id from ${s}.channels)`);
  await seedFeeds(db);
  await owner.query(
    `insert into ${s}.articles (feed_id, url, title, summary, image, published_at, section, source, fetched_at)
     select mine.id, a.url, a.title, a.summary, a.image, a.published_at, mine.section, a.source, a.fetched_at
     from articles a join feeds f on f.id = a.feed_id join ${s}.feeds mine on mine.url = f.url`);
  await owner.query(`insert into ${s}.kv (key, value) select key, value from kv where key in ('starter:handles', 'classify:version') on conflict (key) do nothing`);
  // the watch words and favorite teams are the owner's own, so a new person starts with none
  await saveSettings(db, { watchWords: [], teams: [], setupDone: false });
}

/** Removes someone and everything in their Static. There is no way back. */
export async function removePerson(owner: Db, id: string): Promise<boolean> {
  if (!PERSON_ID.test(id)) return false;
  const r = await owner.query('delete from people where id = $1 returning id', [id]);
  if (r.rows.length === 0) return false;
  await owner.query('delete from sessions where person = $1', [id]);
  await owner.query('delete from invites where person = $1', [id]);
  await owner.query('delete from kv where key = $1', [failsKey(id)]);
  await owner.query(`drop schema if exists ${schemaOf(id)} cascade`);
  ready.delete(id);
  return true;
}

/** Wrong tries are counted per person, so someone mistyping theirs never locks the owner out. */
export const failsKey = (id: string | null) => (id ? `login:fails:${id}` : 'login:fails');

/** Who a typed name belongs to. */
export async function findByName(owner: Db, name: string): Promise<string | null> {
  const r = await owner.query<{ id: string }>('select id from people where name_key = $1', [nameKey(name)]);
  return r.rows[0]?.id || null;
}

export async function checkPersonPassword(owner: Db, id: string, pw: string): Promise<boolean> {
  const r = await owner.query<{ salt: string; hash: string }>('select salt, hash from people where id = $1', [id]);
  return r.rows[0] ? verifyPassword(pw, r.rows[0]) : false;
}

export async function touchPerson(owner: Db, id: string, now: Date): Promise<void> {
  await owner.query('update people set last_seen = $2 where id = $1', [id, now]);
}

/** Runs a clean-up in everyone's own tables. One person's failing doesn't stop the rest. */
export async function forEachPerson(owner: Db, work: (db: Db) => Promise<void>): Promise<void> {
  const r = await owner.query<{ id: string }>('select id from people');
  for (const { id } of r.rows) {
    try { await ensurePerson(owner, id); await work(personDb(owner, id)); }
    catch (e) { console.error('person', id, e); }
  }
}
