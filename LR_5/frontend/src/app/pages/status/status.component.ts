import {Component, inject} from '@angular/core';
import {ActivatedRoute, RouterLink} from '@angular/router';
import {safeReturnUrl} from '../../core/auth/auth.guards';

@Component({
  imports: [RouterLink],
  template: `
    <section class="card status-card">
      @switch (kind) {
        @case ('admin') {
          <h1>Права администратора</h1>
          <p class="lead">Ваш аккаунт имеет роль ADMIN.</p>
          <ul><li>Просмотр списка студентов и сведений о заселении.</li><li>Создание, редактирование и удаление записей.</li></ul>
          <a class="button primary" routerLink="/students">К студентам</a>
        }
        @case ('forbidden') {
          <h1>Доступ ограничен</h1><p class="lead">Эта страница доступна только администратору.</p>
          <a class="button primary" routerLink="/students">К студентам</a>
        }
        @case ('connection') {
          <h1>Не удалось проверить сессию</h1><p class="lead">Проверьте, что сервер доступен, и повторите попытку.</p>
          <a class="button primary" [routerLink]="returnUrl">Повторить</a>
        }
        @default {
          <h1>Страница не найдена</h1><p class="lead">Проверьте адрес или вернитесь к списку студентов.</p>
          <a class="button primary" routerLink="/students">К студентам</a>
        }
      }
    </section>
  `,
})
export class StatusComponent {
  private readonly route = inject(ActivatedRoute);
  readonly kind = this.route.snapshot.data['kind'];
  readonly returnUrl = safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl'));
}
