import {RouteMeta} from '@analogjs/router';
import {administrator} from '../core/auth/auth.guards';
export const routeMeta: RouteMeta = {canActivate: [administrator], data: {kind: 'admin'}};
export {StatusComponent as default} from './status/status.component';
