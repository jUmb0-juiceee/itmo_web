import {createError, defineEventHandler, getHeader, getRequestURL, readBody, setHeader, setResponseStatus} from 'h3';
import {access, checkCsrf, csrf, identity, login, logout, rotate, sessionTask} from '../../utils/session';
import {copyResponse, java, javaAuth, statusOf} from '../../utils/transport';
import {studentResponse} from '../../utils/students';

export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'private, no-store');
  try {
    const url = getRequestURL(event), path = url.pathname, method = event.method as string;
    if (path === '/api/auth/csrf' && method === 'GET') {
      const origin = getHeader(event, 'origin');
      if (getHeader(event, 'sec-fetch-site') === 'cross-site' || (origin && new URL(origin).host !== getHeader(event, 'host')))
        throw createError({statusCode: 403, message: 'Origin rejected'});
      return await sessionTask(event, true, async session => ({token: csrf(event, session)}));
    }
    if (path.startsWith('/api/auth/') && method === 'POST') {
      return await sessionTask(event, true, async session => {
        checkCsrf(event, session);
        const action = path.slice('/api/auth/'.length);
        if (action === 'register') {
          const response = await javaAuth(event, action, await readBody(event));
          copyResponse(event, response);
          return response.json();
        }
        if (action === 'login') return login(event, session, await readBody(event));
        if (action === 'refresh') return rotate(event, session);
        if (action === 'session') {
          const user = await identity(event, session);
          return {accessToken: await access(event, session), user};
        }
        if (action === 'logout') { await logout(event, session); setResponseStatus(event, 204); return null; }
        throw createError({statusCode: 404, message: 'Unknown authentication endpoint'});
      });
    }
    if (path === '/api/auth/me' && method === 'GET') {
      const bearer = getHeader(event, 'authorization');
      if (bearer) {
        const response = await java(event, path, {headers: {Authorization: bearer}});
        copyResponse(event, response); return response.text();
      }
      return await sessionTask(event, false, session => identity(event, session));
    }
    if (!/^\/api\/students(?:\/[^/]+)?$/.test(path)) throw createError({statusCode: 404, message: 'Unknown API endpoint'});
    // H3 readBody allows only POST/PUT/PATCH/DELETE, whereas the Java API supports QUERY.
    let body: unknown;
    if (method === 'QUERY') {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const part of event.node.req) {
        const chunk = Buffer.from(part); size += chunk.length;
        if (size > 65536) throw createError({statusCode: 413, message: 'Query body is too large'});
        chunks.push(chunk);
      }
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { throw createError({statusCode: 400, message: 'Invalid JSON query'}); }
    } else if (!['GET', 'HEAD', 'DELETE', 'OPTIONS'].includes(method)) body = await readBody(event);

    const proxy = async (token?: string) => {
      const response = await studentResponse(event, path + url.search, {method,
        headers: {...(token ? {Authorization: token} : {}),
          ...(getHeader(event, 'if-none-match') ? {'If-None-Match': getHeader(event, 'if-none-match')!} : {}),
          'Content-Type': getHeader(event, 'content-type') || 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)});
      copyResponse(event, response);
      return response.status === 204 ? null : method === 'HEAD' ? '' : response.text();
    };
    const bearer = getHeader(event, 'authorization');
    if (bearer || method === 'OPTIONS') return await proxy(bearer);
    if (!['GET', 'HEAD', 'QUERY'].includes(method)) throw createError({statusCode: 401, message: 'Bearer access token required'});
    return await sessionTask(event, false, async session => proxy('Bearer ' + await access(event, session)));
  } catch (error: unknown) {
    setResponseStatus(event, statusOf(error));
    const known = error as {data?: {error: string}; message?: string};
    return known.data?.error ? known.data : {error: known.message || 'Service unavailable', details: {}};
  }
});
