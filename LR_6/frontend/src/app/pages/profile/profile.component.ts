import {Component, inject} from '@angular/core';
import {RouterLink} from '@angular/router';
import {AuthStore} from '../../core/auth/auth.store';

@Component({
  imports: [RouterLink],
  template: `
    <section class="card profile-card">
      <h1>Мой профиль</h1>
      @if (auth.user(); as user) {
        <dl>
          <div><dt>Имя пользователя</dt><dd>{{ user.username }}</dd></div>
          <div><dt>Email</dt><dd>{{ user.email }}</dd></div>
          <div><dt>Роль</dt><dd>{{ user.role === 'ADMIN' ? 'ADMIN — администратор' : 'USER — просмотр' }}</dd></div>
        </dl>
        <p class="lead">{{ auth.isAdmin() ? 'Вам доступны просмотр и управление записями студентов.' : 'Вам доступны список студентов и сведения об их заселении.' }}</p>
        <a class="button primary" routerLink="/students">К студентам</a>
      }
    </section>
  `,
})
export class ProfileComponent { readonly auth = inject(AuthStore); }
