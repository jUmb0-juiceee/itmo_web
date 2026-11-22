import {computed, inject, Injectable, signal} from '@angular/core';
import {HttpBackend, HttpClient, HttpErrorResponse, HttpHeaders} from '@angular/common/http';
import {catchError, finalize, map, Observable, of, shareReplay, switchMap, tap, throwError} from 'rxjs';
import {API_URL} from './api';
import {Session, User} from './models';

const STORAGE_KEY = 'lr4.angular.session.v1';

function storedSession(): Session | null {
  try {
    const value: Session = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
    return value && typeof value.accessToken === 'string' && !!value.accessToken
      && typeof value.refreshToken === 'string' && !!value.refreshToken
      && value.user && ['USER', 'ADMIN'].includes(value.user.role) ? value : null;
  } catch { return null; }
}

@Injectable({providedIn: 'root'})
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly raw = new HttpClient(inject(HttpBackend));
  private readonly state = signal<Session | null>(storedSession());
  private refreshInFlight?: Observable<Session>;
  private revision = 0;
  readonly session = this.state.asReadonly();
  readonly user = computed(() => this.state()?.user ?? null);
  readonly isAdmin = computed(() => this.user()?.role === 'ADMIN');
  readonly loggingOut = signal(false);

  private save(session: Session): void {
    this.state.set(session);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }

  clear(): void {
    this.revision++;
    this.state.set(null);
    sessionStorage.removeItem(STORAGE_KEY);
  }

  login(username: string, password: string): Observable<Session> {
    return this.raw.post<Session>(`${API_URL}/auth/login`, {username, password}).pipe(tap(session => {
      this.revision++;
      this.save(session);
    }));
  }

  register(username: string, email: string, password: string): Observable<User> {
    return this.raw.post<User>(`${API_URL}/auth/register`, {username, email, password});
  }

  refresh(): Observable<Session> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const previous = this.state();
    const revision = this.revision;
    if (!previous) return throwError(() => new HttpErrorResponse({status: 401}));
    this.refreshInFlight = this.raw.post<Session>(`${API_URL}/auth/refresh`, {refreshToken: previous.refreshToken}).pipe(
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
    if (!this.state()) return of(null);
    return this.http.get<User>(`${API_URL}/auth/me`).pipe(tap(user => {
      const session = this.state();
      if (session) this.save({...session, user});
    }));
  }

  logout(): Observable<void> {
    this.loggingOut.set(true);
    return this.refresh().pipe(
      switchMap(session => this.raw.post<void>(`${API_URL}/auth/logout`, {refreshToken: session.refreshToken}, {
        headers: new HttpHeaders({Authorization: `Bearer ${session.accessToken}`}),
      })),
      catchError(() => of(undefined)),
      tap(() => this.clear()),
      finalize(() => this.loggingOut.set(false)),
    );
  }
}
