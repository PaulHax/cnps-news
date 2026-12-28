import { isId } from './ids.js';

const MOST_PAGES = 30;

// Remembers the number of what a page has just sent, for as many pages as an article is likely to be open on.
export function noteArrival(record, { page, count }) {
  if (!isId(page) || !Number.isInteger(count)) return record;
  const others = Object.entries(record.arrived || {}).filter(([other]) => other !== page);
  return { ...record, arrived: Object.fromEntries([...others, [page, count]].slice(-MOST_PAGES)) };
}
