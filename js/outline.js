// The newsletter is a flat list. An item marked "inside" belongs to the nearest item above it that is not.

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

// Items inside a section stay in the newsletter when only its heading is taken out.
export function takeOut(items, id) {
  const at = indexOf(items, id);
  const end = items[at].inside ? at : endOfGroup(items, at);
  return items.filter((item) => item.id !== id).map((item, i) => (i >= at && i < end - 1 ? { ...item, inside: false } : item));
}
