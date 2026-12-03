import {tap} from 'rxjs';
import {Component, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {injectLoad, RouteMeta} from '@analogjs/router';
import {load} from './(index).server';
import {StudentsComponent} from '../students/students.component';
import {StudentsStore} from '../../core/students/students.store';
import {authenticated} from '../../core/auth/auth.guards';
import {PageErrorComponent} from '../../shared/page-error/page-error.component';
export const routeMeta: RouteMeta = {canActivate: [authenticated], runGuardsAndResolvers: 'paramsOrQueryParamsChange'};
@Component({imports: [StudentsComponent, PageErrorComponent], template: `@for (page of [data()]; track page) { @if (page.status === 200) { <app-students-page /> } @else { <app-page-error [status]="page.status" [message]="page.error || ''" /> } }`})
export default class Page {
 private readonly store = inject(StudentsStore);
 readonly data = toSignal(injectLoad<typeof load>().pipe(tap(data => this.store.seedPage(data))), {requireSync: true});
}
