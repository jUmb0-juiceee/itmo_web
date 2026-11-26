import {computed, inject, Injectable, signal} from '@angular/core';
import {HttpBackend, HttpClient, HttpErrorResponse, HttpHeaders} from '@angular/common/http';
import {catchError, defer, firstValueFrom, finalize, map, Observable, of, shareReplay, switchMap, tap, throwError} from 'rxjs';
import {API_URL} from '../api/api';
import {Session, User} from './auth.models';

@Injectable({providedIn: 'root'})
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly raw = new HttpClient(inject(HttpBackend));
  private readonly state = signal<Session | null>(null);
  private refreshInFlight?: Observable<Session>;
  private revision = 0;
  private restored = false;

  constructor() {
    sessionStorage.removeItem('lr4.angular.session.v1');
    this.refresh().subscribe({error: () => {}});
  }

  private post<T>(path: string, body: unknown = null): Observable<T> {
    const request = () => firstValueFrom(this.raw.get<{token: string}>(`${API_URL}/auth/csrf`, {withCredentials: true}).pipe(
      switchMap(csrf => this.raw.post<T>(`${API_URL}/auth/${path}`, body, {withCredentials: true,
        headers: new HttpHeaders({'X-XSRF-TOKEN': csrf.token})}))));
    // Cookies are shared across tabs: serialize their mutation without persisting JWTs.
    return defer(() => navigator.locks ? navigator.locks.request('lr4-auth-cookie', request) : request());
  }
  readonly session = this.state.asReadonly();
  readonly user = computed(() => this.state()?.user ?? null);
  readonly isAdmin = computed(() => this.user()?.role === 'ADMIN');
  readonly loggingOut = signal(false);

  private save(session: Session): void {
    this.state.set(session);
    this.restored = true;
  }

  clear(): void {
    this.revision++;
    this.state.set(null);
    this.restored = true;
  }

  login(username: string, password: string): Observable<Session> {
    return (this.refreshInFlight ? this.refreshInFlight.pipe(catchError(() => of(null))) : of(null)).pipe(
      switchMap(() => this.post<Session>('login', {username, password})), tap(session => {
      this.revision++;
      this.save(session);
    }));
  }

  register(username: string, email: string, password: string): Observable<User> {
    return this.post<User>('register', {username, email, password});
  }

  refresh(): Observable<Session> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const revision = this.revision;
    this.refreshInFlight = this.post<Session>('refresh').pipe(
      map(session => {
        if (revision !== this.revision) throw new HttpErrorResponse({status: 401});
        this.save(session);
        return session;
      }),
      catchError(error => {
        if (error.status === 401 && revision === this.revision) this.clear();
        return throwError(() => error);
      }),
      finalize(() => this.refreshInFlight = undefined),
      shareReplay({bufferSize: 1, refCount: false}),
    );
    return this.refreshInFlight;
  }

  loadUser(): Observable<User | null> {
    const ready = this.state() || this.restored ? of(this.state()) : this.refresh().pipe(
      catchError(error => error.status === 401 ? of(null) : throwError(() => error)));
    return ready.pipe(switchMap(session => session ? this.http.get<User>(`${API_URL}/auth/me`).pipe(tap(user => {
      const session = this.state();
      if (session) this.save({...session, user});
    })) : of(null)));
  }

  logout(): Observable<void> {
    this.loggingOut.set(true);
    return (this.refreshInFlight ? this.refreshInFlight.pipe(catchError(() => of(null))) : of(null)).pipe(
      switchMap(() => this.post<void>('logout')),
      tap(() => this.clear()),
      finalize(() => this.loggingOut.set(false)),
    );
  }
}
