import { refuse } from './replies.js';

const MAX_TRIES = 10;
const LONGEST_PAUSE_MS = 40;
// To be raised whenever a short form changes, so that the remembered ones are made anew.
const SUMMARY_SHAPE = 1;

const pause = () => new Promise((resolve) => { setTimeout(resolve, Math.random() * LONGEST_PAUSE_MS); });

export function createRecords(store) {
  const read = (key) => store.get(key, { type: 'json' });
  const write = (key, value) => store.setJSON(key, value);
  const create = async (key, value) => (await store.setJSON(key, value, { onlyIfNew: true })).modified;
  const remove = (key) => store.delete(key);

  // Two people can save at once, so a change is applied to the newest copy, and again if that copy has moved on.
  // Where nothing is stored yet the change starts from the given value, and without one there is nothing to change.
  const update = async (key, change, initial = null) => {
    for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
      const found = await store.getWithMetadata(key, { type: 'json' });
      const current = found ? found.data : initial;
      if (!current) return null;
      const next = await change(current);
      if (found && next === current) return next;
      // Without a tag the store would replace whatever is there.
      if (found && !found.etag) return refuse(503, 'busy');
      const { modified } = await store.setJSON(key, next, found ? { onlyIfMatch: found.etag } : { onlyIfNew: true });
      if (modified) return next;
      await pause();
    }
    return refuse(503, 'busy');
  };

  const keys = async (prefix) => (await store.list({ prefix })).blobs.map(({ key }) => key);

  const readMany = async (wanted) => (await Promise.all(wanted.map(read))).filter(Boolean);

  // Remembers a short form of every record and reads again only those whose tag has changed,
  // so opening the editor's page stays quick after years of newsletters.
  const summaries = async (prefix, summarize) => {
    const memoKey = `summaries/${SUMMARY_SHAPE}/${prefix.replace('/', '')}`;
    const [{ blobs }, memo] = await Promise.all([store.list({ prefix }), read(memoKey).then((found) => found || {})]);
    const entries = await Promise.all(
      blobs.map(async ({ key, etag }) => {
        if (memo[key]?.etag === etag) return [key, memo[key]];
        const record = await read(key);
        return [key, record && { etag, summary: summarize(record) }];
      })
    );
    const next = Object.fromEntries(entries.filter(([, entry]) => entry));
    if (entries.some(([key, entry]) => memo[key] !== entry) || Object.keys(memo).length !== entries.length) await write(memoKey, next);
    return Object.values(next).map(({ summary }) => summary);
  };

  const readFile = (key) => store.get(key, { type: 'arrayBuffer' });
  const writeFile = (key, bytes) => store.set(key, bytes);
  const createFile = (key, bytes) => store.set(key, bytes, { onlyIfNew: true });

  return { read, write, create, remove, update, keys, readMany, summaries, readFile, writeFile, createFile };
}
