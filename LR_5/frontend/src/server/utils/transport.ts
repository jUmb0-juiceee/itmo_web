import {createHmac} from 'node:crypto';
import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {createError, getHeader, setHeader, setResponseStatus, type H3Event} from 'h3';
import type {SsrContext} from '../../app/core/api/ssr-context';

let edge: {host: string; addresses: string[]; until: number} | undefined;
const normalize = (value: string) => value.replace(/^::ffff:/, '');
export async function requestContext(event: H3Event): Promise<SsrContext> {
  if (event.context.lr5) return event.context.lr5 as SsrContext;
  const peer = normalize(event.node.req.socket.remoteAddress || '127.0.0.1');
  let address = peer;
  const host = process.env['TRUSTED_EDGE_HOST'];
  if (host) {
    if (!edge || edge.host !== host || edge.until < Date.now()) {
      edge = {host, addresses: (await lookup(host, {all: true})).map(item => normalize(item.address)), until: Date.now() + 5000};
    }
    const forwarded = getHeader(event, 'x-forwarded-for') || '';
    // Only the private Nginx peer may supply this header. Nginx overwrites it.
    if (edge.addresses.includes(peer) && isIP(forwarded)) address = forwarded;
  }
  return event.context.lr5 = {address};
}
export async function java(event: H3Event, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const secret = process.env['FRONTEND_SESSION_SECRET'];
  if (secret) {
    const {address} = await requestContext(event);
    const timestamp = String(Date.now());
    const payload = [timestamp, address, init.method || 'GET', path].join('\n');
    headers.set('X-LR5-Client-IP', address);
    headers.set('X-LR5-Timestamp', timestamp);
    headers.set('X-LR5-Signature', createHmac('sha256', Buffer.from(secret, 'base64')).update(payload).digest('hex'));
  }
  const base = (process.env['JAVA_API_URL'] || 'http://127.0.0.1:8083').replace(/\/$/, '');
  return fetch(base + path, {...init, headers, signal: AbortSignal.timeout(15000)});
}
export async function javaAuth(event: H3Event, action: string, body?: unknown, refresh?: string) {
  const response = await java(event, '/api/auth/csrf');
  if (!response.ok) { copyResponse(event, response); throw createError({statusCode: response.status, message: 'Authentication service unavailable'}); }
  const {token} = await response.json() as {token: string};
  return java(event, '/api/auth/' + action, {method: 'POST', headers: {
    'Content-Type': 'application/json', 'X-XSRF-TOKEN': token,
    Cookie: `__Secure-lr5_csrf=${token}` + (refresh ? `; __Secure-lr5_refresh=${refresh}` : ''),
  }, body: body === undefined ? undefined : JSON.stringify(body)});
}
export function copyResponse(event: H3Event, response: Response) {
  setResponseStatus(event, response.status);
  for (const name of ['allow', 'location', 'retry-after', 'www-authenticate', 'etag', 'content-type']) {
    const value = response.headers.get(name); if (value) setHeader(event, name, value);
  }
}
export function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 503;
}
