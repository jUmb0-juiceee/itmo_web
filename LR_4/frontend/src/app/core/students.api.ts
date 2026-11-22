import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {API_URL} from './api';
import {Student, StudentPage, StudentPayload, StudentsQuery} from './models';
import {shareReplay, Subject, tap} from 'rxjs';

@Injectable({providedIn: 'root'})
export class StudentsApi {
  private readonly http = inject(HttpClient);
  private readonly changed = new Subject<void>();
  readonly changes = this.changed.asObservable();
  list(query: StudentsQuery) {
    const criteria = {...query.filters, search: query.search, sort: query.sort, page: query.page, limit: query.limit};
    if (Object.keys(query.filters).length > 2) {
      return this.http.request<StudentPage>('QUERY', `${API_URL}/students`, {body: criteria});
    }
    return this.http.get<StudentPage>(`${API_URL}/students`, {params: criteria});
  }

  get(isu: number) { return this.http.get<Student>(`${API_URL}/students/${isu}`); }
  // Once submitted, a write finishes and invalidates the list even if its view closes.
  create(student: StudentPayload) {
    return this.http.post<Student>(`${API_URL}/students`, student).pipe(
      tap(() => this.changed.next()), shareReplay({bufferSize: 1, refCount: false}));
  }
  patch(isu: number, changes: Partial<StudentPayload>) {
    return this.http.patch<Student>(`${API_URL}/students/${isu}`, changes).pipe(
      tap(() => this.changed.next()), shareReplay({bufferSize: 1, refCount: false}));
  }
  delete(isu: number) {
    return this.http.delete<void>(`${API_URL}/students/${isu}`).pipe(
      tap(() => this.changed.next()), shareReplay({bufferSize: 1, refCount: false}));
  }
}
