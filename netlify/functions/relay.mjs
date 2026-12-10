import { handle } from '../../lib/relay.js';
export default handle;
export const config = { path: '/api/relay', rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
