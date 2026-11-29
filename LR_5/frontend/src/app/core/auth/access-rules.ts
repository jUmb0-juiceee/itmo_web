import type {Role} from './auth.models';

export function requiredRole(path: string): Role | null {
  if (path === '/admin' || path === '/students/new' || /^\/students\/[^/]+\/edit$/.test(path)) return 'ADMIN';
  return /^\/(students(?:\/|$)|profile$)/.test(path) ? 'USER' : null;
}
export function canAccess(role: Role, required: Role): boolean { return required === 'USER' || role === 'ADMIN'; }
