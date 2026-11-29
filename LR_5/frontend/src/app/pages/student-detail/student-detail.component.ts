import {StudentsStore} from '../../core/students/students.store';
import {Component, DestroyRef, inject, signal} from '@angular/core';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {catchError, finalize, merge, of, Subject, startWith, switchMap} from 'rxjs';
import {AuthStore} from '../../core/auth/auth.store';
import {Student} from '../../core/students/student.models';
import {errorMessage} from '../../core/api/api-error';
import {calendarLabel} from '../../core/student-validations/student-validation';
import {DeleteDialogComponent} from '../../shared/delete-dialog/delete-dialog.component';

@Component({
  selector: 'app-student-detail-page',
  imports: [RouterLink, DeleteDialogComponent],
  template: `
    <section class="card detail-card" [attr.aria-busy]="loading()">
      <a class="back-link" routerLink="/students" [queryParams]="store.listParams()">← К списку студентов</a>
      <h1>Досье студента</h1>
      @if (loading()) { <p class="notice" role="status">Загружаем данные…</p> }
      @if (error()) { <div role="alert" class="error"><p>{{ error() }}</p><button class="secondary" (click)="retry.next()">Повторить</button></div> }
      @if (student(); as student) {
        <h2>{{ student.fio }}</h2>
        <dl class="detail-grid">
          <div><dt>ИСУ</dt><dd>{{ student.isu }}</dd></div><div><dt>Группа</dt><dd>{{ student.group }}</dd></div>
          <div><dt>Общежитие</dt><dd>{{ student.dorm ?? 'Не указано' }}</dd></div><div><dt>Комната</dt><dd>{{ student.room ?? 'Не указана' }}</dd></div>
          <div><dt>Дата заселения</dt><dd>{{ calendarLabel(student.date) }}</dd></div><div><dt>Иностранный студент</dt><dd>{{ student.isForeigner ? 'Да' : 'Нет' }}</dd></div>
          <div class="full-width"><dt>Заметки</dt><dd class="notes-full">{{ student.notes || 'Заметок нет' }}</dd></div>
        </dl>
        @if (auth.isAdmin()) {
          <div class="form-actions"><a class="button primary" [routerLink]="['/students', student.isu, 'edit']" [queryParams]="{from: 'detail'}">Редактировать</a><button class="danger" (click)="deleting.set(true); deleteError.set('')">Удалить студента</button></div>
        }
        @if (deleting()) { <app-delete-dialog [student]="student" [pending]="deletePending()" [error]="deleteError()" (cancel)="deleting.set(false)" (confirm)="confirmDelete()" /> }
      }
    </section>
  `,
})
export class StudentDetailComponent {
  readonly store = inject(StudentsStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly auth = inject(AuthStore);
  readonly student = signal<Student | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly deleting = signal(false);
  readonly deletePending = signal(false);
  readonly deleteError = signal('');
  readonly retry = new Subject<void>();
  readonly calendarLabel = calendarLabel;

  constructor() {
    (this.route.parent || this.route).paramMap.pipe(switchMap(params => merge(this.retry, this.store.detailChanges$).pipe(startWith(undefined), switchMap(() => {
      this.loading.set(true);
      this.student.set(null);
      this.error.set('');
      return this.store.get(Number((params.get('id') || params.get('isu')))).pipe(
        catchError(error => { this.error.set(errorMessage(error)); return of(null); }),
        finalize(() => this.loading.set(false)),
      );
    }))), takeUntilDestroyed()).subscribe(student => this.student.set(student));
  }

  confirmDelete(): void {
    const student = this.student();
    if (!student || this.deletePending()) return;
    this.deletePending.set(true);
    this.store.delete(student.isu).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.deletePending.set(false))).subscribe({
      next: () => void this.router.navigate(['/students'], {queryParams: this.store.listParams()}),
      error: error => this.deleteError.set(errorMessage(error)),
    });
  }
}
