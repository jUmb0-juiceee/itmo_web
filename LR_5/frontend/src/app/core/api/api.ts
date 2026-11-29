export const API_URL = '/api';
export function apiRequest(url: string): boolean { return url === API_URL || url.startsWith(API_URL + '/'); }
