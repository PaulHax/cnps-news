import { idOf } from './ids.js';
import { refuse } from './replies.js';

const MAX_GUESSES = 10;
const GUESS_PAUSE_MS = 15 * 60 * 1000;
// Far more than a newsletter needs. The first number is for one internet connection, the second for everyone together.
const PER_DAY = { articles: [40, 200], photos: [150, 600] };

// One household can use a great many addresses of the newer kind, which all begin alike. "::" stands for the zeros left out.
const household = (address) => {
  const [older] = address.match(/(?:\d+\.){3}\d+$/) || [];
  if (older || !address.includes(':')) return older || address;
  const [start, end = []] = address.split('::').map((part) => part.split(':').filter(Boolean));
  const zeros = Array(Math.max(0, 8 - start.length - end.length)).fill('0');
  return [...start, ...zeros, ...end].slice(0, 4).join(':');
};

export function createLimits({ records, address, now }) {
  const visitor = idOf('visitor', household(address));
  const guessKey = `guesses/${visitor}`;

  return {
    // Writing needs no password, so this keeps a stranger from filling the store.
    // Only what is allowed counts. Otherwise one visitor's many attempts would use up the day for everyone.
    async countForToday(kind) {
      const day = new Date(now()).toISOString().slice(0, 10);
      const names = [`${kind} ${visitor}`, kind];
      await records.update('today', (found) => {
        const counts = found.day === day ? found.counts : {};
        if (names.some((name, i) => (counts[name] || 0) >= PER_DAY[kind][i])) refuse(429, 'too-many-today');
        return { day, counts: { ...counts, ...Object.fromEntries(names.map((name) => [name, (counts[name] || 0) + 1])) } };
      }, { day, counts: {} });
    },

    // A guess counts before it is answered, so sending many at once does not get around the limit.
    async countGuess() {
      const { count } = await records.update(guessKey, (found) =>
        (now() - found.since < GUESS_PAUSE_MS ? { ...found, count: found.count + 1 } : { count: 1, since: now() }), { count: 0, since: now() });
      if (count > MAX_GUESSES) refuse(429, 'too-many-guesses');
    },

    forgetGuesses: () => records.remove(guessKey),
  };
}
