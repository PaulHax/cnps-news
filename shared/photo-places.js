import { isSame } from './fields.js';

// Photos are kept beside the text of an article. The place of a photo is the number of paragraphs before it.
// Where several stand between the same two paragraphs, the parts after the decimal point tell which comes first.

// Beyond the end of any text, so photos with such a place stay at the end while the text grows. Those that nobody has moved come last.
const LAST = 1_000_000;
export const UNMOVED = 2 * LAST;

// A small or medium photo stands beside the text that follows it, so it needs a paragraph after it.
export const isSidePhoto = (size) => size === 'small' || size === 'medium';

export const placeOf = ({ place, size }, count) => Math.min(Math.floor(place), isSidePhoto(size) ? Math.max(count - 1, 0) : count);

const byPlace = (a, b) => a.place - b.place;

export const photosAt = (photos, place, count) => photos.filter((photo) => placeOf(photo, count) === place).sort(byPlace);

// The photos from top to bottom, however they are listed.
export const inOrder = (photos, count) => [...photos].sort((a, b) => placeOf(a, count) - placeOf(b, count) || byPlace(a, b));

const PARAGRAPH = null;

// The paragraphs and photos of an article, from top to bottom.
const toRow = (photos, count) =>
  Array.from({ length: count + 1 }, (_, i) => [...photosAt(photos, i, count).map(({ id }) => id), ...(i < count ? [PARAGRAPH] : [])]).flat();

// Moves a photo past the paragraph or the photo above it (-1) or below it (1).
// Answers with all photos, and with what it has passed: null for a paragraph, or the id of a photo. At either end it stays where it is.
export function movePhoto(photos, id, step, count) {
  const row = toRow(photos, count);
  const at = row.indexOf(id);
  const to = at + step;
  const isSide = photos.some((photo) => photo.id === id && isSidePhoto(photo.size));
  const isAtEnd = row[to] === undefined || (isSide && step > 0 && !row.includes(PARAGRAPH, to + 1));
  if (isAtEnd) return { photos };
  const next = [...row];
  [next[at], next[to]] = [row[to], id];
  const start = next.lastIndexOf(PARAGRAPH, to) + 1;
  const end = next.indexOf(PARAGRAPH, to);
  const group = next.slice(start, end < 0 ? next.length : end);
  const paragraphs = next.slice(0, start).filter((item) => item === PARAGRAPH).length;
  // Whoever moves the photos at the end back to where they were has moved none of them.
  const isAsAdded = isSame(photos.map((photo) => photo.id).filter((photoId) => group.includes(photoId)), group);
  const placeAtEnd = (i) => (isAsAdded ? UNMOVED : LAST + i);
  const placeIn = (i) => (paragraphs === count ? placeAtEnd(i) : paragraphs + i / group.length);
  return {
    passed: row[to],
    photos: photos.map((photo) => (group.includes(photo.id) ? { ...photo, place: placeIn(group.indexOf(photo.id)) } : photo)),
  };
}

// Every program breaks the lines of a paragraph at other places, and a browser writes some of the spaces in another way.
const withPlainSpaces = (blocks) => blocks.map((block) => block.replace(/(?:\s|&nbsp;)+/g, ' '));

const countSame = (blocks, others) => {
  const at = blocks.findIndex((block, i) => block !== others[i]);
  return at < 0 ? blocks.length : at;
};

const isOnce = (blocks, block) => blocks.includes(block) && blocks.indexOf(block) === blocks.lastIndexOf(block);

// Photos that come to stand at the same spot stay in the order they had.
const keepOrder = (before, after) => {
  const order = before.map((_, i) => i).sort((a, b) => before[a].place - before[b].place);
  const isBefore = (a, b) => after[a].place < after[b].place || (after[a].place === after[b].place && a < b);
  return after.map((photo, at) => {
    const spot = Math.floor(photo.place);
    const group = order.filter((i) => Math.floor(after[i].place) === spot);
    const isInOrder = group.every((i, rank) => !rank || isBefore(group[rank - 1], i));
    return isInOrder ? photo : { ...photo, place: spot + group.indexOf(at) / group.length };
  });
};

// Keeps photos beside the same paragraphs when others are added, changed or taken out.
export function followText(photos, beforeBlocks, afterBlocks) {
  if (!photos.length) return photos;
  const [before, after] = [beforeBlocks, afterBlocks].map(withPlainSpaces);
  const above = countSame(before, after);
  const below = Math.min(countSame([...before].reverse(), [...after].reverse()), Math.min(before.length, after.length) - above);
  const longer = after.length - before.length;
  const shiftOf = (at) => (isOnce(before, before[at]) && isOnce(after, before[at]) ? after.indexOf(before[at]) - at : null);
  const move = (place) => {
    const paragraphs = Math.floor(place);
    if (paragraphs <= above || paragraphs > before.length) return place;
    if (paragraphs > before.length - below) return place + longer;
    // Between two texts that differ in several places, the paragraph above the photo tells where it belongs, or else the one below it.
    const shift = shiftOf(paragraphs - 1) ?? (paragraphs === before.length - below ? longer : shiftOf(paragraphs));
    return place + (shift ?? Math.min(after.length - below - paragraphs, 0));
  };
  return keepOrder(photos, photos.map((photo) => ({ ...photo, place: move(photo.place) })));
}

// Which photos at the same spot come first.
const rankOf = (place) => (place < LAST ? place % 1 : place);

// Tells a photo that somebody has moved from one that has only gone along with the text. Paragraphs that are in one text only say nothing about it.
export function isMoved(old, before, photo, after) {
  if (rankOf(old.place) !== rankOf(photo.place)) return true;
  const [was, is] = [before, after].map(withPlainSpaces);
  const [above, aboveNow] = [old, photo].map(({ place }) => Math.floor(place));
  if (isSame(was, is)) return above !== aboveNow;
  return was.some((block, i) => isOnce(was, block) && isOnce(is, block) && (i < above) !== (is.indexOf(block) < aboveNow));
}
