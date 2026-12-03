import {RouteMeta} from '@analogjs/router';
import {authenticated} from '../core/auth/auth.guards';
export const routeMeta: RouteMeta = {canActivate: [authenticated]};
export {ProfileComponent as default} from './profile/profile.component';
