import {createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createError, deleteCookie, getCookie, getHeader, setCookie, type H3Event} from 'h3';

export const SESSION_COOKIE = '__Host-lr5_session';
export const REFRESH_COOKIE = '__Secure-lr5_refresh';
export const CSRF_COOKIE = '__Secure-lr5_csrf';
const cookieOptions = {httpOnly: true, secure: true, sameSite: 'strict' as const};
const queues = new Map<string, Promise<unknown>>();
const ttl = 7 * 24 * 3600;
export interface Session {
  id: string; csrf?: string; access?: string; refresh?: string; accessUntil?: number; until: number;
  user?: {id: number; username: string; email: string; role: 'USER' | 'ADMIN'};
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
    return session.until > Date.now() ? session : undefined;
  } catch (error: any) {
    if (error.code === 'ENOENT' || error.statusCode === 401) return undefined;
    throw error;
  }
}
async function save(session: Session) {
  const destination = file(session.id);
  await mkdir(resolve(destination, '..'), {recursive: true, mode: 0o700});
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(session)), cipher.final()]);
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
  let id = getCookie(event, SESSION_COOKIE);
  if (!id || !/^[a-f0-9]{64}$/.test(id)) {
    if (!create) throw createError({statusCode: 401, message: 'Authentication required'});
    id = randomBytes(32).toString('hex');
    setCookie(event, SESSION_COOKIE, id, {...cookieOptions, path: '/', maxAge: ttl});
  }
  return locked(id, async () => {
    let session = await load(id!);
    if (!session) {
      if (!create) throw createError({statusCode: 401, message: 'Session expired'});
      session = {id: id!, until: Date.now() + ttl * 1000};
    }
    try { return await task(session); } finally { await save(session); }
  });
}
export function csrf(event: H3Event, session: Session): string {
  const nonce = session.csrf ||= randomBytes(24).toString('base64url');
  const token = nonce + '.' + createHmac('sha256', key()).update(session.id + ':' + nonce).digest('base64url');
  setCookie(event, CSRF_COOKIE, token, {...cookieOptions, path: '/api/auth'});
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
const backend = () => (process.env['JAVA_API_URL'] || 'http://127.0.0.1:8083').replace(/\/$/, '');
export async function java(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(backend() + path, {...init, signal: AbortSignal.timeout(15000)});
}
export async function javaAuth(action: string, body?: unknown, refresh?: string): Promise<Response> {
  const response = await java('/api/auth/csrf');
  if (!response.ok) throw createError({statusCode: 503, message: 'Authentication service unavailable'});
  const {token} = await response.json();
  return java('/api/auth/' + action, {method: 'POST', headers: {
    'Content-Type': 'application/json', 'X-XSRF-TOKEN': token,
    Cookie: `${CSRF_COOKIE}=${token}` + (refresh ? `; ${REFRESH_COOKIE}=${refresh}` : ''),
  }, body: body === undefined ? undefined : JSON.stringify(body)});
}
export async function accept(event: H3Event, session: Session, response: Response) {
  if (!response.ok) {
    const data = await response.json().catch(() => ({error: 'Authentication failed'}));
    throw createError({statusCode: response.status, message: data.error, data});
  }
  const result = await response.json();
  const cookies = response.headers.getSetCookie();
  const refresh = cookies.find(value => value.startsWith(REFRESH_COOKIE + '='))?.split(';')[0].slice(REFRESH_COOKIE.length + 1);
  if (!refresh) throw new Error('Java did not return a refresh cookie');
  session.access = result.accessToken; session.refresh = refresh; session.user = result.user;
  session.accessUntil = Date.now() + result.expiresIn * 1000;
  session.until = Date.now() + result.refreshExpiresIn * 1000;
  setCookie(event, REFRESH_COOKIE, refresh, {...cookieOptions, path: '/api/auth', maxAge: result.refreshExpiresIn});
  return result;
}
export async function login(event: H3Event, previous: Session, body: unknown) {
  const response = await javaAuth('login', body);
  const next: Session = {id: randomBytes(32).toString('hex'), until: Date.now() + ttl * 1000};
  const result = await accept(event, next, response);
  await save(next);
  previous.access = undefined; previous.refresh = undefined; previous.user = undefined;
  setCookie(event, SESSION_COOKIE, next.id, {...cookieOptions, path: '/', maxAge: ttl});
  return result;
}
export async function rotate(event: H3Event, session: Session) {
  if (!session.refresh) throw createError({statusCode: 401, message: 'Authentication required'});
  const response = await javaAuth('refresh', undefined, session.refresh);
  if (response.status === 401) { session.access = undefined; session.refresh = undefined; session.user = undefined; }
  return accept(event, session, response);
}
export async function access(event: H3Event, session: Session) {
  if (!session.access || (session.accessUntil || 0) <= Date.now() + 500) await rotate(event, session);
  return session.access!;
}
export async function identity(event: H3Event, session: Session) {
  let token = await access(event, session);
  let response = await java('/api/auth/me', {headers: {Authorization: 'Bearer ' + token}});
  if (response.status === 401) { await rotate(event, session); response = await java('/api/auth/me', {headers: {Authorization: 'Bearer ' + session.access}}); }
  if (!response.ok) throw createError({statusCode: response.status, message: 'Cannot verify session'});
  session.user = await response.json();
  return session.user!;
}
export async function logout(event: H3Event, session: Session) {
  if (session.refresh) {
    const response = await javaAuth('logout', undefined, session.refresh);
    if (!response.ok) throw createError({statusCode: response.status, message: 'Logout failed'});
  }
  session.user = undefined; session.access = undefined; session.refresh = undefined;
  deleteCookie(event, REFRESH_COOKIE, {...cookieOptions, path: '/api/auth'});
  deleteCookie(event, SESSION_COOKIE, {...cookieOptions, path: '/'});
  deleteCookie(event, CSRF_COOKIE, {...cookieOptions, path: '/api/auth'});
}
