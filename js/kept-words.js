import { fingerprint, hasArrived } from '../shared/fields.js';
import { createId } from './api.js';

// Words the server may not have yet are kept on this device, so that closing the page loses nothing.
// Every open page keeps its own, because two windows can hold different words for the same article.
export const page = createId();

// Some browsers allow no such copy. The page then still remembers the words itself, for as long as it is open.
const remembered = new Map();

const tryStorage = (action, otherwise) => {
  try {
    return action(localStorage);
  } catch {
    return otherwise;
  }
};

const write = (key, text) => {
  remembered.set(key, text);
  return tryStorage((storage) => {
    storage.setItem(key, text);
    return true;
  }, false);
};

const remove = (key) => {
  remembered.delete(key);
  tryStorage((storage) => storage.removeItem(key));
};

const readAll = (prefix) => {
  const isWanted = ([key]) => key.startsWith(prefix);
  const stored = tryStorage((storage) => Object.keys(storage).map((key) => [key, storage.getItem(key)]).filter(isWanted), []);
  return [...new Map([...stored, ...[...remembered].filter(isWanted)])];
};

const hasFields = ({ fields }) => Object.keys(fields).length > 0;

// A page can be closed before it is told that its last words have arrived. The record then says so.
const withoutArrived = (record) => (entry) => {
  const isLeft = ([name]) => !(hasArrived(record, entry) && entry.sent[name] === fingerprint(entry.fields[name]));
  const pickLeft = (values) => Object.fromEntries(Object.entries(values).filter(isLeft));
  return { ...entry, fields: pickLeft(entry.fields), known: pickLeft(entry.known) };
};

// Finds the entries with words that a later one replaces without having seen them.
const findLost = (entries, fields) =>
  entries.filter((entry, i) => Object.entries(entry.fields).some(([name, value]) => {
    const isSeenLater = entries.slice(i + 1).some(({ known }) => known[name]?.includes(fingerprint(value)));
    return fingerprint(value) !== fingerprint(fields[name]) && !isSeenLater;
  }));

export function createKeptWords(storeName) {
  const prefix = `unsaved-${storeName}-`;
  const prefixOf = (id) => `${prefix}${id} `;
  const ownKey = (id) => `${prefixOf(id)}${page}`;

  const readEntries = (record) =>
    readAll(prefixOf(record.id))
      .map(([key, text]) => ({ key, text, page: key.slice(prefixOf(record.id).length), ...JSON.parse(text) }))
      .map(withoutArrived(record))
      .sort((a, b) => a.at - b.at);

  const drop = (entries) => {
    const texts = new Map(readAll(prefix));
    // An open page may have kept more since its entry was read.
    entries.filter(({ key, text }) => texts.get(key) === text).forEach(({ key }) => remove(key));
  };

  return {
    // Answers whether the words are safe if the page is closed now.
    keep: (id, words) => write(ownKey(id), JSON.stringify({ at: Date.now(), ...words })),
    dropOwn: (id) => remove(ownKey(id)),
    drop,
    // For a page that keeps the same words itself by now. If they stayed, they would come back as soon as its newer ones have arrived.
    dropTakenOver: ({ entries, lost }) => drop(entries.filter((entry) => entry.page !== page && !lost.includes(entry))),
    dropArrived: (record) => drop(readEntries(record).filter((entry) => !hasFields(entry))),
    keptIds: () => [...new Set(readAll(prefix).map(([key]) => key.slice(prefix.length).split(' ')[0]))],
    // What all pages have kept for this record and the server does not have. Where two have kept the same field, the last one counts.
    readKept(record) {
      const entries = readEntries(record).filter(hasFields);
      if (!entries.length) return null;
      const fields = Object.assign({}, ...entries.map((entry) => entry.fields));
      const known = Object.assign({}, ...entries.map((entry) => entry.known));
      return { fields, known, entries, lost: findLost(entries, fields), isNew: entries.every((entry) => entry.isNew) };
    },
  };
}
