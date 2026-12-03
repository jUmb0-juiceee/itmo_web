import {afterNextRender, Component, DestroyRef, inject, signal} from '@angular/core';
import {HttpErrorResponse} from '@angular/common/http';
import {FormBuilder, ReactiveFormsModule, Validators} from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {finalize} from 'rxjs';
import {AuthStore} from '../../core/auth/auth.store';
import {safeReturnUrl} from '../../core/auth/auth.guards';
import {errorMessage} from '../../core/api/api-error';
import {FormFieldComponent} from '../../shared/form-field/form-field.component';

@Component({
  imports: [ReactiveFormsModule, RouterLink, FormFieldComponent],
  template: `
    <section class="card auth-card" aria-labelledby="login-title">
      <h1 id="login-title">Вход в архив</h1>
      <p class="lead">Войдите, чтобы открыть список студентов и свой профиль.</p>
      @if (registered) { <p class="notice" role="status">Аккаунт создан. Войдите с указанным паролем.</p> }
      @if (expired) { <p class="notice" role="status">Сессия завершилась. Войдите снова.</p> }
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <fieldset [disabled]="pending() || !interactive()">
          <app-form-field name="username" label="Имя пользователя" autocomplete="username" [control]="form.controls.username" [maxlength]="64" [error]="fields()['username'] || ''" />
          <app-form-field name="password" label="Пароль" type="password" autocomplete="current-password" [control]="form.controls.password" [error]="fields()['password'] || ''" />
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          <button class="primary" type="submit" [disabled]="pending()">{{ pending() ? 'Входим…' : 'Войти' }}</button>
        </fieldset>
      </form>
      <p class="form-link">Нет аккаунта? <a routerLink="/register">Зарегистрироваться</a></p>
    </section>
  `,
})
export class LoginComponent {
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly form = inject(FormBuilder).nonNullable.group({
    username: [this.route.snapshot.queryParamMap.get('username') || '', [Validators.required, Validators.maxLength(64)]],
    password: ['', Validators.required],
  });
  readonly pending = signal(false);
  readonly interactive = signal(false);
  readonly error = signal('');
  readonly fields = signal<Record<string, string>>({});
  readonly registered = this.route.snapshot.queryParamMap.has('registered');
  readonly expired = this.route.snapshot.queryParamMap.has('expired');

  constructor() {
    afterNextRender(() => this.interactive.set(true));
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => { this.fields.set({}); this.error.set(''); });
  }

  submit(): void {
    if (this.pending()) return;
    this.form.controls.username.setValue(this.form.controls.username.value.trim());
    if (!this.form.controls.username.value.trim() || !this.form.controls.password.value.trim()) {
      this.form.markAsUntouched();
      this.fields.set({});
      this.error.set('Все поля должны быть заполнены');
      return;
    }
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.pending.set(true);
    this.error.set('');
    const {username, password} = this.form.getRawValue();
    this.auth.login(username, password).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.pending.set(false))).subscribe({
      next: () => void this.router.navigateByUrl(safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl'))),
      error: error => { this.error.set(error instanceof HttpErrorResponse && error.status === 401 ? 'Неверные данные для входа' : errorMessage(error)); },
    });
  }
}
