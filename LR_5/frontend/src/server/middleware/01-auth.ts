import {createError, defineEventHandler, getCookie, getRequestURL, sendRedirect, setHeader, setResponseStatus} from 'h3';
import {identity, SESSION_COOKIE, sessionTask} from '../utils/session';

export default defineEventHandler(async event => {
  const url = getRequestURL(event), path = url.pathname;
  if (path === '/') return sendRedirect(event, '/students', 302);
  if (path.startsWith('/api/') || path.startsWith('/_analog/') || path.startsWith('/assets/') || ['/healthz', '/forrest_logo.png', '/forest.svg', '/stars.svg', '/favicon.ico'].includes(path)) return;
  if (/\.[a-z0-9]+$/i.test(path) || path.startsWith('/.')) throw createError({statusCode: 404, message: 'Not found'});
  setHeader(event, 'Cache-Control', 'private, no-store');
  setHeader(event, 'Vary', 'Cookie');
  const protectedPage = /^\/(students(?:\/|$)|profile$|admin$)/.test(path);
  let user;
  if (getCookie(event, SESSION_COOKIE)) {
    try { user = await sessionTask(event, false, session => identity(event, session)); }
    catch (error: any) {
      if (error.statusCode !== 401 && protectedPage) {
        return sendRedirect(event, '/connection?returnUrl=' + encodeURIComponent(path + url.search), 302);
      }
    }
  }
  (event.node.req as any).lr5 = {user: user || null};
  if (protectedPage && !user) return sendRedirect(event, '/login?returnUrl=' + encodeURIComponent(path + url.search), 302);
  if ((path === '/admin' || path === '/students/new' || /^\/students\/[^/]+\/edit$/.test(path)) && user?.role !== 'ADMIN')
    return sendRedirect(event, '/forbidden', 302);
  if (path === '/connection') setResponseStatus(event, 503);
  if (path === '/forbidden') setResponseStatus(event, 403);
  if (!/^\/(?:|login|register|profile|admin|forbidden|connection|students(?:\/new|\/[^/]+(?:\/edit)?)?)$/.test(path)) setResponseStatus(event, 404);
});
