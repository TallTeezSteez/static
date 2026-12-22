import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Db } from './types';
import { kvGet, kvSet } from './db';

export const COOKIE = 'static_session';
const SESSION_DAYS = 30;

type PasswordRecord = { salt: string; hash: string };

function scryptAsync(pw: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(pw, salt, 64, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(pw: string): Promise<PasswordRecord> {
  const salt = randomBytes(16).toString('hex');
  const hash = (await scryptAsync(pw, salt)).toString('hex');
  return { salt, hash };
}

export async function verifyPassword(pw: string, rec: PasswordRecord): Promise<boolean> {
  const got = await scryptAsync(pw, rec.salt);
  const want = Buffer.from(rec.hash, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function hasPassword(db: Db): Promise<boolean> {
  return (await kvGet<PasswordRecord>(db, 'auth')) !== null;
}

export async function setPassword(db: Db, pw: string): Promise<void> {
  await kvSet(db, 'auth', await hashPassword(pw));
}

export async function checkPassword(db: Db, pw: string): Promise<boolean> {
  const rec = await kvGet<PasswordRecord>(db, 'auth');
  return rec ? verifyPassword(pw, rec) : false;
}

/** `person` is who signed in: null for the owner, otherwise the id of someone they invited. */
export async function createSession(db: Db, now: Date, person: string | null = null): Promise<string> {
  const token = randomBytes(32).toString('hex');
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400_000);
  await db.query('insert into sessions (token, created_at, expires_at, person) values ($1, $2, $3, $4)', [token, now, expires, person]);
  await db.query('delete from sessions where expires_at < $1', [now]);
  return token;
}

export async function findSession(db: Db, token: string | undefined, now: Date): Promise<{ person: string | null } | null> {
  if (!token) return null;
  const r = await db.query<{ person: string | null }>('select person from sessions where token = $1 and expires_at > $2', [token, now]);
  return r.rows[0] || null;
}

export async function dropSession(db: Db, token: string | undefined): Promise<void> {
  if (token) await db.query('delete from sessions where token = $1', [token]);
}

export function readCookie(req: Request, name: string): string | undefined {
  const raw = req.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

export function sessionCookie(token: string, secure: boolean): string {
  const maxAge = token ? SESSION_DAYS * 86400 : 0;
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}
