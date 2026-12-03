import {PageServerLoad} from '@analogjs/router';
import {pageLoad} from '../../../../server/utils/page-load';
export const load = ({event, params}: PageServerLoad) => pageLoad(event, 'detail', params || {});
