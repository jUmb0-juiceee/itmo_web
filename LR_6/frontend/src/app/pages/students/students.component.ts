import {afterNextRender, Component, computed, DestroyRef, inject, signal} from '@angular/core';
import {FormBuilder, FormControl, ReactiveFormsModule, Validators} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {debounceTime, distinctUntilChanged, finalize} from 'rxjs';
import {StudentsStore} from '../../core/students/students.store';
import {AuthStore} from '../../core/auth/auth.store';
import {Student, StudentFilters} from '../../core/students/student.models';
import {calendarDate, calendarLabel, integer, notesLength} from '../../core/student-validations/student-validation';
import {sortFields} from '../../core/student-fields/student-fields';
import {errorMessage} from '../../core/api/api-error';
import {FormFieldComponent} from '../../shared/form-field/form-field.component';
import {DeleteDialogComponent} from '../../shared/delete-dialog/delete-dialog.component';

@Component({
  selector: 'app-students-page',
  imports: [ReactiveFormsModule, RouterLink, FormFieldComponent, DeleteDialogComponent],
  templateUrl: './students.component.html',
})
export class StudentsComponent {
  readonly store = inject(StudentsStore);
  readonly auth = inject(AuthStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly initial = this.store.query().filters;
  readonly sortFields = sortFields;
  readonly calendarLabel = calendarLabel;
  readonly filterCount = computed(() => Object.keys(this.store.query().filters).length);
  readonly search = new FormControl(this.store.query().search, {nonNullable: true});
  readonly sort = new FormControl(this.store.query().sort, {nonNullable: true});
  readonly limit = new FormControl(this.store.query().limit, {nonNullable: true});
  readonly deleting = signal<Student | null>(null);
  readonly deletePending = signal(false);
  readonly deleteError = signal('');
  readonly filters = inject(FormBuilder).nonNullable.group({
    isu: [this.initial.isu ?? null as number | null, [integer, Validators.min(100000), Validators.max(999999)]],
    fio: [this.initial.fio ?? '', Validators.maxLength(150)],
    group: [this.initial.group ?? '', Validators.pattern('^[A-Z][0-9]{4}$')],
    dorm: [this.initial.dorm ?? null as number | null, [integer, Validators.min(1), Validators.max(999)]],
    room: [this.initial.room ?? null as number | null, [integer, Validators.min(1), Validators.max(9999)]],
    date: [this.initial.date ?? '', calendarDate],
    isForeigner: [this.initial.isForeigner === undefined ? '' : String(this.initial.isForeigner)],
    notes: [this.initial.notes ?? '', notesLength],
  });

  constructor() {
    const controls = [this.search, this.sort, this.limit, this.filters];
    controls.forEach(control => control.disable({emitEvent: false}));
    afterNextRender(() => this.auth.ready().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: session => { if (session?.accessToken) controls.forEach(control => control.enable({emitEvent: false})); },
      error: () => {}, // The guard/connection page handles restoration errors.
    }));
    this.search.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe(search => this.store.setSearch(search));
    this.filters.valueChanges.pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.updateFilters());
    this.sort.valueChanges.pipe(distinctUntilChanged(), takeUntilDestroyed()).subscribe(sort => this.store.setSort(sort));
    this.limit.valueChanges.pipe(distinctUntilChanged(), takeUntilDestroyed()).subscribe(limit => this.store.setLimit(limit));
    this.store.ensureList();
  }

  private updateFilters(): void {
    if (this.filters.invalid) return;
    const raw = this.filters.getRawValue();
    const filters: StudentFilters = {};
    if (raw.isu !== null) filters.isu = raw.isu;
    if (raw.fio.trim()) filters.fio = raw.fio.trim();
    if (raw.group.trim()) filters.group = raw.group.trim();
    if (raw.dorm !== null) filters.dorm = raw.dorm;
    if (raw.room !== null) filters.room = raw.room;
    if (raw.date) filters.date = raw.date;
    if (raw.isForeigner !== '') filters.isForeigner = raw.isForeigner === 'true';
    if (raw.notes.trim()) filters.notes = raw.notes.trim();
    this.store.setFilters(filters, this.search.value);
  }

  clearSearch(): void { this.search.setValue(''); this.store.setSearch(''); }
  clearFilters(): void {
    this.filters.reset({isu: null, fio: '', group: '', dorm: null, room: null, date: '', isForeigner: '', notes: ''}, {emitEvent: false});
    this.store.setFilters({}, this.search.value);
  }
  resetSelection(): void { this.clearSearch(); this.clearFilters(); }
  requestDelete(student: Student): void { this.deleteError.set(''); this.deleting.set(student); }
  confirmDelete(): void {
    const student = this.deleting();
    if (!student || this.deletePending()) return;
    this.deletePending.set(true);
    this.store.delete(student.isu).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.deletePending.set(false))).subscribe({
      next: () => this.deleting.set(null),
      error: error => this.deleteError.set(errorMessage(error)),
    });
  }
}
