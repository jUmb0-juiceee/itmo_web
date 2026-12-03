import {createError, defineEventHandler, getCookie, getRequestURL, sendRedirect, setHeader, setResponseStatus} from 'h3';
import {identity, SESSION_COOKIE, sessionTask} from '../utils/session';
import {requestContext, statusOf} from '../utils/transport';
import {canAccess, requiredRole} from '../../app/core/auth/access-rules';

export default defineEventHandler(async event => {
  const url = getRequestURL(event), path = url.pathname;
  if (path === '/') return sendRedirect(event, '/students', 302);
  if (path.startsWith('/api/') || path.startsWith('/_analog/') || path.startsWith('/assets/') || ['/healthz', '/forrest_logo.png', '/forest.svg', '/stars.svg', '/favicon.ico'].includes(path)) return;
  if (path.endsWith('/')) return sendRedirect(event, (path.replace(/\/+$/, '') || '/').replace(/^\/+/, '/') + url.search, 308);
  if (/\.[a-z0-9]+$/i.test(path) || path.startsWith('/.')) throw createError({statusCode: 404, message: 'Not found'});
  setHeader(event, 'Cache-Control', 'private, no-store');
  setHeader(event, 'Vary', 'Cookie');
  const required = requiredRole(path);
  const context = await requestContext(event);
  let user;
  if (getCookie(event, SESSION_COOKIE)) {
    try { user = await sessionTask(event, false, session => identity(event, session)); }
    catch (error: unknown) {
      if (statusOf(error) !== 401 && required) {
        return sendRedirect(event, '/connection?returnUrl=' + encodeURIComponent(path + url.search), 302);
      }
    }
  }
  event.node.req.lr6 = {user: user || null, context};
  if (required && !user) return sendRedirect(event, '/login?returnUrl=' + encodeURIComponent(path + url.search), 302);
  if (required && user && !canAccess(user.role, required))
    return sendRedirect(event, '/forbidden', 302);
  if (path === '/connection') setResponseStatus(event, 503);
  if (path === '/forbidden') setResponseStatus(event, 403);
  if (!/^\/(?:|login|register|profile|admin|forbidden|connection|students(?:\/new|\/[^/]+(?:\/edit)?)?)$/.test(path)) setResponseStatus(event, 404);
});
