import {RouteMeta} from '@analogjs/router';
import {administrator} from '../../core/auth/auth.guards';
export const routeMeta: RouteMeta = {canActivate: [administrator]};
export {StudentFormComponent as default} from '../student-form/student-form.component';
