import { parse } from './text.js';

const RUN = 4;
// Shorter texts can share a phrase or two by chance.
const LEAST_RUNS = 20;
const MOST = 0.8;
const FEW_RUNS = 5;
const SOME = 0.25;

const wordsOf = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

export const countWords = (text) => wordsOf(text).length;

// Every four words in a row. Two versions of a text share nearly all of them, and different texts share next to none.
const runsOf = (html) => {
  const words = wordsOf(parse(html.replace(/</g, ' <')).textContent);
  return words.slice(0, Math.max(words.length - RUN + 1, 0)).map((word, i) => words.slice(i, i + RUN).join(' '));
};

const without = (runs, others) => {
  const counts = others.reduce((found, run) => found.set(run, (found.get(run) || 0) + 1), new Map());
  return runs.filter((run) => {
    const count = counts.get(run) || 0;
    counts.set(run, count - 1);
    return count <= 0;
  });
};

// Whether one text is a version of the other. Very short ones have too little in them to tell, and count as such.
export function isSimilar(a, b) {
  const [shorter, longer] = [a, b].map(runsOf).sort((one, other) => one.length - other.length);
  return shorter.length < FEW_RUNS || shorter.length - without(shorter, longer).length > shorter.length * SOME;
}

// Whether the text around the words that were just put in is an earlier version of them.
export function isNewerVersion(added, all) {
  const newer = runsOf(added);
  const rest = without(runsOf(all), newer);
  const known = new Set(newer);
  return rest.length >= LEAST_RUNS && rest.filter((run) => known.has(run)).length > rest.length * MOST;
}
