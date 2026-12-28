// The original editor at "/original" keeps its newsletters in the browser under these names.
const NAMES_KEY = 'cnps-newsletters';
const NEWSLETTER_PREFIX = 'cnps-nl-';

// The browser can be set to keep nothing, or have only part of it.
const readJSON = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};

export const readOldNewsletters = () =>
  (readJSON(NAMES_KEY) || [])
    .map((name) => ({ name, ...readJSON(`${NEWSLETTER_PREFIX}${name}`) }))
    .filter(({ body }) => body?.trim());
