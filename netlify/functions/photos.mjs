import { handle } from '../../server/netlify.js';

export default handle;

// Not limited per visitor: email services fetch the photos for all their readers from a few addresses.
export const config = {
  path: '/photos/*',
};
