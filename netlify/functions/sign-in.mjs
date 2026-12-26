import { handle } from '../../server/netlify.js';

export default handle;

export const config = {
  path: '/api/sign-in',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
