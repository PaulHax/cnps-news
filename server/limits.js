import { idOf } from './ids.js';
import { refuse } from './replies.js';

const MAX_GUESSES = 10;
const GUESS_PAUSE_MS = 15 * 60 * 1000;
// Far more than a newsletter needs. The first number is for one internet connection, the second for everyone together.
const PER_DAY = { articles: [40, 200], photos: [150, 600] };

// One household can use a great many addresses of the newer kind, which all begin alike.
const household = (address) => (address.includes(':') ? address.split(':').slice(0, 4).join(':') : address);

export function createLimits({ records, address, now }) {
  const visitor = idOf('visitor', household(address));
  const guessKey = `guesses/${visitor}`;

  return {
    // Writing needs no password, so this keeps a stranger from filling the store.
    async countForToday(kind) {
      const day = new Date(now()).toISOString().slice(0, 10);
      const names = [`${kind} ${visitor}`, kind];
      const { counts } = await records.update('today', (found) => {
        const before = found.day === day ? found.counts : {};
        return { day, counts: { ...before, ...Object.fromEntries(names.map((name) => [name, (before[name] || 0) + 1])) } };
      }, { day, counts: {} });
      if (names.some((name, i) => counts[name] > PER_DAY[kind][i])) refuse(429, 'too-many-today');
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
