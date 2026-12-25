import { handle } from '../../server/netlify.js';

export default handle;

// Netlify reads these settings without running the file, so they have to be plain values.
export const config = {
  path: '/api/*',
  excludedPath: '/api/sign-in',
  rateLimit: { windowLimit: 300, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
