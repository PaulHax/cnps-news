import { fingerprint } from '../shared/fields.js';
import { groupOf, insertBefore, sectionOf } from '../shared/outline.js';
import { isSimilar } from './repeats.js';
import { lettersOf, tidy } from './text.js';

// A corrected newsletter is often pasted whole once more. Its articles are then matched with those already in the newsletter.

const markText = (text) => fingerprint(tidy(text));

// Stands for the words of a pasted article, with the title and the text apart. Word breaks its lines differently every time.
export const markOf = ({ title, body }) => `${markText(title)}.${markText(body)}`;

const textOf = (mark = '') => mark.split('.')[1];

// The surest sign comes first. An article whose title was corrected is still known by its text,
// and one without a title is only taken for another without one if the two have something in common.
const SIGNS = [
  (piece, { marks }) => marks.includes(piece.mark),
  (piece, { letters, pasted, article }) => piece.letters === letters && Boolean(letters || (pasted && isSimilar(piece.body, article.body))),
  (piece, { marks }) => Boolean(piece.body) && marks.map(textOf).includes(textOf(piece.mark)),
];

// Answers with the pasted articles, each with the item of the newsletter that it belongs to, if there is one.
export function matchPieces(pieces, items) {
  const wanted = pieces.map((piece) => ({ ...piece, mark: markOf(piece), letters: lettersOf(piece.title) }));
  const known = items.map((item) => ({
    ...item, letters: lettersOf(item.article.title), marks: [item.pasted, markOf(item.article)].filter(Boolean),
  }));
  const pairs = SIGNS.reduce((found, fits) => wanted.reduce((sofar, piece) => {
    const taken = [...sofar.values()];
    const item = !sofar.has(piece) && known.find((other) => !taken.includes(other) && fits(piece, other));
    return item ? new Map([...sofar, [piece, item]]) : sofar;
  }, found), new Map());
  return wanted.map((piece) => ({ piece, item: pairs.get(piece) || null }));
}

// Articles that were pasted before, but are not in what was pasted this time.
export const findMissing = (matches, items) =>
  items.filter(({ id, pasted }) => pasted && !matches.some(({ item }) => item?.id === id));

export const isSameOrder = (matches, items) => {
  const places = matches.filter(({ item }) => item).map(({ item }) => items.findIndex(({ id }) => id === item.id));
  return places.every((place, i) => !i || place > places[i - 1]);
};

const lastOf = (items, id) => groupOf(items, id).at(-1).id;

const topOf = (items, id) => sectionOf(items, id)?.id || id;

const insertAfter = (items, added, id) =>
  insertBefore(items, [added], items[items.findIndex((item) => item.id === id) + 1]?.id, added.inside);

// Puts each new item next to the one it follows in what was pasted, and leaves all the others where they are.
// "pasted" lists the items in the order in which they were pasted, with "isWanted" for those that should be in the newsletter.
export function mergeItems(items, pasted) {
  const first = pasted.find(({ id }) => items.some((item) => item.id === id));
  return pasted.reduce(({ list, last, section }, { isWanted, ...item }) => {
    const { id } = item;
    const isListed = list.some((other) => other.id === id);
    const nextSection = item.inside ? section : (isListed || isWanted) && id;
    if (isListed || !isWanted) return { list, last: isListed ? id : last, section: nextSection };
    const next = { last: id, section: nextSection };
    if (item.inside && section) {
      const follows = groupOf(list, section).some((other) => other.id === last);
      return { ...next, list: insertAfter(list, item, follows ? last : lastOf(list, section)) };
    }
    const added = { ...item, inside: false };
    if (last) return { ...next, list: insertAfter(list, added, lastOf(list, topOf(list, last))) };
    return { ...next, list: insertBefore(list, [added], topOf(list, first.id), false) };
  }, { list: items, last: null, section: null }).list;
}
