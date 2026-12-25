import { isSame } from './fields.js';

// Used by the pages and by the server. The newsletter is a flat list. An item marked "inside" belongs to the nearest item above it that is not.

const indexOf = (items, id) => items.findIndex((item) => item.id === id);

const startOfGroup = (items, at) => items.slice(0, at + 1).findLastIndex((item) => !item.inside);

const endOfGroup = (items, start) => {
  const next = items.findIndex((item, i) => i > start && !item.inside);
  return next < 0 ? items.length : next;
};

// An item together with whatever is inside it.
export function groupOf(items, id) {
  const at = indexOf(items, id);
  return items[at].inside ? [items[at]] : items.slice(at, endOfGroup(items, at));
}

export const sectionOf = (items, id) => {
  const at = indexOf(items, id);
  return items[at]?.inside ? items[startOfGroup(items, at)] : null;
};

// The item that this one would go into, which is the section or article just above it.
export const possibleSectionOf = (items, id) => {
  const at = indexOf(items, id);
  return at < 1 || items[at].inside || items[at + 1]?.inside ? null : items[startOfGroup(items, at - 1)];
};

export function insertBefore(items, [first, ...rest], before, inside) {
  const found = indexOf(items, before);
  const at = found < 0 ? items.length : found;
  return [...items.slice(0, at), { ...first, inside }, ...rest, ...items.slice(at)];
}

export const without = (items, group) => items.filter((item) => !group.includes(item));

// Lists the items with every place where something could be put between them.
// Nothing with other items inside it can go inside a section itself, because there are only two levels.
export function findPlaces(items, { canGoInside, isSection }) {
  const placesAround = (item, i) => {
    const next = items[i + 1];
    const section = items[startOfGroup(items, i)].id;
    const endsSection = !next?.inside && (item.inside || isSection(item.id));
    return [
      (canGoInside || !item.inside) && { before: item.id, inside: item.inside, section: item.inside ? section : null },
      { item },
      canGoInside && endsSection && { before: next?.id || null, inside: true, section },
    ].filter(Boolean);
  };
  return [...items.flatMap(placesAround), { before: null, inside: false, section: null }];
}

export const putInside = (items, id) => items.map((item) => (item.id === id ? { ...item, inside: true } : item));

// The item goes below its old section, so that the ones after it stay where they are.
export function moveOut(items, id) {
  const at = indexOf(items, id);
  const end = endOfGroup(items, at);
  return [...items.slice(0, at), ...items.slice(at + 1, end), { ...items[at], inside: false }, ...items.slice(end)];
}

// What was inside a section whose heading is not wanted stands on its own, and never slips into the section above.
export const pickItems = (items, isWanted) =>
  items.reduce(({ picked, hasHeading }, item) => ({
    picked: isWanted(item) ? [...picked, item.inside && !hasHeading ? { ...item, inside: false } : item] : picked,
    hasHeading: item.inside ? hasHeading : isWanted(item),
  }), { picked: [], hasHeading: false }).picked;

export const takeOut = (items, id) => pickItems(items, (item) => item.id !== id);

// Puts an item back where it was in an earlier list: after the nearest item that stood before it there and is still in the list.
function putBack(items, item, earlier) {
  const at = indexOf(earlier, item.id);
  const section = item.inside && items.find(({ id }) => id === earlier[startOfGroup(earlier, at)].id);
  const near = section ? groupOf(items, section.id) : items;
  const previous = earlier.slice(0, at).findLast(({ id }) => indexOf(near, id) >= 0);
  const found = previous ? indexOf(items, previous.id) : -1;
  // One that stands on its own goes below the whole section that the other is in, and not into the middle of it.
  const next = found < 0 || section ? found + 1 : endOfGroup(items, startOfGroup(items, found));
  return [...items.slice(0, next), { ...item, inside: Boolean(section) }, ...items.slice(next)];
}

// Takes one change back, from the list before it and the list after it, and leaves whatever has happened to the other items since.
// "moved" names the items that were moved, because the ones they were moved past have not changed.
export function revert(items, { before, after, moved = [] }) {
  const isListed = (list, id) => indexOf(list, id) >= 0;
  const find = (list, id) => list.find((item) => item.id === id);
  const isTouched = ({ id }) => moved.includes(id) || !isSame(find(before, id), find(after, id));
  const isWanted = ({ id }) => isListed(items, id) || !isListed(after, id);
  return before
    .filter((item) => isTouched(item) && isWanted(item))
    .reduce((list, item) => putBack(list, item, before), pickItems(items, (item) => !isTouched(item)));
}
