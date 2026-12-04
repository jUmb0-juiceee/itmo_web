import type {PageData} from './page-load.models';
import {isPlatformBrowser} from '@angular/common';
import {afterNextRender, computed, DestroyRef, effect, inject, Injectable, Injector, PLATFORM_ID, signal} from '@angular/core';
import {toObservable, toSignal} from '@angular/core/rxjs-interop';
import {catchError, combineLatest, EMPTY, Observable, shareReplay, tap, of, startWith, Subject, switchMap} from 'rxjs';
import {AuthStore} from '../auth/auth.store';
import {StudentsApi} from './students.api';
import {DEFAULT_STUDENT_SORT, Student, StudentPayload, StudentFilters, StudentPage, StudentsQuery} from './student.models';
import {errorMessage} from '../api/api-error';

interface ListState { loading: boolean; result: StudentPage | null; error: string }
const emptyState: ListState = {loading: false, result: null, error: ''};

function initialQuery(): StudentsQuery {
  return {filters: {}, search: '', sort: DEFAULT_STUDENT_SORT, page: 1, limit: 20};
}

@Injectable({providedIn: 'root'})
export class StudentsStore {
  private readonly api = inject(StudentsApi);
  private readonly injector = inject(Injector);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly seeded = signal<ListState | null>(null);
  private seedKey = '';
  private readonly details = new Map<number, Student>();
  private channel?: BroadcastChannel;
  private readonly auth = inject(AuthStore);
  private owner = this.auth.user()?.id;
  private readonly reloadEvents = new Subject<void>();
  private readonly detailChanges = new Subject<void>();
  readonly detailChanges$ = this.detailChanges.asObservable();
  private readonly criteria = signal<StudentsQuery>(initialQuery());
  readonly query = this.criteria.asReadonly();

  // A new criterion or explicit reload cancels the previous HTTP subscription.
  // Errors are handled inside switchMap so the stream remains usable after failures.
  private readonly networkState = toSignal(combineLatest([
    toObservable(this.criteria), this.reloadEvents.pipe(startWith(undefined)),
  ]).pipe(switchMap(([query]) => {
    if (!this.browser || !this.auth.user()) return of(emptyState);
    if (this.seedKey === JSON.stringify(query) && this.seeded()) return of(this.seeded()!);
    return this.api.list(query).pipe(
      switchMap(result => {
        const lastPage = Math.max(1, result.pagination.total_pages);
        if (query.page > lastPage) {
          this.setPage(lastPage);
          return EMPTY;
        }
        return of<ListState>({loading: false, result, error: ''});
      }),
      catchError(error => of<ListState>({loading: false, result: null, error: errorMessage(error)})),
      startWith<ListState>({loading: true, result: null, error: ''}),
    );
  })), {initialValue: emptyState});

  readonly state = computed(() => this.seeded() || this.networkState());
  constructor() {
    if (this.browser && typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('lr6-students');
      this.channel.onmessage = () => this.invalidateViews();
      inject(DestroyRef).onDestroy(() => this.channel?.close());
    }
    effect(() => {
      const owner = this.auth.user()?.id;
      if (owner !== this.owner) {
        this.owner = owner; this.details.clear();
        this.seeded.set(null); this.seedKey = "";
        this.criteria.set(initialQuery());
      }
    });
  }

  private update(changes: Partial<StudentsQuery>): void {
    const previous = this.criteria();
    const next = {...previous, ...changes};
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      this.seeded.set(null); this.seedKey = ''; this.criteria.set(next);
      this.syncUrl();
    }
  }

  setSearch(search: string): void { this.update({search: search.trim(), page: 1}); }
  setFilters(filters: StudentFilters, search: string): void { this.update({filters, search: search.trim(), page: 1}); }
  setSort(sort: string): void { this.update({sort, page: 1}); }
  setLimit(limit: number): void { this.update({limit, page: 1}); }
  setPage(page: number): void { this.update({page}); }
  reload(): void { this.seeded.set(null); this.seedKey = ''; this.reloadEvents.next(); }
  invalidateViews(): void {
    this.details.clear();
    this.reload();
    this.detailChanges.next();
  }
  ensureList(): void { if (!this.state().result) this.reload(); }
  private syncUrl(): void {
    if (!this.browser || window.location.pathname !== '/students') return;
    const query = this.criteria();
    const params = new URLSearchParams(Object.entries({...query.filters, search: query.search, sort: query.sort, page: query.page, limit: query.limit}).map(([key,value]) => [key,String(value)]));
    window.history.replaceState(window.history.state, '', '/students?' + params);
  }
  seedPage(data: PageData): void {
    this.details.clear();
    if (data.student) this.details.set(data.student.isu, data.student);
    if (!data.list || !data.query) return;
    this.criteria.set(data.query);
    this.seedKey = JSON.stringify(data.query);
    this.seeded.set({loading: false, result: data.list, error: ''});
    if (this.browser) afterNextRender(() => this.syncUrl(), {injector: this.injector});
  }
  readonly listParams = computed(() => { const query = this.query(); return {...query.filters, search: query.search, sort: query.sort, page: query.page, limit: query.limit}; });
  get(isu: number) { const value = this.details.get(isu); if (value) { this.details.delete(isu); return of(value); } return this.api.get(isu); }
  private write<T>(request: Observable<T>): Observable<T> {
    return request.pipe(tap(() => { this.details.clear(); this.reload(); this.channel?.postMessage('changed'); }), shareReplay({bufferSize: 1, refCount: false}));
  }
  create(student: StudentPayload) { return this.write(this.api.create(student)); }
  patch(isu: number, changes: Partial<StudentPayload>) { return this.write(this.api.patch(isu, changes)); }
  delete(isu: number) { return this.write(this.api.delete(isu)); }

}
