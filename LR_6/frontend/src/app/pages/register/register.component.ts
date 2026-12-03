import {afterNextRender, Component, DestroyRef, inject, signal} from '@angular/core';
import {AbstractControl, FormBuilder, ReactiveFormsModule, Validators} from '@angular/forms';
import {Router, RouterLink} from '@angular/router';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {finalize} from 'rxjs';
import {AuthStore} from '../../core/auth/auth.store';
import {errorMessage, fieldErrors} from '../../core/api/api-error';
import {FormFieldComponent} from '../../shared/form-field/form-field.component';

function passwordRule(control: AbstractControl<string>): {password: true} | null {
  const value = control.value;
  return value && !/^\s+$/.test(value) && [...value].length >= 8 && new TextEncoder().encode(value).length <= 72
    ? null : {password: true};
}

@Component({
  imports: [ReactiveFormsModule, RouterLink, FormFieldComponent],
  template: `
    <section class="card auth-card" aria-labelledby="register-title">
      <h1 id="register-title">Регистрация</h1>
      <p class="lead">Новый аккаунт получает доступ к просмотру студентов.</p>
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <fieldset [disabled]="pending() || !interactive()">
          <app-form-field name="username" label="Имя пользователя" autocomplete="username" [control]="form.controls.username" [maxlength]="64" [error]="fields()['username'] || ''" />
          <app-form-field name="email" label="Email" type="email" autocomplete="email" [control]="form.controls.email" [maxlength]="254" [error]="fields()['email'] || ''" />
          <app-form-field name="password" label="Пароль" type="password" autocomplete="new-password" [control]="form.controls.password" [error]="fields()['password'] || ''" />
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          <button class="primary" type="submit" [disabled]="pending()">{{ pending() ? 'Создаём аккаунт…' : 'Зарегистрироваться' }}</button>
        </fieldset>
      </form>
      <p class="form-link">Уже есть аккаунт? <a routerLink="/login">Войти</a></p>
    </section>
  `,
})
export class RegisterComponent {
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly form = inject(FormBuilder).nonNullable.group({
    username: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(64), Validators.pattern('[A-Za-z0-9_][A-Za-z0-9_.-]*')]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, passwordRule]],
  });
  readonly pending = signal(false);
  readonly interactive = signal(false);
  readonly error = signal('');
  readonly fields = signal<Record<string, string>>({});

  constructor() {
    afterNextRender(() => this.interactive.set(true));
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => { this.fields.set({}); this.error.set(''); });
  }

  submit(): void {
    if (this.pending()) return;
    this.form.controls.username.setValue(this.form.controls.username.value.trim());
    this.form.controls.email.setValue(this.form.controls.email.value.trim());
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.pending.set(true);
    this.error.set('');
    const {username, email, password} = this.form.getRawValue();
    this.auth.register(username, email, password).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.pending.set(false))).subscribe({
      next: () => void this.router.navigate(['/login'], {queryParams: {registered: '1', username}}),
      error: error => {
        const fields = fieldErrors(error);
        this.fields.set(fields);
        this.error.set(Object.keys(fields).length ? '' : errorMessage(error));
      },
    });
  }
}
