import { readField } from '../shared/fields.js';
import { inOrder, isMoved, placeOf } from '../shared/photo-places.js';
import { articleToText } from './article.js';
import { make } from './dom.js';
import { paragraph, strong } from './parts.js';
import { blocksOf, photoAddress } from './pieces.js';
import { listNames } from './text.js';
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

const EVERYTHING = [...Object.keys(LABELS), 'photos'];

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

// Answers with the ids of the photos that readers would find beside other words, or before a photo they used to come after.
const findMoved = (...versions) => {
  const [was, is] = versions.map(({ photos, body }) => {
    const blocks = blocksOf(body);
    const order = inOrder(photos, blocks.length);
    return { blocks, order: order.map(({ id }) => id), places: new Map(order.map((photo) => [photo.id, placeOf(photo, blocks.length)])) };
  });
  const both = was.order.filter((id) => is.places.has(id));
  const isMovedAway = (id) => isMoved({ place: was.places.get(id) }, was.blocks, { place: is.places.get(id) }, is.blocks);
  const isSwapped = (id) => both.some((other) => {
    const [wasFirst, isFirst] = [was, is].map(({ order }) => order.indexOf(other) < order.indexOf(id));
    return wasFirst !== isFirst && [was, is].every(({ places }) => places.get(other) === places.get(id));
  });
  return both.filter((id) => isMovedAway(id) || isSwapped(id));
};

const captionToText = (html) => articleToText(`<p>${html}</p>`);

const comparePhotos = (before, after) => {
  const moved = findMoved(before, after);
  const describe = (photo, i) => {
    const old = findPhoto(before.photos, photo);
    const caption = captionToText(photo.caption);
    if (!old) return createPhoto(photo, `Photo ${i + 1} is new.`, caption || NO_CAPTION);
    const oldCaption = captionToText(old.caption);
    const hasOtherCaption = oldCaption !== caption;
    const changes = [hasOtherCaption && 'has a different caption', moved.includes(photo.id) && 'stands in another place now'].filter(Boolean);
    return changes.length > 0 && createPhoto(photo, `Photo ${i + 1} ${listNames(changes)}.`,
      hasOtherCaption ? markChanges(oldCaption || NO_CAPTION, caption || NO_CAPTION) : caption);
  };
  return [
    ...after.photos.map(describe),
    ...before.photos.filter((photo) => !findPhoto(after.photos, photo)).map((photo) => createPhoto(photo, 'This photo was taken out.', captionToText(photo.caption))),
  ].filter(Boolean);
};

const toText = (name, value) => {
  if (name === 'body') return articleToText(value);
  return name.startsWith('caption ') ? captionToText(value) : value.trim();
};

const KINDS = { article: 'an article', event: 'an event', dates: 'a list of events' };

// Shows what became of the first version, field by field, and answers with nothing where no words are different.
export function compareVersions(before, after, names = EVERYTHING) {
  const texts = names
    .filter((name) => name in LABELS)
    .map((name) => ({ name, old: toText(name, before[name] || ''), current: toText(name, after[name] || '') }))
    .filter(({ old, current }) => old !== current)
    .map(({ name, old, current }) => createEntry(LABELS[name], make('p', {}, markChanges(old, current))));
  const photos = names.includes('photos') ? comparePhotos(before, after) : [];
  return [
    before.kind !== after.kind && createEntry('What it is', make('p', {}, `It was ${KINDS[before.kind]}, and is now ${KINDS[after.kind]}.`)),
    ...texts,
    photos.length > 0 && createEntry('Photos', ...photos),
  ].filter(Boolean);
}

// The same for somebody who knows that something is different.
export function describeChanges(before, after) {
  const changes = compareVersions(before, after);
  return changes.length ? changes : [paragraph('Only the look of the text, a link or the size of a photo is different.')];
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
