import {errorMessage} from './core/api/api-error';
import {afterNextRender, Component, DestroyRef, inject, signal} from '@angular/core';
import {NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router, RouterLink, RouterLinkActive, RouterOutlet} from '@angular/router';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {AuthStore} from './core/auth/auth.store';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <header class="site-header">
      <a class="brand" routerLink="/students"><img src="/forrest_logo.png" alt="" width="48" height="48"><span>Лесной архив<small>Студенты и заселение</small></span></a>
      <nav aria-label="Основная навигация">
        @if (auth.user(); as user) {
          <a routerLink="/students" routerLinkActive="active">Студенты</a>
          <a routerLink="/profile" routerLinkActive="active">Профиль</a>
          @if (auth.isAdmin()) { <a routerLink="/admin" routerLinkActive="active">Права доступа</a> }
          <button class="quiet" (click)="logout()" [disabled]="auth.loggingOut()">{{ auth.loggingOut() ? 'Выходим…' : 'Выйти' }}</button>
        } @else {
          <a routerLink="/login" routerLinkActive="active">Вход</a>
          <a routerLink="/register" routerLinkActive="active">Регистрация</a>
        }
      </nav>
    </header>
    <main id="main-content">@if (navigating()) { <p class="notice" role="status">Загружаем страницу…</p> }@if (logoutError()) { <p class="error" role="alert">{{ logoutError() }}</p> }<router-outlet /></main>
    <footer>Лесной архив · Управление студентами</footer>
  `,
})
export class AppComponent {
  readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  readonly navigating = signal(false);

  constructor() {
    inject(RealtimeStore);
    const destroy = inject(DestroyRef);
    afterNextRender(() => this.router.events.pipe(takeUntilDestroyed(destroy)).subscribe(event => {
      if (event instanceof NavigationStart) this.navigating.set(true);
      if (event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError) this.navigating.set(false);
    }));
  }

  readonly logoutError = signal('');
  logout(): void {
    this.logoutError.set('');
    this.auth.logout().subscribe({next: () => void this.router.navigate(['/login']), error: error => this.logoutError.set(errorMessage(error))});
  }
}
import {RealtimeStore} from './core/realtime/realtime.store';
