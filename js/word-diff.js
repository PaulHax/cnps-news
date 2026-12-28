const MAX_CELLS = 9_000_000;
// Two passages can have this many words in a row in common by chance.
const CHANCE_WORDS = 4;

const LINES = /[^\n]+/g;
const SENTENCES = /\S[^\n]*?[.!?](?=\s|$)/g;
const WORDS = /\s+|\S+/g;

const countShared = (a, b, step) => {
  let count = 0;
  while (count < Math.min(a.length, b.length) && a[step(a.length, count)] === b[step(b.length, count)]) count += 1;
  return count;
};

// Of all the ways to pair equal entries in the same order, finds the one with the most letters in them, which leaves the least to look at.
function pairMiddle(before, after) {
  if (before.length * after.length > MAX_CELLS) return [];
  const width = after.length + 1;
  const letters = new Uint32Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      letters[i * width + j] = before[i] === after[j]
        ? letters[(i + 1) * width + j + 1] + before[i].length
        : Math.max(letters[(i + 1) * width + j], letters[i * width + j + 1]);
    }
  }
  const pairs = [];
  let i = 0;
  let j = 0;
  while (i < before.length && j < after.length) {
    if (before[i] === after[j]) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (letters[(i + 1) * width + j] >= letters[i * width + j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

const pairUp = (before, after) => {
  const start = countShared(before, after, (_, i) => i);
  const end = countShared(before.slice(start), after.slice(start), (length, i) => length - 1 - i);
  const middle = pairMiddle(before.slice(start, before.length - end), after.slice(start, after.length - end));
  return [
    ...before.slice(0, start).map((_, i) => [i, i]),
    ...middle.map(([i, j]) => [start + i, start + j]),
    ...before.slice(before.length - end).map((_, i) => [before.length - end + i, after.length - end + i]),
  ];
};

const join = (turns) => ({
  isSame: turns.every(({ isSame }) => isSame),
  before: turns.map(({ before }) => before).join(''),
  after: turns.map(({ after }) => after).join(''),
});

const joinNeighbours = (turns) =>
  turns.filter(({ before, after }) => before || after).reduce((done, turn) => {
    if (done.at(-1)?.isSame === turn.isSame) done.push(join([done.pop(), turn]));
    else done.push(turn);
    return done;
  }, []);

const findAll = (text, pattern) => [...text.matchAll(pattern)].map(({ 0: words, index }) => ({ words, start: index, end: index + words.length }));

// What both texts have, and what one has instead of the other, in turns. The pattern finds the pieces that count as a whole.
const takeTurns = (before, after, pattern) => {
  const [old, next] = [before, after].map((text) => findAll(text, pattern));
  const shared = [
    [{ words: '', end: 0 }, { words: '', end: 0 }],
    ...pairUp(old.map(({ words }) => words), next.map(({ words }) => words)).map(([i, j]) => [old[i], next[j]]),
    [{ words: '', start: before.length }, { words: '', start: after.length }],
  ];
  return joinNeighbours(shared.slice(1).flatMap(([a, b], i) => [
    { isSame: false, before: before.slice(shared[i][0].end, a.start), after: after.slice(shared[i][1].end, b.start) },
    { isSame: true, before: a.words, after: b.words },
  ]));
};

const lengthOf = ({ before, after }) => Math.max(before.trim().length, after.trim().length);

const isReplaced = ({ before, after }) => Boolean(before.trim() && after.trim());

const hasSentence = (text) => /\p{Lu}[^.!?]*[.!?](?:\s|$)/u.test(text);

const isByChance = (same, ...changes) =>
  same.before.split(/\s+/).filter(Boolean).length <= CHANCE_WORDS && !hasSentence(same.before) && !same.before.includes('\n')
  && changes.some(isReplaced) && changes.every((change) => lengthOf(same) <= lengthOf(change));

// A few words of a line that happen to be in both would tear a passage that was written anew to pieces, so it counts as one change.
const joinChanges = (turns) =>
  turns.reduce((done, turn) => {
    let next = turn;
    while (!next.isSame && done.length > 1 && isByChance(done.at(-1), done.at(-2), next)) {
      const same = done.pop();
      next = join([done.pop(), same, next]);
    }
    done.push(next);
    return done;
  }, []);

const toParts = ({ isSame, before, after }) =>
  (isSame ? [{ type: 'same', text: before }] : [{ type: 'removed', text: before }, { type: 'added', text: after }]).filter(({ text }) => text);

const lookCloser = (turns, pattern) =>
  joinNeighbours(turns.flatMap((turn) => (turn.isSame ? [turn] : takeTurns(turn.before, turn.after, pattern))));

// A line that both texts have is never part of a change. What lies between those lines is compared sentence by sentence, and then word by word.
export const compareWords = (before, after) =>
  joinNeighbours(takeTurns(before, after, LINES).flatMap((turn) =>
    (turn.isSame ? [turn] : joinChanges(lookCloser(lookCloser([turn], SENTENCES), WORDS))))).flatMap(toParts);
