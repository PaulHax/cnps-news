// The older newsletter page at "/" keeps its newsletters in the browser under these names.
const NAMES_KEY = 'cnps-newsletters';
const NEWSLETTER_PREFIX = 'cnps-nl-';

const readJSON = (key) => JSON.parse(localStorage.getItem(key) || 'null');

export const readOldNewsletters = () =>
  (readJSON(NAMES_KEY) || [])
    .map((name) => ({ name, ...readJSON(`${NEWSLETTER_PREFIX}${name}`) }))
    .filter(({ body }) => body?.trim());
