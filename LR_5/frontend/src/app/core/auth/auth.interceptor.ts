import {inject} from '@angular/core';
import {HttpErrorResponse, HttpInterceptorFn} from '@angular/common/http';
import {Router} from '@angular/router';
import {catchError, of, switchMap, throwError} from 'rxjs';
import {API_URL, apiRequest} from '../api/api';
import {AuthStore} from './auth.store';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  if (!apiRequest(request.url) || request.url.includes('/_analog/') || ['/auth/login', '/auth/register', '/auth/refresh'].some(path => request.url === API_URL + path)) {
    return next(request);
  }
  const auth = inject(AuthStore);
  const router = inject(Router);
  const withToken = (token: string) => request.clone({setHeaders: {Authorization: `Bearer ${token}`}});
  return auth.ready().pipe(switchMap(session => {
  if (!session?.accessToken) return throwError(() => new HttpErrorResponse({status: 401}));
  return next(withToken(session.accessToken)).pipe(catchError(error => {
    if (!(error instanceof HttpErrorResponse) || error.status !== 401) return throwError(() => error);
    // Concurrent failures reuse the single rotation, or the token already rotated by it.
    const current = auth.session();
    if (!current || current.user.id !== session.user.id) return throwError(() => error);
    const refreshed = current && current.accessToken !== session.accessToken ? of(current) : auth.refresh();
    return refreshed.pipe(
      switchMap(replacement => next(withToken(replacement.accessToken))),
      catchError(refreshError => {
        if (refreshError.status === 401 && auth.user()?.id === session.user.id) {
          auth.clear();
          void router.navigate(['/login'], {queryParams: {expired: '1'}});
        }
        return throwError(() => refreshError);
      }),
    );
  }));
  }));
};
