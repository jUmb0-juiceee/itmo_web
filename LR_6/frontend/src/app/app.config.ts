import {ApplicationConfig} from '@angular/core';
import {provideHttpClient, withFetch, withInterceptors} from '@angular/common/http';
import {provideClientHydration, withNoHttpTransferCache} from '@angular/platform-browser';
import {provideFileRouter} from '@analogjs/router';
import {authInterceptor} from './core/auth/auth.interceptor';
import {pageLoadInterceptor} from './core/api/page-load.interceptor';
export const appConfig: ApplicationConfig = {providers: [
  provideFileRouter(), provideHttpClient(withFetch(), withInterceptors([pageLoadInterceptor, authInterceptor])),
  provideClientHydration(withNoHttpTransferCache()),
]};
