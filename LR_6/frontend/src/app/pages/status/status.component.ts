import {Component, inject} from '@angular/core';
import {DatePipe} from '@angular/common';
import {ActivatedRoute, RouterLink} from '@angular/router';
import {safeReturnUrl} from '../../core/auth/auth.guards';
import {RealtimeStore} from '../../core/realtime/realtime.store';
import {CsvImportComponent} from './csv-import.component';

@Component({
  imports: [RouterLink, DatePipe, CsvImportComponent],
  template: `
    <section class="card status-card">
      @switch (kind) {
        @case ('admin') {
          <h1>Права администратора</h1>
          <p class="lead">Ваш аккаунт имеет роль ADMIN.</p>
          <ul><li>Просмотр списка студентов и сведений о заселении.</li><li>Создание, редактирование и удаление записей.</li></ul>
          <a class="button primary" routerLink="/students">К студентам</a>
          <h2>Экспорт студентов</h2>
          <button type="button" class="secondary" [disabled]="!realtime.connected() || realtime.exporting()"
                  (click)="realtime.exportStudents()">Скачать CSV</button>
          @if (realtime.exportFeedback()) {
            <p role="status">{{ realtime.exportFeedback() }}</p>
          }
          <app-csv-import />
          <div class="section-heading">
            <h2>Журнал действий</h2>
            <label class="limit-control">
              Последних записей
              <select #auditLimit (change)="realtime.setAuditLimit(+auditLimit.value)">
                @for (limit of realtime.auditLimits; track limit) {
                  <option [value]="limit" [selected]="limit === realtime.auditLimit()">{{ limit }}</option>
                }
              </select>
            </label>
          </div>
          @if (realtime.connected()) {
            @if (realtime.auditError()) {
              <p role="alert">{{ realtime.auditError() }}</p>
            }
            @if (realtime.auditLoading() && realtime.events().length === 0) {
              <p role="status">Загружаем записи журнала…</p>
            } @else if (realtime.events().length > 0) {
              <ul>
                @for (event of realtime.events(); track event.eventId) {
                  <li>
                    {{ event.occurredAt | date:'dd.MM.yyyy HH:mm:ss' }} · {{ event.actor }} ·
                    {{ actionLabels[event.action] }} · ИСУ {{ event.previousIsu ?? event.nextIsu }}
                    @if (event.previousIsu != null && event.nextIsu != null && event.previousIsu !== event.nextIsu) {
                      → {{ event.nextIsu }}
                    }
                  </li>
                }
              </ul>
            } @else if (!realtime.auditError()) {
              <p>Записей пока нет.</p>
            }
          } @else if (realtime.connectionFailed()) {
            <p role="status">Не удалось подключить журнал. Повторяем подключение…</p>
            <button type="button" class="secondary" (click)="realtime.retryConnection()">Подключиться снова</button>
          } @else {
            <p role="status">Журнал подключается через WebRTC.</p>
          }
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
  readonly realtime = inject(RealtimeStore);
  readonly actionLabels = {created: 'Создание', updated: 'Изменение', deleted: 'Удаление'};
  readonly kind = this.route.snapshot.data['kind'];
  readonly returnUrl = safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl'));

}
