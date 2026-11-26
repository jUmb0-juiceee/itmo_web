import {effect, inject, Injectable, signal} from '@angular/core';
import {toObservable, toSignal} from '@angular/core/rxjs-interop';
import {catchError, combineLatest, EMPTY, Observable, shareReplay, tap, of, startWith, Subject, switchMap} from 'rxjs';
import {AuthStore} from '../auth/auth.store';
import {StudentsApi} from './students.api';
import {Student, StudentPayload, StudentFilters, StudentPage, StudentsQuery} from './student.models';
import {errorMessage} from '../api/api-error';

interface ListState { loading: boolean; result: StudentPage | null; error: string }
const emptyState: ListState = {loading: false, result: null, error: ''};

function initialQuery(): StudentsQuery {
  return {filters: {}, search: '', sort: 'isu,asc', page: 1, limit: 20};
}

@Injectable({providedIn: 'root'})
export class StudentsStore {
  private readonly api = inject(StudentsApi);
  private readonly auth = inject(AuthStore);
  private owner = this.auth.user()?.id;
  private readonly reloadEvents = new Subject<void>();
  private readonly criteria = signal<StudentsQuery>(initialQuery());
  readonly query = this.criteria.asReadonly();

  // A new criterion or explicit reload cancels the previous HTTP subscription.
  // Errors are handled inside switchMap so the stream remains usable after failures.
  readonly state = toSignal(combineLatest([
    toObservable(this.criteria), this.reloadEvents.pipe(startWith(undefined)),
  ]).pipe(switchMap(([query]) => {
    if (!this.auth.user()) return of(emptyState);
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

  constructor() {
    effect(() => {
      const owner = this.auth.user()?.id;
      if (owner !== this.owner) {
        this.owner = owner;
        this.criteria.set(initialQuery());
      }
    });
  }

  private update(changes: Partial<StudentsQuery>): void {
    const previous = this.criteria();
    const next = {...previous, ...changes};
    if (JSON.stringify(previous) !== JSON.stringify(next)) this.criteria.set(next);
  }

  setSearch(search: string): void { this.update({search: search.trim(), page: 1}); }
  setFilters(filters: StudentFilters, search: string): void { this.update({filters, search: search.trim(), page: 1}); }
  setSort(sort: string): void { this.update({sort, page: 1}); }
  setLimit(limit: number): void { this.update({limit, page: 1}); }
  setPage(page: number): void { this.update({page}); }
  reload(): void { this.reloadEvents.next(); }
  get(isu: number) { return this.api.get(isu); }
  private write<T>(request: Observable<T>): Observable<T> {
    return request.pipe(tap(() => this.reload()), shareReplay({bufferSize: 1, refCount: false}));
  }
  create(student: StudentPayload) { return this.write(this.api.create(student)); }
  patch(isu: number, changes: Partial<StudentPayload>) { return this.write(this.api.patch(isu, changes)); }
  delete(isu: number) { return this.write(this.api.delete(isu)); }

}
