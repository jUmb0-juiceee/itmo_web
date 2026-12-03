import {computed, DestroyRef, inject, Injectable, makeStateKey, PLATFORM_ID, signal, TransferState} from '@angular/core';
import {isPlatformBrowser} from '@angular/common';
import {HttpBackend, HttpClient, HttpErrorResponse} from '@angular/common/http';
import {REQUEST} from '@analogjs/router/tokens';
import {Router} from '@angular/router';
import {catchError, defer, firstValueFrom, finalize, map, Observable, of, shareReplay, switchMap, tap, throwError} from 'rxjs';
import {Session, User} from './auth.models';

const USER_KEY = makeStateKey<User | null>('lr6-user');
@Injectable({providedIn: 'root'})
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly raw = new HttpClient(inject(HttpBackend));
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly transfer = inject(TransferState);
  private readonly req = inject(REQUEST, {optional: true});
  private readonly router = inject(Router);
  private readonly state = signal<Session | null>(null);
  private flight?: Observable<Session>;
  private initialized = false;
  private generation = 0;
  private channel?: BroadcastChannel;
  readonly session = this.state.asReadonly();
  readonly user = computed(() => this.state()?.user ?? null);
  readonly isAdmin = computed(() => this.user()?.role === 'ADMIN');
  readonly loggingOut = signal(false);

  constructor() {
    const user = this.browser ? this.transfer.get(USER_KEY, null) : this.req?.lr6?.user || null;
    if (user) this.state.set({user, accessToken: ''});
    if (!this.browser) { this.transfer.set(USER_KEY, user); this.initialized = true; return; }
    this.transfer.remove(USER_KEY);
    sessionStorage.removeItem('lr6.angular.session.v1');
    sessionStorage.removeItem('lr4.angular.session.v1');
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('lr6-auth');
      this.channel.onmessage = event => {
        if (event.data === 'logout') { this.clear(); void this.router.navigate(['/login']); }
        if (event.data === 'login') {
          const pending = this.flight;
          this.clear();
          (pending ? firstValueFrom(pending).catch(() => null) : Promise.resolve()).finally(() => {
            this.initialized = false; this.getSession(false).subscribe({error: () => {}});
          });
        }
      };
      inject(DestroyRef).onDestroy(() => this.channel?.close());
    }
    this.getSession(false).subscribe({error: () => {}});
  }
  private post<T>(action: string, body: unknown = null): Observable<T> {
    const request = () => firstValueFrom(this.raw.get<{token: string}>('/api/auth/csrf').pipe(
      switchMap(csrf => this.raw.post<T>('/api/auth/' + action, body, {headers: {'X-XSRF-TOKEN': csrf.token}}))));
    return defer(() => navigator.locks ? navigator.locks.request('lr6-auth-cookie', request) : request());
  }
  clear(): void { this.generation++; this.state.set(null); this.initialized = true; }
  login(username: string, password: string): Observable<Session> {
    // Finish bootstrap before login to avoid an older response overwriting the new user.
    return (this.flight ? this.flight.pipe(catchError(() => of(null))) : of(null)).pipe(
      switchMap(() => this.post<Session>('login', {username, password})),
      tap(session => { this.generation++; this.state.set(session); this.initialized = true; this.channel?.postMessage('login'); }));
  }
  register(username: string, email: string, password: string): Observable<User> { return this.post<User>('register', {username, email, password}); }
  private getSession(force: boolean): Observable<Session> {
    if (this.flight) return this.flight;
    const generation = this.generation;
    this.flight = this.post<Session>(force ? 'refresh' : 'session').pipe(
      map(session => { if (generation !== this.generation) throw new HttpErrorResponse({status: 401}); return session; }),
      tap(session => { this.state.set(session); this.initialized = true; }),
      catchError(error => { if (error.status === 401 && generation === this.generation) this.clear(); return throwError(() => error); }),
      finalize(() => this.flight = undefined), shareReplay({bufferSize: 1, refCount: false}));
    return this.flight;
  }
  refresh(): Observable<Session> { return this.getSession(true); }
  ready(): Observable<Session | null> {
    if (!this.browser) return of(this.session());
    if (this.flight || !this.initialized) return (this.flight || this.getSession(false)).pipe(
      catchError(error => error.status === 401 ? of(null) : throwError(() => error)));
    return of(this.session());
  }
  loadUser(): Observable<User | null> {
    if (!this.browser) return of(this.user());
    return this.ready().pipe(switchMap(session => session ? this.http.get<User>('/api/auth/me') : of(null)),
      tap(user => { const session = this.session(); if (user && session) this.state.set({...session, user}); }),
      catchError(error => { if (error.status === 401) { this.clear(); return of(null); } return throwError(() => error); }));
  }
  logout(): Observable<void> {
    this.loggingOut.set(true);
    return (this.flight ? this.flight.pipe(catchError(() => of(null))) : of(null)).pipe(
      switchMap(() => this.post<void>('logout')), tap(() => { this.clear(); this.channel?.postMessage('logout'); }),
      finalize(() => this.loggingOut.set(false)));
  }
}
