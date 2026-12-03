import {createError, setHeader, type H3Event} from 'h3';
import {access, rotate, type Session} from './session';
import {copyResponse, java} from './transport';

const cache = new Map<string, {until: number; etag: string; body: string}>();
export function invalidate() { cache.clear(); }
function keyFor(path: string, method: string, body?: unknown) {
  const url = new URL(path, 'http://local');
  if (url.pathname !== '/api/students') return url.pathname;
  const values = method === 'QUERY' && body && typeof body === 'object'
    ? Object.entries(body) : [...url.searchParams.entries()];
  const criteria = new Map<string, string>([['page', '1'], ['limit', '20'], ['sort', 'isu,asc']]);
  for (const [key, value] of values) {
    if (value !== null && value !== undefined && String(value).trim() !== '')
      criteria.set(key, key === 'isForeigner' ? String(value).trim().toLowerCase() : String(value).trim());
  }
  return url.pathname + '?' + new URLSearchParams([...criteria].sort(([a], [b]) => a.localeCompare(b)));
}
/** Never serve a cached body before Java authorizes and revalidates the request. */
export async function studentResponse(event: H3Event, path: string, init: RequestInit): Promise<Response> {
  const method = init.method || 'GET';
  const readable = method === 'GET' || method === 'QUERY';
  const key = keyFor(path, method, init.body ? JSON.parse(String(init.body)) : undefined);
  const entry = cache.get(key);
  const headers = new Headers(init.headers);
  const clientConditional = headers.has('If-None-Match');
  if (!clientConditional && readable && entry && entry.until > Date.now()) headers.set('If-None-Match', entry.etag);
  const response = await java(event, path, {...init, headers});
  if (response.status === 304 && entry && !clientConditional) {
    setHeader(event, 'X-Data-Cache', 'HIT');
    return new Response(entry.body, {headers: {'Content-Type': 'application/json', ETag: entry.etag}});
  }
  if (readable && response.ok) {
    const etag = response.headers.get('etag');
    if (etag) {
      const body = await response.text();
      if (cache.size >= 500) cache.delete(cache.keys().next().value!);
      cache.set(key, {until: Date.now() + 15000, etag, body});
      setHeader(event, 'X-Data-Cache', 'MISS');
      return new Response(body, {status: response.status, headers: response.headers});
    }
  }
  if (!readable && !['HEAD', 'OPTIONS'].includes(method) && response.ok) invalidate();
  return response;
}
export async function students<T>(event: H3Event, session: Session, path: string, method = 'GET', body?: unknown): Promise<T> {
  let token = await access(event, session);
  const request = () => studentResponse(event, path, {method, headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)});
  let response = await request();
  if (response.status === 401) { await rotate(event, session); token = session.access!; response = await request(); }
  if (!response.ok) {
    copyResponse(event, response);
    const data = await response.json().catch(() => ({error: 'Request failed'})) as {error: string};
    throw createError({statusCode: response.status, message: data.error, data});
  }
  return response.json() as Promise<T>;
}
