const MAX_CELLS = 9_000_000;

const splitWords = (text) => text.match(/\s+|[^\s]+/g) || [];

const countShared = (a, b, step) => {
  let count = 0;
  while (count < Math.min(a.length, b.length) && a[step(a.length, count)] === b[step(b.length, count)]) count += 1;
  return count;
};

// Finds the most words that both texts have in the same order, which leaves the fewest changes to look at.
function compareMiddle(before, after) {
  if (before.length * after.length > MAX_CELLS) return [{ type: 'removed', words: before }, { type: 'added', words: after }];
  const width = after.length + 1;
  const lengths = new Uint32Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      lengths[i * width + j] = before[i] === after[j]
        ? lengths[(i + 1) * width + j + 1] + 1
        : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
    }
  }
  const parts = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      parts.push({ type: 'same', words: [before[i]] });
      i += 1;
      j += 1;
    } else if (j >= after.length || (i < before.length && lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])) {
      parts.push({ type: 'removed', words: [before[i]] });
      i += 1;
    } else {
      parts.push({ type: 'added', words: [after[j]] });
      j += 1;
    }
  }
  return parts;
}

const joinNeighbors = (parts) =>
  parts
    .filter(({ words }) => words.length)
    .reduce((joined, part) => {
      const last = joined.at(-1);
      return last?.type === part.type ? [...joined.slice(0, -1), { ...last, words: last.words.concat(part.words) }] : [...joined, part];
    }, [])
    .map(({ type, words }) => ({ type, text: words.join('') }));

export function compareWords(beforeText, afterText) {
  const before = splitWords(beforeText);
  const after = splitWords(afterText);
  const start = countShared(before, after, (_, i) => i);
  const end = countShared(before.slice(start), after.slice(start), (length, i) => length - 1 - i);
  return joinNeighbors([
    { type: 'same', words: before.slice(0, start) },
    ...compareMiddle(before.slice(start, before.length - end), after.slice(start, after.length - end)),
    { type: 'same', words: before.slice(before.length - end) },
  ]);
}
