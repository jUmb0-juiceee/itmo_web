import {createError, setHeader, type H3Event} from 'h3';
import {access, java, rotate, type Session} from './session';
let revision = 0;
const cache = new Map<string, {until: number; value: unknown}>();
export function invalidate() { revision++; cache.clear(); }
export async function students(event: H3Event, session: Session, path: string, method = 'GET', body?: unknown) {
  const readable = method === 'GET' || method === 'QUERY';
  const key = JSON.stringify([session.id, session.user?.role, path, method, body]);
  const hit = cache.get(key);
  if (readable && hit && hit.until > Date.now()) { setHeader(event, 'X-Data-Cache', 'HIT'); return hit.value; }
  const version = revision;
  let token = await access(event, session);
  const request = () => java(path, {method, headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)});
  let response = await request();
  if (response.status === 401) { await rotate(event, session); token = session.access!; response = await request(); }
  if (!response.ok) {
    const data = await response.json().catch(() => ({error: 'Request failed'}));
    throw createError({statusCode: response.status, message: data.error, data});
  }
  const value = response.status === 204 ? null : await response.json();
  if (readable && version === revision) {
    if (cache.size > 500) cache.clear();
    cache.set(key, {until: Date.now() + 15000, value});
    setHeader(event, 'X-Data-Cache', 'MISS');
  }
  if (!readable) invalidate();
  return value;
}
