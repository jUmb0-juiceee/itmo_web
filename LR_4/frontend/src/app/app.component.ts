import {errorMessage} from './core/api/api-error';
import {Component, inject, signal} from '@angular/core';
import {Router, RouterLink, RouterLinkActive, RouterOutlet} from '@angular/router';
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
    <main id="main-content">@if (logoutError()) { <p class="error" role="alert">{{ logoutError() }}</p> }<router-outlet /></main>
    <footer>Лесной архив · Управление студентами</footer>
  `,
})
export class AppComponent {
  readonly auth = inject(AuthStore);
  private readonly router = inject(Router);

  readonly logoutError = signal('');
  logout(): void {
    this.logoutError.set('');
    this.auth.logout().subscribe({next: () => void this.router.navigate(['/login']), error: error => this.logoutError.set(errorMessage(error))});
  }
}
