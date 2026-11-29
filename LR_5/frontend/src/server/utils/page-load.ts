import {getRequestURL, setResponseStatus, type H3Event} from 'h3';
import {identity, sessionTask} from './session';
import {students} from './students';

export async function pageLoad(event: H3Event, kind: 'list' | 'detail' | 'edit', params: Record<string, any>): Promise<any> {
  try {
    return await sessionTask(event, false, async session => {
      const user = await identity(event, session);
      if (kind !== 'list') {
        const id = String(params['isu'] || params['id'] || '');
        if (!/^[0-9]{6}$/.test(id)) return notFound(event);
        return {user, student: await students(event, session, '/api/students/' + id), status: 200};
      }
      const url = getRequestURL(event);
      const query: any = {filters: {}, search: url.searchParams.get('search') || '', sort: url.searchParams.get('sort') || 'isu,asc', page: Number(url.searchParams.get('page') || 1), limit: Number(url.searchParams.get('limit') || 20)};
      for (const key of ['isu', 'fio', 'group', 'dorm', 'room', 'date', 'isForeigner', 'notes']) {
        const value = url.searchParams.get(key);
        if (value !== null && value !== '') query.filters[key] = ['isu', 'dorm', 'room'].includes(key) ? Number(value) : key === 'isForeigner' ? value === 'true' : value;
      }
      const criteria = {...query.filters, search: query.search, sort: query.sort, page: query.page, limit: query.limit};
      const result = Object.keys(query.filters).length > 2
        ? await students(event, session, '/api/students', 'QUERY', criteria)
        : await students(event, session, '/api/students?' + new URLSearchParams(criteria));
      return {user, query, list: result, status: 200};
    });
  } catch (error: any) {
    if (!getRequestURL(event).pathname.includes('/_analog/')) setResponseStatus(event, error.statusCode || 503);
    return {status: error.statusCode || 503, error: error.statusCode === 404 ? 'Студент не найден' : 'Не удалось загрузить данные'};
  }
}
function notFound(event: H3Event) {
  if (!getRequestURL(event).pathname.includes('/_analog/')) setResponseStatus(event, 404);
  return {status: 404, error: 'Студент не найден'};
}
