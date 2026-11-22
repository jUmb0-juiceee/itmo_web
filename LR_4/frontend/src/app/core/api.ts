declare global {
  interface Window {APP_CONFIG?: {apiBaseUrl: string}}
}

// The launcher supplies this value. Relative /api also works behind a reverse proxy.
export const API_URL = (window.APP_CONFIG?.apiBaseUrl || '/api').replace(/\/$/, '');

export function apiRequest(url: string): boolean {
  return url === API_URL || url.startsWith(API_URL + '/');
}
