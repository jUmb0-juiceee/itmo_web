import {createError, defineEventHandler, getHeader, getRequestURL, readBody, setHeader, setResponseStatus} from 'h3';
import {access, checkCsrf, csrf, identity, java, javaAuth, login, logout, rotate, sessionTask} from '../../utils/session';
import {students} from '../../utils/students';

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
          const response = await javaAuth(action, await readBody(event));
          setResponseStatus(event, response.status);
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
      if (bearer) { const response = await java(path, {headers: {Authorization: bearer}}); setResponseStatus(event, response.status); return response.json(); }
      return await sessionTask(event, false, session => identity(event, session));
    }
    if (!/^\/api\/students(?:\/[0-9]+)?$/.test(path)) throw createError({statusCode: 404, message: 'Unknown API endpoint'});
    if (method === 'OPTIONS') {
      const response = await java(path, {method});
      setResponseStatus(event, response.status);
      if (response.headers.get('allow')) setHeader(event, 'Allow', response.headers.get('allow')!);
      return null;
    }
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
    // A raw Bearer client can use the Java contract directly, without a frontend session.
    const bearer = getHeader(event, 'authorization');
    if (bearer) {
      if (method === 'GET' || method === 'QUERY') {
        const me = await java('/api/auth/me', {headers: {Authorization: bearer}});
        if (!me.ok) { setResponseStatus(event, me.status); return me.json(); }
        const user = await me.json();
        return await students(event, {id: 'bearer-' + user.id, user, access: bearer.replace(/^Bearer /, ''), accessUntil: Date.now() + 1000, until: Date.now() + 1000}, path + url.search, method, body);
      }
      const response = await java(path + url.search, {method, headers: {Authorization: bearer, 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)});
      setResponseStatus(event, response.status);
      for (const header of ['location', 'retry-after', 'allow']) {
        const value = response.headers.get(header); if (value) setHeader(event, header, value);
      }
      if (!['GET', 'HEAD', 'QUERY', 'OPTIONS'].includes(method) && response.ok) {
        const {invalidate} = await import('../../utils/students'); invalidate();
      }
      return response.status === 204 || method === 'HEAD' ? null : response.json();
    }
    if (!['GET', 'HEAD', 'QUERY', 'OPTIONS'].includes(method)) throw createError({statusCode: 401, message: 'Bearer access token required'});
    return await sessionTask(event, false, async session => {
      await identity(event, session);
      const value = await students(event, session, path + url.search, method, body);
      if (method === 'DELETE') setResponseStatus(event, 204);
      if (method === 'POST') setResponseStatus(event, 201);
      return value;
    });
  } catch (error: any) {
    setResponseStatus(event, error.statusCode || 503);
    return error.data?.error ? error.data : {error: error.statusCode ? error.message : 'Сервер временно недоступен', details: {}};
  }
});
