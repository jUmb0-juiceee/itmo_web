import {createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {mkdir, readFile, readdir, rename, stat, unlink, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createError, deleteCookie, getCookie, getHeader, setCookie, type H3Event} from 'h3';
import {copyResponse, java, javaAuth, requestContext, statusOf} from './transport';
import type {User, Session as TokenResponse} from '../../app/core/auth/auth.models';

export const SESSION_COOKIE = '__Host-lr6_session';
export const REFRESH_COOKIE = '__Secure-lr6_refresh';
export const CSRF_COOKIE = '__Secure-lr6_csrf';
const cookieOptions = {httpOnly: true, secure: true, sameSite: 'strict' as const};
const queues = new Map<string, Promise<unknown>>();
const anonymousTtl = 15 * 60;
const memory = new Map<string, Pick<Session, 'access' | 'accessUntil' | 'user'>>();
let cleanupStarted = false;
export interface Session {
  id: string; access?: string; refresh?: string; accessUntil?: number; until: number;
  user?: User; deleted?: boolean;
}
function key(): Buffer {
  const value = Buffer.from(process.env['FRONTEND_SESSION_SECRET'] || '', 'base64');
  if (value.length !== 32) throw new Error('FRONTEND_SESSION_SECRET must encode 32 random bytes');
  return value;
}
function file(id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw createError({statusCode: 401, message: 'Invalid session'});
  return resolve(process.env['FRONTEND_SESSION_DIR'] || '.sessions', id + '.json');
}
async function load(id: string): Promise<Session | undefined> {
  try {
    const [iv, tag, body] = JSON.parse(await readFile(file(id), 'utf8'));
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    const session = JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString());
    if (!session.refresh || !Number.isFinite(session.until) || session.until <= Date.now()) { await unlink(file(id)).catch(() => {}); memory.delete(id); return undefined; }
    // Never retain access JWT or a user snapshot on disk, including old-format files.
    return {id, refresh: session.refresh, until: session.until, ...memory.get(id)};
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || statusOf(error) === 401) return undefined;
    throw error;
  }
}
async function save(session: Session) {
  const destination = file(session.id);
  await mkdir(resolve(destination, '..'), {recursive: true, mode: 0o700});
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
  const record = {refresh: session.refresh, until: session.until};
  const body = Buffer.concat([cipher.update(JSON.stringify(record)), cipher.final()]);
  const temporary = destination + '.' + randomBytes(8).toString('hex');
  await writeFile(temporary, JSON.stringify([iv.toString('base64'), cipher.getAuthTag().toString('base64'), body.toString('base64')]), {mode: 0o600});
  await rename(temporary, destination);
}
export async function locked<T>(id: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(id) || Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  queues.set(id, next);
  try { return await next; } finally { if (queues.get(id) === next) queues.delete(id); }
}
export async function sessionTask<T>(event: H3Event, create: boolean, task: (session: Session) => Promise<T>): Promise<T> {
  startCleanup();
  let id = getCookie(event, SESSION_COOKIE);
  const newId = !id || !/^[a-f0-9]{64}$/.test(id);
  if (!id || !/^[a-f0-9]{64}$/.test(id)) {
    if (!create) throw createError({statusCode: 401, message: 'Authentication required'});
    id = randomBytes(32).toString('hex');

  }
  return locked(id, async () => {
    let session = await load(id!);
    if (!session) {
      if (!create) {
        if (isAuthMutation(event)) clearCookies(event);
        throw createError({statusCode: 401, message: 'Session expired'});
      }
      session = {id: id!, until: Date.now() + anonymousTtl * 1000};
    }
    const previous = JSON.stringify({refresh: session.refresh, until: session.until});
    let completed = false;
    try { const result = await task(session); completed = true; return result; } finally {
      if (session.deleted) { await unlink(file(session.id)).catch(() => {}); memory.delete(session.id); }
      else {
        if (session.access) memory.set(session.id, {access: session.access, accessUntil: session.accessUntil, user: session.user});
        if (session.refresh && (previous !== JSON.stringify({refresh: session.refresh, until: session.until}) || create)) await save(session);
        if (newId && !session.refresh && completed) setSessionCookie(event, session);
      }
      if (getCookie(event, REFRESH_COOKIE)) deleteCookie(event, REFRESH_COOKIE, {...cookieOptions, path: '/api/auth'});
    }
  });
}
export function csrf(event: H3Event, session: Session): string {
  const nonce = createHmac('sha256', key()).update('csrf:' + session.id).digest('base64url');
  const token = nonce + '.' + createHmac('sha256', key()).update(session.id + ':' + nonce).digest('base64url');
  if (getCookie(event, CSRF_COOKIE) !== token) setCookie(event, CSRF_COOKIE, token, {...cookieOptions, path: '/api/auth'});
  return token;
}
export function checkCsrf(event: H3Event, session: Session) {
  const origin = getHeader(event, 'origin');
  const expected = getHeader(event, 'host');
  if (origin && new URL(origin).host !== expected) throw createError({statusCode: 403, message: 'Origin rejected'});
  const cookie = getCookie(event, CSRF_COOKIE) || '', header = getHeader(event, 'x-xsrf-token') || '';
  const [nonce, signature] = cookie.split('.');
  const actual = createHmac('sha256', key()).update(session.id + ':' + nonce).digest('base64url');
  if (!header || header !== cookie || !signature || signature.length !== actual.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(actual)))
    throw createError({statusCode: 403, message: 'CSRF token required'});
}
export async function accept(event: H3Event, session: Session, response: Response) {
  if (!response.ok) {
    copyResponse(event, response);
    const data = await response.json().catch(() => ({error: 'Authentication failed'}));
    throw createError({statusCode: response.status, message: data.error, data});
  }
  const result = await response.json() as TokenResponse & {expiresIn: number; refreshExpiresIn: number};
  const cookies = response.headers.getSetCookie();
  const refresh = cookies.find(value => value.startsWith(REFRESH_COOKIE + '='))?.split(';')[0].slice(REFRESH_COOKIE.length + 1);
  if (!refresh) throw new Error('Java did not return a refresh cookie');
  session.access = result.accessToken; session.refresh = refresh; session.user = result.user;
  session.accessUntil = Date.now() + result.expiresIn * 1000;
  const expires = Date.now() + result.refreshExpiresIn * 1000;
  // Rotation must not extend the vault past the original browser cookie lifetime.
  session.until = session.until > 0 ? Math.min(session.until, expires) : expires;
  return result;
}
export async function login(event: H3Event, previous: Session, body: unknown) {
  const response = await javaAuth(event, 'login', body);
  const next: Session = {id: randomBytes(32).toString('hex'), until: 0};
  const result = await accept(event, next, response);
  if (previous.refresh) await javaAuth(event, 'logout', undefined, previous.refresh);
  await save(next);
  memory.set(next.id, {access: next.access, accessUntil: next.accessUntil, user: next.user});
  setSessionCookie(event, next);
  previous.deleted = true;
  return result;
}
export async function rotate(event: H3Event, session: Session) {
  if (!session.refresh) { invalidateSession(event, session); throw createError({statusCode: 401, message: 'Authentication required'}); }
  const response = await javaAuth(event, 'refresh', undefined, session.refresh);
  if (response.status === 401) invalidateSession(event, session);
  return accept(event, session, response);
}
export async function access(event: H3Event, session: Session) {
  if (!session.access || (session.accessUntil || 0) <= Date.now() + 500) await rotate(event, session);
  return session.access!;
}
export async function identity(event: H3Event, session: Session): Promise<User> {
  const context = await requestContext(event);
  if (context.identity?.sessionId === session.id) return context.identity.value;
  const value = verifyIdentity(event, session);
  context.identity = {sessionId: session.id, value};
  return value;
}
async function verifyIdentity(event: H3Event, session: Session): Promise<User> {
  let token = await access(event, session);
  let response = await java(event, '/api/auth/me', {headers: {Authorization: 'Bearer ' + token}});
  if (response.status === 401) { await rotate(event, session); response = await java(event, '/api/auth/me', {headers: {Authorization: 'Bearer ' + session.access}}); }
  if (!response.ok) throw createError({statusCode: response.status, message: 'Cannot verify session'});
  session.user = await response.json();
  return session.user!;
}
export async function logout(event: H3Event, session: Session) {
  if (session.refresh) {
    const response = await javaAuth(event, 'logout', undefined, session.refresh);
    if (!response.ok && response.status !== 401) throw createError({statusCode: response.status, message: 'Logout failed'});
  }
  invalidateSession(event, session);
}
function isAuthMutation(event: H3Event) {
  return event.method === 'POST' && (event.node.req.url || '').split('?')[0].startsWith('/api/auth/');
}
function invalidateSession(event: H3Event, session: Session) {
  session.deleted = true;
  session.user = undefined; session.access = undefined; session.refresh = undefined; session.accessUntil = undefined;
  // Auth writes are serialized by Web Locks. A delayed SSR response must never
  // erase a cookie belonging to a newer login; its redirected bootstrap clears it.
  if (isAuthMutation(event)) clearCookies(event);
}
function clearCookies(event: H3Event) {
  deleteCookie(event, REFRESH_COOKIE, {...cookieOptions, path: '/api/auth'});
  deleteCookie(event, SESSION_COOKIE, {...cookieOptions, path: '/'});
  deleteCookie(event, CSRF_COOKIE, {...cookieOptions, path: '/api/auth'});
}

function setSessionCookie(event: H3Event, session: Session) {
  setCookie(event, SESSION_COOKIE, session.id, {...cookieOptions, path: '/', maxAge: Math.max(0, Math.ceil((session.until - Date.now()) / 1000))});
}
function startCleanup() {
  if (cleanupStarted) return;
  cleanupStarted = true;
  void cleanupSessions().catch(console.error);
  setInterval(() => { void cleanupSessions().catch(console.error); }, 60_000).unref();
}
export async function cleanupSessions() {
  const directory = resolve(process.env['FRONTEND_SESSION_DIR'] || '.sessions');
  for (const name of await readdir(directory).catch(() => [] as string[])) {
    if (/^[a-f0-9]{64}\.json$/.test(name)) {
      const id = name.slice(0, -5);
      await locked(id, async () => {
        try { const record = await load(id); if (!record) memory.delete(id); }
        catch { await unlink(file(id)).catch(() => {}); memory.delete(id); }
      });
    } else if (/^[a-f0-9]{64}\.json\.[a-f0-9]{16}$/.test(name)) {
      const path = resolve(directory, name);
      if (Date.now() - (await stat(path)).mtimeMs > anonymousTtl * 1000) await unlink(path).catch(() => {});
    }
  }
  for (const [id, value] of memory) if ((value.accessUntil || 0) < Date.now()) memory.delete(id);
}
