import {HttpErrorResponse} from '@angular/common/http';

export function errorMessage(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) return 'Не удалось выполнить действие. Попробуйте ещё раз.';
  if (error.status === 0) return 'Сервер недоступен. Проверьте подключение и повторите попытку.';
  if (error.status === 401) return 'Сессия завершилась или данные входа неверны.';
  if (error.status === 403) return 'Недостаточно прав для этого действия.';
  if (error.status === 404) return 'Запрашиваемые данные не найдены.';
  if (error.status === 429) return 'Слишком много запросов. Подождите немного и повторите попытку.';
  if (error.status >= 500) return 'Ошибка сервера. Попробуйте повторить запрос позже.';
  const details = error.error?.details;
  const fields = details && typeof details === 'object'
    ? Object.values(details).filter((value): value is string => typeof value === 'string') : [];
  return fields.length ? fields.join('\n') : error.error?.error || 'Проверьте введённые данные.';
}

export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof HttpErrorResponse) || !error.error?.details) return {};
  return Object.fromEntries(Object.entries(error.error.details).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}
