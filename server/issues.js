import { fingerprint } from '../shared/fields.js';
import { refuse } from './replies.js';

const MAX_ITEMS = 300;
const MAX_ACCEPTED = 500;

// A piece kept from the newsletter before is suggested again for the next one.
const cleanItem = ({ id, inside, isKept }) => ({
  id: String(id),
  inside: Boolean(inside),
  isKept: Boolean(isKept),
});

const isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Every article can be in the newsletter only once.
const cleanItems = (items) => {
  if (items.length > MAX_ITEMS) refuse(409, 'too-many-pieces');
  return items.filter((item) => item?.id).map(cleanItem).filter(({ id }, i, all) => all.findIndex((item) => item.id === id) === i);
};

const cleanTitle = (title) => String(title || '').slice(0, 300);

// Things to check that the editor has looked at and found to be fine.
const cleanAccepted = (accepted) => accepted.slice(-MAX_ACCEPTED).map((text) => String(text).slice(0, 1000));

export const createIssue = ({ id, title, items = [], now }) => ({
  id,
  title: cleanTitle(title),
  items: cleanItems(items),
  accepted: [],
  version: 1,
  createdAt: now,
  savedAt: now,
  sentAt: 0,
  removedAt: 0,
});

// As with articles, a page says by fingerprint which lists it has seen or already sent. A list it does not know is not replaced.
export function changeIssue(issue, { fields = {}, knows = {}, sent, removed }, now) {
  const { title, items, accepted } = fields;
  const nextItems = Array.isArray(items) ? cleanItems(items) : issue.items;
  const isKnown = Array.isArray(knows.items) && knows.items.includes(fingerprint(issue.items));
  if (!isSame(nextItems, issue.items) && !isKnown) refuse(409, 'changed-elsewhere', { issue, fields: ['items'] });
  const changes = {
    items: nextItems,
    ...(typeof title === 'string' ? { title: cleanTitle(title) } : {}),
    ...(Array.isArray(accepted) ? { accepted: cleanAccepted(accepted) } : {}),
    ...(typeof sent === 'boolean' ? { sentAt: sent ? now : 0 } : {}),
    ...(typeof removed === 'boolean' ? { removedAt: removed ? now : 0 } : {}),
  };
  return { ...issue, ...changes, version: issue.version + 1, savedAt: now };
}

// New pieces go before the given one, or at the end. A repeated request finds them already there.
export function insertItems(issue, items, before, now) {
  const added = cleanItems(items).filter((item) => !issue.items.some(({ id }) => id === item.id));
  if (!added.length) return issue;
  const found = issue.items.findIndex(({ id }) => id === before);
  const at = found < 0 ? issue.items.length : found;
  const next = cleanItems([...issue.items.slice(0, at), ...added, ...issue.items.slice(at)]);
  return { ...issue, items: next, version: issue.version + 1, savedAt: now };
}

// A newsletter that has gone out keeps its articles, even when it is taken off the list.
const holds = (articleId) => ({ items, removedAt, sentAt }) => (sentAt || !removedAt) && items.some(({ id }) => id === articleId);

export const findNewsletter = (issues, articleId) => {
  const holding = issues.filter(holds(articleId));
  const issue = holding.find(({ sentAt }) => sentAt) || holding[0];
  return issue ? { title: issue.title, sentAt: issue.sentAt } : null;
};
