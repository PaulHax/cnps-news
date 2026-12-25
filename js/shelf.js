import { isBlank, printedOf } from './pieces.js';

// The articles that are in no newsletter. The server describes them in short, and the ones already loaded are described the same way.
export const describeLoaded = (article) => {
  const { kind, title, author, body, photos } = printedOf(article);
  return { ...article, kind, title, author, opening: body, photoCount: photos.length, approvedAt: article.approved?.approvedAt || 0 };
};

export const isUnused = ({ isOwn, kind, title, opening, photoCount }) => isOwn && isBlank({ kind, title, body: opening, photos: Array(photoCount) });

// One that was approved before counts as new again when its writer has sent it once more.
export const isNew = ({ status, isOwn, asideAt, approvedAt, sentAt, removedAt }) =>
  status === 'sent' && !isOwn && !removedAt && sentAt > Math.max(asideAt, approvedAt);

export const SHELVES = [
  { name: 'Waiting for an answer to your question', fits: ({ status, question, removedAt }) => !removedAt && status === 'writing' && question },
  { name: 'Not sent yet', fits: ({ status, question, removedAt }) => !removedAt && status === 'writing' && !question },
  { name: 'Set aside or taken out', fits: (article) => !article.removedAt && article.status === 'sent' && !isNew(article) },
  { name: 'Removed by the writer', fits: ({ removedAt }) => removedAt > 0 },
];
