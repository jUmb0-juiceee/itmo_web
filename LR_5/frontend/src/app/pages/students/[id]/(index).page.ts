import {Component, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {injectLoad, RouteMeta} from '@analogjs/router';
import {load} from './(index).server';
import {StudentDetailComponent} from '../../student-detail/student-detail.component';
import {StudentsStore} from '../../../core/students/students.store';
import {authenticated} from '../../../core/auth/auth.guards';
import {PageErrorComponent} from '../../../shared/page-error/page-error.component';
export const routeMeta: RouteMeta = {canActivate: [authenticated], runGuardsAndResolvers: 'paramsOrQueryParamsChange'};
@Component({imports: [StudentDetailComponent, PageErrorComponent], template: `@if (data().status === 200) { <app-student-detail-page /> } @else { <app-page-error [status]="data().status" [message]="data().error || ''" /> }`})
export default class Page {
 readonly data = toSignal(injectLoad<typeof load>(), {requireSync: true});
 constructor() { inject(StudentsStore).seedPage(this.data()); }
}
