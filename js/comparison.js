import { readField } from '../shared/fields.js';
import { articleToText } from './article.js';
import { make } from './dom.js';
import { paragraph, strong } from './parts.js';
import { photoAddress } from './pieces.js';
import { compareWords } from './word-diff.js';

const CONTEXT_WORDS = 10;

const LABELS = {
  title: 'Title',
  subtitle: 'Subtitle',
  when: 'Date and time',
  where: 'Place',
  leader: 'Leader',
  readMore: 'Web page with more details',
  signUp: 'How to sign up',
  author: 'Name',
  contact: 'Email or phone',
  body: 'Text',
  note: 'Note to the editor',
  answer: 'Answer',
};

const TEXT_FIELDS = Object.keys(LABELS);

const splitIntoWords = (text) => text.match(/\s*\S+|\s+$/g) || [];

// Long stretches without a change are cut short, so that the changes themselves are easy to find.
const shortenSame = (text, isFirst, isLast) => {
  const words = splitIntoWords(text);
  if (words.length <= CONTEXT_WORDS * 2) return text;
  const start = isFirst ? '' : words.slice(0, CONTEXT_WORDS).join('');
  const end = isLast ? '' : words.slice(-CONTEXT_WORDS).join('');
  return `${start.trimEnd()} … ${end}`;
};

const markChanges = (before, after) =>
  compareWords(before, after).map(({ type, text }, i, all) => {
    if (type === 'same') return shortenSame(text, i === 0, i === all.length - 1);
    return make(type === 'added' ? 'ins' : 'del', {}, text);
  });

const createEntry = (label, ...content) => make('div', { className: 'comparison' }, make('h2', {}, label), ...content);

const createPhoto = (photo, text, caption) =>
  make('div', { className: 'compared-photo' },
    make('img', { src: photoAddress(photo), alt: '' }),
    make('div', {}, paragraph(strong(text)), caption && make('p', {}, caption)));

const findPhoto = (photos, { id }) => photos.find((photo) => photo.id === id);

const NO_CAPTION = 'no caption';

const comparePhotos = (before, after) => [
  ...after.map((photo, i) => {
    const old = findPhoto(before, photo);
    const caption = photo.caption.trim();
    if (!old) return createPhoto(photo, `Photo ${i + 1} is new.`, caption || NO_CAPTION);
    return old.caption.trim() !== caption && createPhoto(photo, `Photo ${i + 1} has a different caption.`, markChanges(old.caption.trim() || NO_CAPTION, caption || NO_CAPTION));
  }),
  ...before.filter((photo) => !findPhoto(after, photo)).map((photo) => createPhoto(photo, 'This photo was taken out.', photo.caption.trim())),
].filter(Boolean);

const toText = (name, value) => (name === 'body' ? articleToText(value) : value.trim());

const KINDS = { article: 'an article', event: 'an event', dates: 'a list of events' };

// Shows what became of the first version, field by field, and answers with nothing where no words are different.
export function compareVersions(before, after, names = TEXT_FIELDS) {
  const texts = names
    .filter((name) => name in LABELS)
    .map((name) => ({ name, old: toText(name, before[name] || ''), current: toText(name, after[name] || '') }))
    .filter(({ old, current }) => old !== current)
    .map(({ name, old, current }) => createEntry(LABELS[name], make('p', {}, markChanges(old, current))));
  const photos = comparePhotos(before.photos, after.photos);
  return [
    before.kind !== after.kind && createEntry('What it is', make('p', {}, `It was ${KINDS[before.kind]}, and is now ${KINDS[after.kind]}.`)),
    ...texts,
    photos.length > 0 && createEntry('Photos', ...photos),
  ].filter(Boolean);
}

// The same for somebody who knows that something is different.
export function describeChanges(before, after) {
  const changes = compareVersions(before, after);
  return changes.length ? changes : [paragraph('Only the look of the text, a link, or the size or place of a photo is different.')];
}

// For two versions that were changed at the same time, of which only the named fields matter.
export function compareFields(theirs, mine, names) {
  const isCaption = (name) => name.startsWith('caption ');
  const texts = names.filter((name) => name in LABELS || isCaption(name)).map((name) => {
    const [old, current] = [theirs, mine].map((version) => toText(name, readField(version, name) || ''));
    return createEntry(isCaption(name) ? 'Caption of a photo' : LABELS[name], make('p', {}, markChanges(old, current)));
  });
  const kind = names.includes('kind') && createEntry('What it is', make('p', {}, `On this page it is ${KINDS[mine.kind]}, and in the other place it is ${KINDS[theirs.kind]}.`));
  return [kind, ...texts].filter(Boolean);
}

export const createLegend = (added, removed) => paragraph(make('ins', {}, added), ' ', make('del', {}, removed));
