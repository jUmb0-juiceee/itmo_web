import {inject, makeStateKey, TransferState} from '@angular/core';
import {HttpInterceptorFn, HttpResponse} from '@angular/common/http';
import {REQUEST, RESPONSE} from '@analogjs/router/tokens';
import {from, map, of} from 'rxjs';

/** Internal Analog loads; only the public page payload is transferred to hydration. */
export const pageLoadInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.url.includes('/_analog/')) return next(request);
  const incoming = inject(REQUEST, {optional: true});
  const outgoing = inject(RESPONSE, {optional: true});
  const transfer = inject(TransferState);
  const url = new URL(request.urlWithParams, incoming ? 'http://' + incoming.headers.host : window.location.origin);
  const path = url.pathname + url.search;
  const key = makeStateKey<any>('lr5-load:' + path);
  if (!incoming) {
    if (transfer.hasKey(key)) {
      const body = transfer.get(key, null); transfer.remove(key);
      return of(new HttpResponse({body, status: 200, url: request.url}));
    }
    return next(request);
  }
  const fetcher = (globalThis as any).$fetch;
  return from(fetcher.raw(path, {headers: {cookie: incoming.headers.cookie || ''}}) as Promise<any>).pipe(map(response => {
    const body = response._data;
    transfer.set(key, body);
    if (outgoing) {
      if (body?.status >= 400) outgoing.statusCode = body.status;
      const cache = response.headers.get('x-data-cache');
      if (cache) outgoing.setHeader('X-Data-Cache', cache);
      const cookies = response.headers.getSetCookie?.() || [];
      if (cookies.length) {
        const previous = outgoing.getHeader('Set-Cookie');
        outgoing.setHeader('Set-Cookie', [...(Array.isArray(previous) ? previous : previous ? [String(previous)] : []), ...cookies]);
      }
    }
    // Never serialize response headers: Set-Cookie may contain a rotated JWT.
    return new HttpResponse({body, status: 200, url: request.url});
  }));
};
