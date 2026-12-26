import { nameOfIssue } from './newsletters.js';
import { isBlank, printedOf } from './pieces.js';
import { plural, quote } from './text.js';

// The articles that are in no newsletter. The server describes them in short, and the ones already loaded are described the same way.
export const describeLoaded = (article) => {
  const { kind, title, author, body, photos } = printedOf(article);
  return { ...article, kind, title, author, opening: body, photoCount: photos.length, approvedAt: article.approved?.approvedAt || 0 };
};

export const isUnused = ({ isOwn, kind, title, opening, photoCount }) => isOwn && isBlank({ kind, title, body: opening, photos: Array(photoCount) });

// One that was approved before is undecided again when its writer has sent it once more.
const isUndecided = ({ isOwn, asideAt, approvedAt, sentAt, removedAt }) => !isOwn && !removedAt && sentAt > Math.max(asideAt, approvedAt);

export const isNew = (article) => isUndecided(article) && article.status === 'sent';

// Sent, and given back to its writer with a question.
export const isAsked = (article) => isUndecided(article) && article.status === 'writing' && Boolean(article.question);

// New articles wait for whichever newsletter is being put together, or for the one after.
export const describeWaiting = (count, current) => {
  const where = current ? quote(nameOfIssue(current)) : 'the next newsletter';
  return count ? `${plural(count, 'new article')} ${count === 1 ? 'is' : 'are'} waiting for ${where}.` : `New articles will wait for ${where}.`;
};

export const SHELVES = [
  {
    name: 'Waiting for an answer to your question',
    fits: (article) => !article.removedAt && article.status === 'writing' && article.question && !isAsked(article),
  },
  { name: 'Not sent yet', fits: ({ status, question, removedAt }) => !removedAt && status === 'writing' && !question },
  { name: 'Set aside or taken out', fits: (article) => !article.removedAt && article.status === 'sent' && !isNew(article) },
  { name: 'Removed by the writer', fits: ({ removedAt }) => removedAt > 0 },
];
