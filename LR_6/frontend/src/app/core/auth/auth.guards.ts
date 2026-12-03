import {inject} from '@angular/core';
import {CanActivateFn, Router} from '@angular/router';
import {catchError, map, of} from 'rxjs';
import {AuthStore} from './auth.store';
import {canAccess} from './access-rules';

function checkAccess(adminOnly: boolean): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthStore);
    const router = inject(Router);
    return auth.loadUser().pipe(
      map(user => {
        if (!user) return router.createUrlTree(['/login'], {queryParams: {returnUrl: state.url}});
        return !canAccess(user.role, adminOnly ? 'ADMIN' : 'USER') ? router.createUrlTree(['/forbidden']) : true;
      }),
      catchError(error => of(router.createUrlTree(error.status === 401 ? ['/login'] : ['/connection'], {
        queryParams: {returnUrl: state.url},
      }))),
    );
  };
}

export const authenticated = checkAccess(false);
export const administrator = checkAccess(true);

export function safeReturnUrl(value: string | null): string {
  return value && /^\/(students(?:\/new|\/[0-9]+(?:\/edit)?)?|profile|admin)(?:\?[^#]*)?$/.test(value) ? value : '/students';
}
