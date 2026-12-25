// Photos are kept beside the text of an article. The place of a photo is the number of paragraphs before it.
// Where several stand between the same two paragraphs, the parts after the decimal point tell which comes first.

// Beyond the end of any text. Photos with such a place, and those without any, stay at the end while the text grows.
const LAST = 1_000_000;

// A small photo stands beside the text that follows it, so it needs a paragraph after it.
export const placeOf = ({ place = LAST, size }, count) => Math.min(Math.floor(place), size === 'small' ? Math.max(count - 1, 0) : count);

const byPlace = ({ place: a = Infinity }, { place: b = Infinity }) => Number(a > b) - Number(a < b);

export const photosAt = (photos, place, count) => photos.filter((photo) => placeOf(photo, count) === place).sort(byPlace);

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
  const isSmall = photos.some((photo) => photo.id === id && photo.size === 'small');
  const isAtEnd = row[to] === undefined || (isSmall && step > 0 && !row.includes(PARAGRAPH, to + 1));
  if (isAtEnd) return { photos };
  const next = [...row];
  [next[at], next[to]] = [row[to], id];
  const start = next.lastIndexOf(PARAGRAPH, to) + 1;
  const end = next.indexOf(PARAGRAPH, to);
  const group = next.slice(start, end < 0 ? next.length : end);
  const paragraphs = next.slice(0, start).filter((item) => item === PARAGRAPH).length;
  const placeIn = (i) => (paragraphs === count ? LAST + i : paragraphs + i / group.length);
  return {
    passed: row[to],
    photos: photos.map((photo) => (group.includes(photo.id) ? { ...photo, place: placeIn(group.indexOf(photo.id)) } : photo)),
  };
}

const countSame = (blocks, others) => {
  const at = blocks.findIndex((block, i) => block !== others[i]);
  return at < 0 ? blocks.length : at;
};

// Keeps photos between the same paragraphs when others are added or taken out.
export function followText(photos, before, after) {
  const above = countSame(before, after);
  const below = Math.min(countSame([...before].reverse(), [...after].reverse()), Math.min(before.length, after.length) - above);
  const move = (place) => {
    const paragraphs = Math.floor(place);
    if (paragraphs <= above || paragraphs > before.length) return place;
    return paragraphs >= before.length - below ? place + after.length - before.length : Math.min(place, after.length - below);
  };
  return photos.map((photo) => (photo.place === undefined ? photo : { ...photo, place: move(photo.place) }));
}
