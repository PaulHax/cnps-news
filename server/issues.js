import { fingerprint, isSame, LONGEST } from '../shared/fields.js';
import { cleanLook } from '../shared/look.js';
import { pickItems } from '../shared/outline.js';
import { refuse } from './replies.js';

const MAX_ITEMS = 300;
const MAX_ACCEPTED = 500;
const LONGEST_MARK = 40;

const cleanMark = (mark) => String(mark || '').slice(0, LONGEST_MARK);

// A piece kept from the newsletter before is suggested again for the next one.
// The mark stands for the words a piece was pasted with, and tells whether they have changed when it is pasted again.
const cleanItem = ({ id, inside, isKept, pasted }) => ({
  id: String(id),
  inside: Boolean(inside),
  isKept: Boolean(isKept),
  ...(pasted ? { pasted: cleanMark(pasted) } : {}),
});

// Every article can be in the newsletter only once.
const cleanItems = (items) => {
  if (items.length > MAX_ITEMS) refuse(409, 'too-many-pieces');
  return items.filter((item) => item?.id).map(cleanItem).filter(({ id }, i, all) => all.findIndex((item) => item.id === id) === i);
};

const cleanTitle = (title) => String(title || '').slice(0, LONGEST.title);

// Things to check that the editor has looked at and found to be fine.
const cleanAccepted = (accepted) => accepted.slice(-MAX_ACCEPTED).map((text) => String(text).slice(0, 1000));

// When the newsletter was last copied, and a stand-in for how it was then.
const cleanCopied = ({ look, at }) => ({ look: cleanMark(look), at: Number(at) || 0 });

export const createIssue = ({ id, title, items = [], now }) => ({
  id,
  title: cleanTitle(title),
  items: cleanItems(items),
  accepted: [],
  copied: null,
  look: null,
  version: 1,
  createdAt: now,
  savedAt: now,
  sentAt: 0,
  removedAt: 0,
});

// Makes a newsletter from a saved copy, taking over only what a newsletter has. Its version is as high as an article's, for the same reason.
export const rebuildIssue = ({ id, title, items = [], accepted = [], copied, look, createdAt, savedAt, sentAt, removedAt }, now) => ({
  ...createIssue({ id, title, items, now: Number(createdAt) || 0 }),
  version: now,
  accepted: cleanAccepted(accepted),
  copied: copied ? cleanCopied(copied) : null,
  look: sentAt ? cleanLook(look) : null,
  savedAt: Number(savedAt) || 0,
  sentAt: Number(sentAt) || 0,
  removedAt: Number(removedAt) || 0,
});

// As with articles, a page says by fingerprint what it has seen or already sent. Anything it does not know is not replaced.
// The look is the one for new newsletters. It stays with a newsletter from the moment that one has gone out.
export function changeIssue(issue, { fields = {}, knows = {}, sent, removed }, look, now) {
  const { title, items, accepted, copied } = fields;
  const wanted = {
    ...(typeof title === 'string' ? { title: cleanTitle(title) } : {}),
    ...(Array.isArray(items) ? { items: cleanItems(items) } : {}),
    ...(Array.isArray(accepted) ? { accepted: cleanAccepted(accepted) } : {}),
  };
  const isKnown = (name) => Array.isArray(knows[name]) && knows[name].includes(fingerprint(issue[name]));
  const clashing = Object.keys(wanted).filter((name) => !isSame(wanted[name], issue[name]) && !isKnown(name));
  if (clashing.length) refuse(409, 'changed-elsewhere', { issue, fields: clashing });
  const isLaterCopy = copied && Number(copied.at) > (issue.copied?.at || 0);
  return {
    ...issue,
    ...wanted,
    ...(isLaterCopy ? { copied: cleanCopied(copied) } : {}),
    ...(typeof sent === 'boolean' ? { sentAt: sent ? now : 0, look: sent ? cleanLook(issue.sentAt ? issue.look : look) : null } : {}),
    ...(typeof removed === 'boolean' ? { removedAt: removed ? now : 0 } : {}),
    version: issue.version + 1,
    savedAt: now,
  };
}

export const withoutArticles = (issue, ids) =>
  ids.length ? { ...issue, items: pickItems(issue.items, ({ id }) => !ids.includes(id)), version: issue.version + 1 } : issue;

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
