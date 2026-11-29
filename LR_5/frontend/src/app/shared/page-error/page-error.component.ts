import {Component, input} from '@angular/core';
import {RouterLink} from '@angular/router';
@Component({selector: 'app-page-error', imports: [RouterLink], template: `
<section class="card status-card"><h1>{{ status() === 404 ? 'Студент не найден' : 'Не удалось загрузить данные' }}</h1>
<p role="alert">{{ message() }}</p><p class="muted">Код {{ status() }}</p>
@if (status() >= 500) { <button class="secondary" (click)="retry()">Повторить</button> }
<a class="button secondary" routerLink="/students">К списку студентов</a></section>`})
export class PageErrorComponent { readonly status = input(503); readonly message = input(''); retry(): void { window.location.reload(); } }
