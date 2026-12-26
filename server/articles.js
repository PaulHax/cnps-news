import { fingerprint, hasField, isSame, LONGEST, LONGEST_QUESTION, PHOTO_DETAILS, readField, withFields } from '../shared/fields.js';
import { idOf, isId } from './ids.js';
import { refuse } from './replies.js';

const KINDS = ['article', 'event', 'dates'];
const SIZES = ['large', 'small'];
const TEXTS = ['title', 'subtitle', 'when', 'where', 'leader', 'signUp', 'readMore', 'body', 'author', 'contact', 'note', 'answer'];
// What readers see. The newsletter uses these from the approved version, whatever a writer changes later.
const PRINTED_FIELDS = ['kind', 'title', 'subtitle', 'when', 'where', 'leader', 'signUp', 'readMore', 'body', 'author', 'photos'];

const MAX_PHOTOS = 12;
// Counts photos that were taken out as well, because they stay stored in case they are wanted back.
const MAX_STORED_PHOTOS = 60;

const MOST_ANSWERS = 10;

const COPY_EVERY_MS = 10 * 60 * 1000;
const FEW_WORDS = 5;

const EMPTY_TEXT = Object.fromEntries(TEXTS.map((name) => [name, '']));

const isUsable = {
  kind: (value) => KINDS.includes(value),
  place: (value) => Number.isFinite(value) && value >= 0,
  size: (value) => SIZES.includes(value),
};

// Takes from a request only the fields an article has, each with a value that makes sense for it.
export function pickFields(input) {
  const entries = Object.entries(input).filter(([name, value]) => {
    const [detail] = name.split(' ');
    return Object.hasOwn(isUsable, detail) ? isUsable[detail](value) : Object.hasOwn(LONGEST, detail) && typeof value === 'string';
  });
  const tooLong = entries.find(([name, value]) => value.length > LONGEST[name.split(' ')[0]]);
  if (tooLong) refuse(413, 'too-long', { field: tooLong[0] });
  return Object.fromEntries(entries);
}

const pick = (source, names) => Object.fromEntries(names.map((name) => [name, source[name]]));

const findPhoto = (photos, { id }) => photos.find((photo) => photo.id === id);

const approvalOf = (article, now) => ({ ...pick(article, PRINTED_FIELDS), approvedAt: now, copiedAt: now });

export const createArticle = ({ id, fields, photos = [], now }) => ({
  id,
  kind: 'article',
  ...EMPTY_TEXT,
  ...Object.fromEntries(['kind', ...TEXTS].filter((name) => name in fields).map((name) => [name, fields[name]])),
  photos,
  storedPhotos: photos.map((photo) => photo.id),
  status: 'writing',
  question: '',
  answered: [],
  approved: null,
  version: 1,
  createdAt: now,
  savedAt: now,
  copiedAt: now,
  sentAt: 0,
  askedAt: 0,
  keptAt: 0,
  asideAt: 0,
  removedAt: 0,
});

export const createOwnPiece = ({ id, fields, photos, now }) => {
  const article = { ...createArticle({ id, fields, photos, now }), status: 'sent', sentAt: now, isOwn: true };
  return { ...article, approved: approvalOf(article, now) };
};

// A piece used again next month starts from what was printed.
export const duplicateArticle = (article, { id, photos, now }) =>
  createOwnPiece({ id, fields: { ...pick(article.approved, PRINTED_FIELDS), contact: article.contact }, photos, now });

const comparable = (version) => ({
  ...pick(version, PRINTED_FIELDS),
  photos: version.photos.map((photo) => [photo.id, ...PHOTO_DETAILS.map((name) => photo[name])]),
});

export const hasPendingChanges = (article) =>
  Boolean(article.approved) && !isSame(comparable(article), comparable(article.approved));

// Stands for exactly what readers would see if this were approved now.
const lookOf = (article) => idOf(JSON.stringify(comparable(article)));

export const withState = (article) => ({ ...article, look: lookOf(article), hasPendingChanges: hasPendingChanges(article) });

const change = (article, changes, now) => {
  const names = Object.keys(changes).filter((name) => !isSame(changes[name], article[name]));
  return names.length ? { ...article, ...pick(changes, names), version: article.version + 1, savedAt: now } : article;
};

// Repeats on the writer's photos what the editor did to the given details of the approved ones, except where the writer has changed the same one.
const mergePhotos = (photos, before, after, details) => {
  const merge = (photo) => {
    const old = findPhoto(before, photo);
    const next = findPhoto(after, photo);
    return old && next ? { ...photo, ...pick(next, details.filter((name) => photo[name] === old[name])) } : photo;
  };
  const isTakenOut = (photo) => findPhoto(before, photo) && !findPhoto(after, photo);
  // A photo that was added follows the same one in both versions.
  const add = (list, photo) => {
    const earlier = after.slice(0, after.indexOf(photo)).reverse().find((other) => findPhoto(list, other));
    const at = earlier ? list.indexOf(findPhoto(list, earlier)) + 1 : 0;
    return [...list.slice(0, at), photo, ...list.slice(at)];
  };
  const added = after.filter((photo) => !findPhoto(before, photo) && !findPhoto(photos, photo));
  return added.reduce(add, photos.filter((photo) => !isTakenOut(photo)).map(merge));
};

// The editor works on the approved version. The writer's version gets the same change, except where the writer has changed it since.
const changeApproved = (article, changes, now) => {
  const { approved } = article;
  const names = PRINTED_FIELDS.filter((name) => name in changes && !isSame(changes[name], approved[name]));
  if (!names.length) return article;
  const shared = names.filter((name) => name !== 'photos' && isSame(article[name], approved[name]));
  // Photos move along with the paragraphs of the text they are in, and the writer's text can be a different one.
  const isTextApart = names.includes('body') && !shared.includes('body');
  const details = PHOTO_DETAILS.filter((name) => name !== 'place' || !isTextApart);
  const photos = names.includes('photos') ? { photos: mergePhotos(article.photos, approved.photos, changes.photos, details) } : {};
  return {
    ...change(article, { ...pick(changes, shared), ...photos }, now),
    version: article.version + 1,
    approved: { ...approved, ...pick(changes, names), approvedAt: now },
  };
};

// The two versions of an article: the writers' page shows and changes the first, the editor's page the second.
// Both are changed by functions that take the version and the article, and answer with the version's new fields.
export const VERSIONS = {
  written: {
    read: (article) => article,
    change: (article, toChanges, now) => change(article, toChanges(article, article), now),
    noteCopy: (article, now) => ({ ...article, copiedAt: now }),
  },
  approved: {
    read: ({ approved }) => approved || refuse(409, 'not-approved'),
    change: (article, toChanges, now) => changeApproved(article, toChanges(VERSIONS.approved.read(article), article), now),
    noteCopy: (article, now) => ({ ...article, approved: { ...article.approved, copiedAt: now } }),
  },
};

// A page says for each field which words it has seen there or has already sent, by their fingerprints.
// Only words it does not know are somebody else's, so nothing is replaced unseen, and a page never clashes with itself.
export const saveFields = ({ fields = {}, knows = {} }) => (version, article) => {
  const wanted = Object.entries(pickFields(fields)).filter(([name, value]) => hasField(version, name) && !isSame(readField(version, name), value));
  const isKnown = (name) => Array.isArray(knows[name]) && knows[name].includes(fingerprint(readField(version, name)));
  const clashing = wanted.map(([name]) => name).filter((name) => !isKnown(name));
  if (clashing.length) refuse(409, 'changed-elsewhere', { article: withState(article), fields: clashing });
  // Whoever goes on writing an article that was removed wants to have it after all.
  return wanted.length ? { ...withFields(version, Object.fromEntries(wanted)), removedAt: 0 } : version;
};

const wordsOf = (html) => html.replace(/<[^<>]*>/g, ' ').split(/\s+/).filter(Boolean);

const countLostWords = (before, after) => {
  const left = after.reduce((counts, word) => counts.set(word, (counts.get(word) || 0) + 1), new Map());
  return before.filter((word) => {
    const count = left.get(word) || 0;
    left.set(word, count - 1);
    return count <= 0;
  }).length;
};

export const copyOf = (version, now = version.approvedAt || version.savedAt) => ({
  id: `${now}-${lookOf(version)}`,
  savedAt: now,
  ...pick(version, PRINTED_FIELDS),
});

const isBlank = ({ kind, photos, ...version }) => !photos.length && TEXTS.every((name) => !version[name]?.trim());

// A copy is kept every few minutes, and at once when many words disappear, which is usually an accident.
export function needsCopy(before, after, now) {
  if (isBlank(pick(before, PRINTED_FIELDS)) || isSame(comparable(before), comparable(after))) return false;
  const words = wordsOf(before.body);
  const lost = countLostWords(words, wordsOf(after.body));
  return now - before.copiedAt > COPY_EVERY_MS || (lost >= FEW_WORDS && lost > words.length * 0.3);
}

// A write can succeed although its answer is lost, and is then tried again, so the photo may already be there.
export const addPhoto = (photo, at = Infinity) => ({ photos }, { storedPhotos }) => {
  if (findPhoto(photos, photo)) return {};
  const isStored = storedPhotos.includes(photo.id);
  if (photos.length >= MAX_PHOTOS || (!isStored && storedPhotos.length >= MAX_STORED_PHOTOS)) refuse(409, 'too-many-photos');
  return { photos: [...photos.slice(0, at), photo, ...photos.slice(at)] };
};

const toSide = (size) => Math.min(Math.max(parseInt(size, 10) || 0, 0), 10_000);

export const createPhoto = (id, { width, height, ...details }) => ({
  id, caption: '', width: toSide(width), height: toSide(height), ...pickFields(pick(details, PHOTO_DETAILS)),
});

export const putPhotoBack = (id, { at, ...details }) => (version, article) => {
  if (!article.storedPhotos.includes(id)) refuse(404, 'not-found');
  return addPhoto(createPhoto(id, details), Number.isInteger(at) && at >= 0 ? at : Infinity)(version, article);
};

export const withStoredPhotos = (article) => {
  const ids = [...article.photos, ...(article.approved?.photos || [])].map(({ id }) => id);
  return { ...article, storedPhotos: [...new Set([...article.storedPhotos, ...ids])] };
};

const cleanQuestion = (question) => String(question || '').slice(0, LONGEST_QUESTION);

const cleanAnswered = (answered) =>
  (Array.isArray(answered) ? answered : [])
    .slice(-MOST_ANSWERS)
    .map(({ question, answer }) => ({ question: cleanQuestion(question), answer: String(answer || '').slice(0, LONGEST.answer) }));

const TIMES = ['createdAt', 'savedAt', 'copiedAt', 'sentAt', 'askedAt', 'keptAt', 'asideAt', 'removedAt'];

const pickTimes = (input, names) => Object.fromEntries(names.map((name) => [name, Number(input[name]) || 0]));

// Makes an article from a saved copy, taking over only what an article has.
// A page may still show the lost one, and takes in only a higher version than it has, so counting starts at the present time.
export function rebuildArticle(input, now) {
  const rebuildPhotos = (photos) => photos.filter(({ id }) => isId(id)).map((photo) => createPhoto(photo.id, photo));
  const rebuild = ({ photos = [], ...fields }) =>
    createArticle({ id: input.id, fields: pickFields(fields), photos: rebuildPhotos(photos), now: 0 });
  const { approved } = input;
  return withStoredPhotos({
    ...rebuild(input),
    ...pickTimes(input, TIMES),
    version: now,
    status: input.status === 'sent' ? 'sent' : 'writing',
    question: cleanQuestion(input.question),
    answered: cleanAnswered(input.answered),
    ...(input.isOwn ? { isOwn: true } : {}),
    approved: approved ? { ...pick(rebuild(approved), PRINTED_FIELDS), ...pickTimes(approved, ['approvedAt', 'copiedAt']) } : null,
  });
}

export const removePhoto = (id) => ({ photos }) => ({ photos: photos.filter((photo) => photo.id !== id) });

export const restoreCopy = (copy) => () => pick(copy, PRINTED_FIELDS);

const refuseUnlessSeen = (article, look, version = article) => {
  if (look !== lookOf(version)) refuse(409, 'changed-elsewhere', { article: withState(article) });
};

// The editor approves exactly what was read. If it looks different by now, it has to be read once more.
export const approve = (article, look, now) => {
  refuseUnlessSeen(article, look);
  return { ...article, version: article.version + 1, approved: approvalOf(article, now) };
};

export const keepApproved = (article, look, now) => {
  refuseUnlessSeen(article, look);
  return { ...change(article, pick(VERSIONS.approved.read(article), PRINTED_FIELDS), now), keptAt: now };
};

// Takes such a decision back: the version that was not chosen, of which there is a copy, is there again.
// That is not done to words that have been changed since.
export const takeBack = (article, { choice, look }, copy, now) => {
  const version = pick(copy, PRINTED_FIELDS);
  if (choice === 'approve') {
    refuseUnlessSeen(article, look, VERSIONS.approved.read(article));
    return { ...article, version: article.version + 1, approved: { ...version, approvedAt: copy.savedAt, copiedAt: now } };
  }
  refuseUnlessSeen(article, look);
  return { ...change(article, version, now), keptAt: 0 };
};

export const send = (now) => () => ({ status: 'sent', sentAt: now, removedAt: 0 });

// An answer stays with the article when something else is asked.
export const ask = (article, question, now) => {
  const { answer, answered = [] } = article;
  return change(article, {
    status: 'writing',
    question: cleanQuestion(question),
    answer: '',
    askedAt: now,
    ...(answer.trim() ? { answered: cleanAnswered([...answered, { question: article.question, answer }]) } : {}),
  }, now);
};

export const setRemoved = (isRemoved, now) => () => ({ removedAt: isRemoved ? now : 0 });

// Only the editor sees this, so it does not count as a change to the article.
export const setAside = (article, isAside, now) => ({ ...article, asideAt: isAside ? now : 0 });

const shorten = (text, longest) => text.replace(/\s+/g, ' ').trim().slice(0, longest);

const openingOf = (html) => shorten(html.slice(0, 5000).replace(/<[^<>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&'), 160);

const DESCRIBED = ['id', 'kind', 'status', 'isOwn', 'contact', 'createdAt', 'savedAt', 'sentAt', 'askedAt', 'asideAt', 'removedAt'];

// The lists show many articles at once, so they get only this much of each.
export const summaryOf = (article) => ({
  ...pick(article, DESCRIBED),
  title: shorten(article.title, 160),
  when: shorten(article.when, 160),
  author: shorten(article.author, 160),
  question: shorten(article.question, 160),
  opening: openingOf(article.body),
  photoCount: article.photos.length,
  approvedAt: article.approved?.approvedAt || 0,
  hasPendingChanges: hasPendingChanges(article),
});
