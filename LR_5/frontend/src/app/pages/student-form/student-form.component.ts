import {StudentsStore} from '../../core/students/students.store';
import {afterNextRender, Component, DestroyRef, inject, signal} from '@angular/core';
import {FormBuilder, ReactiveFormsModule, Validators} from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {catchError, finalize, of, switchMap} from 'rxjs';
import {Student, StudentPayload} from '../../core/students/student.models';
import {errorMessage, fieldErrors} from '../../core/api/api-error';
import {calendarDate, integer, notesLength, settlement} from '../../core/student-validations/student-validation';
import {FormFieldComponent} from '../../shared/form-field/form-field.component';

@Component({
  selector: 'app-student-form-page',
  imports: [ReactiveFormsModule, RouterLink, FormFieldComponent],
  templateUrl: './student-form.component.html',
})
export class StudentFormComponent {
  readonly store = inject(StudentsStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly editing = signal(false);
  readonly original = signal<Student | null>(null);
  readonly loading = signal(false);
  readonly pending = signal(false);
  readonly interactive = signal(false);
  readonly loadError = signal('');
  readonly error = signal('');
  readonly fields = signal<Record<string, string>>({});
  get cancelRoute(): (string | number)[] {
    const student = this.original();
    return student && this.route.snapshot.queryParamMap.get('from') === 'detail'
      ? ['/students', student.isu] : ['/students'];
  }
  readonly form = inject(FormBuilder).nonNullable.group({
    isu: [null as number | null, [Validators.required, integer, Validators.min(100000), Validators.max(999999)]],
    fio: ['', [Validators.required, Validators.maxLength(150), Validators.pattern('^[А-ЯЁ][а-яё-]+ [А-ЯЁ][а-яё-]+ [А-ЯЁ][а-яё-]+$')]],
    group: ['', [Validators.required, Validators.pattern('^[A-Z][0-9]{4}$')]],
    dorm: [null as number | null, [integer, Validators.min(1), Validators.max(999)]],
    room: [null as number | null, [integer, Validators.min(1), Validators.max(9999)]],
    date: ['', calendarDate],
    isForeigner: [false],
    notes: ['', notesLength],
  }, {validators: settlement});

  constructor() {
    afterNextRender(() => this.interactive.set(true));
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => { this.fields.set({}); this.error.set(''); });
    (this.route.parent || this.route).paramMap.pipe(switchMap(params => {
      const id = (params.get('id') || params.get('isu'));
      this.editing.set(id !== null);
      this.original.set(null);
      this.loadError.set('');
      this.loading.set(id !== null);
      if (!id) return of(null);
      return this.store.get(Number(id)).pipe(
        catchError(error => { this.loadError.set(errorMessage(error)); return of(null); }),
        finalize(() => this.loading.set(false)),
      );
    }), takeUntilDestroyed()).subscribe(student => {
      if (student) {
        this.original.set(student);
        this.form.reset({...student, date: student.date ?? ''});
      }
    });
  }

  submit(): void {
    if (this.pending() || this.loading()) return;
    this.form.controls.fio.setValue(this.form.controls.fio.value.trim());
    this.form.controls.group.setValue(this.form.controls.group.value.trim());
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const raw = this.form.getRawValue();
    const payload: StudentPayload = {...raw, isu: raw.isu!, date: raw.date || null, notes: raw.notes.trim()};
    const original = this.original();
    const changes: Partial<StudentPayload> = {};
    for (const key of Object.keys(payload) as (keyof StudentPayload)[]) {
      if (!original || payload[key] !== original[key]) Object.assign(changes, {[key]: payload[key]});
    }
    if (original && !Object.keys(changes).length) {
      void this.router.navigate(['/students', original.isu]);
      return;
    }
    this.pending.set(true);
    this.error.set('');
    const request = original ? this.store.patch(original.isu, changes) : this.store.create(payload);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.pending.set(false))).subscribe({
      next: student => void this.router.navigate(['/students', student.isu]),
      error: error => { this.error.set(errorMessage(error)); this.fields.set(fieldErrors(error)); },
    });
  }
}
