import {getRequestURL, setResponseStatus, type H3Event} from 'h3';
import {identity, sessionTask} from './session';
import {students} from './students';
import {statusOf} from './transport';
import {canAccess, requiredRole} from '../../app/core/auth/access-rules';
import type {PageData} from '../../app/core/students/page-load.models';
import type {Student, StudentFilters, StudentPage, StudentsQuery} from '../../app/core/students/student.models';
import {DEFAULT_STUDENT_SORT} from '../../app/core/students/student.models';

const fields = ['isu', 'fio', 'group', 'dorm', 'room', 'date', 'isForeigner', 'notes'] as const;
export async function pageLoad(event: H3Event, kind: 'list' | 'detail' | 'edit', params: Record<string, unknown>): Promise<PageData> {
  try {
    return await sessionTask(event, false, async session => {
      const user = await identity(event, session);
      if (kind !== 'list') {
        const id = String(params['isu'] || params['id'] || '');
        if (!/^[0-9]{6}$/.test(id)) return failure(event, 404);
        const role = requiredRole('/students/' + id + (kind === 'edit' ? '/edit' : ''));
        if (role && !canAccess(user.role, role)) return failure(event, 403);
        return {user, student: await students<Student>(event, session, '/api/students/' + id), status: 200};
      }
      const raw = Object.fromEntries(getRequestURL(event).searchParams);
      // Send original scalar values to Java; never coerce invalid input into valid filters.
      const criteria: Record<string, string> = {};
      for (const key of [...fields, 'page', 'limit', 'search']) if (key in raw) criteria[key] = raw[key];
      const sort = raw['sort']?.trim() || DEFAULT_STUDENT_SORT;
      criteria['sort'] = sort;
      const useQuery = fields.filter(key => criteria[key]?.trim()).length > 2;
      const read = () => useQuery
        ? students<StudentPage>(event, session, '/api/students', 'QUERY', criteria)
        : students<StudentPage>(event, session, '/api/students?' + new URLSearchParams(criteria));
      let result = await read();
      const lastPage = Math.max(1, result.pagination.total_pages);
      if (result.pagination.page > lastPage) { criteria['page'] = String(lastPage); result = await read(); }
      const filters: StudentFilters = {};
      for (const key of fields) {
        const value = raw[key]?.trim();
        if (value) Object.assign(filters, {[key]: ['isu', 'dorm', 'room'].includes(key) ? Number(value) : key === 'isForeigner' ? value.toLowerCase() === 'true' : value});
      }
      const query: StudentsQuery = {filters, search: raw['search']?.trim() || '', sort, page: result.pagination.page, limit: result.pagination.limit};
      return {user, query, list: result, status: 200};
    });
  } catch (error: unknown) { return failure(event, statusOf(error)); }
}
function failure(event: H3Event, status: number): PageData {
  // Internal load must deliver PageData even when Java failed; the SSR interceptor
  // applies its status to the outer document, and CSR renders the same error state.
  setResponseStatus(event, getRequestURL(event).pathname.includes('/_analog/') ? 200 : status);
  return {status, error: status === 404 ? '\u0421\u0442\u0443\u0434\u0435\u043d\u0442 \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d' : status === 400 ? '\u041d\u0435\u043a\u043e\u0440\u0440\u0435\u043a\u0442\u043d\u044b\u0435 \u043f\u0430\u0440\u0430\u043c\u0435\u0442\u0440\u044b \u0437\u0430\u043f\u0440\u043e\u0441\u0430' : '\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044c \u0434\u0430\u043d\u043d\u044b\u0435'};
}
