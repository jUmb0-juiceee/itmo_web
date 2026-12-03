import {tap} from 'rxjs';
import {Component, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {injectLoad, RouteMeta} from '@analogjs/router';
import {load} from './edit.server';
import {StudentFormComponent} from '../../student-form/student-form.component';
import {StudentsStore} from '../../../core/students/students.store';
import {administrator} from '../../../core/auth/auth.guards';
import {PageErrorComponent} from '../../../shared/page-error/page-error.component';
export const routeMeta: RouteMeta = {canActivate: [administrator], runGuardsAndResolvers: 'paramsOrQueryParamsChange'};
@Component({imports: [StudentFormComponent, PageErrorComponent], template: `@for (page of [data()]; track page) { @if (page.status === 200) { <app-student-form-page /> } @else { <app-page-error [status]="page.status" [message]="page.error || ''" /> } }`})
export default class Page {
 private readonly store = inject(StudentsStore);
 readonly data = toSignal(injectLoad<typeof load>().pipe(tap(data => this.store.seedPage(data))), {requireSync: true});
}
