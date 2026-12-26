import { fingerprint, hasArrived, isPlace } from '../shared/fields.js';
import { createId } from './api.js';
import { isJoined, joinWords } from './both-words.js';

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
// A place that was kept without its text means nothing once the record has another one. The short records in a list have none at all.
const pickLeft = (record) => (entry) => {
  const { fields, known, sent } = entry;
  const isArrived = (name) => hasArrived(record, entry) && sent[name] === fingerprint(fields[name]);
  const isMisplaced = (name) => isPlace(name) && 'body' in record && !('body' in fields) && !known.body?.includes(fingerprint(record.body));
  return { ...entry, fields: Object.fromEntries(Object.entries(fields).filter(([name]) => !isArrived(name) && !isMisplaced(name))) };
};

// Where two pages have kept the same field, the later one counts, unless both can stay.
const mergeFields = (entries) =>
  entries.reduce((all, { fields, known }) => {
    const isUnseen = (name) => name in all && !known[name]?.includes(fingerprint(all[name]));
    const merge = ([name, value]) => [name, isJoined(name) && isUnseen(name) ? joinWords(name, value, all[name]) : value];
    return { ...all, ...Object.fromEntries(Object.entries(fields).map(merge)) };
  }, {});

// Finds the entries with words that a later one replaces without having seen them. Nobody misses the place where a photo stood.
const findLost = (entries, fields) =>
  entries.filter((entry, i) => Object.entries(entry.fields).some(([name, value]) => {
    const isSeenLater = entries.slice(i + 1).some(({ known }) => known[name]?.includes(fingerprint(value)));
    return !isJoined(name) && !isPlace(name) && fingerprint(value) !== fingerprint(fields[name]) && !isSeenLater;
  }));

export function createKeptWords(storeName) {
  const prefix = `unsaved-${storeName}-`;
  const prefixOf = (id) => `${prefix}${id} `;
  const ownKey = (id) => `${prefixOf(id)}${page}`;

  const readEntries = (record) =>
    readAll(prefixOf(record.id))
      .map(([key, text]) => ({ key, text, page: key.slice(prefixOf(record.id).length), ...JSON.parse(text) }))
      .map(pickLeft(record))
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
    // What all pages have kept for this record and the server does not have.
    readKept(record) {
      const entries = readEntries(record).filter(hasFields);
      if (!entries.length) return null;
      const fields = mergeFields(entries);
      return {
        fields,
        known: Object.assign({}, ...entries.map((entry) => entry.known)),
        keepsCopy: entries.some((entry) => entry.keepsCopy),
        entries,
        lost: findLost(entries, fields),
        isNew: entries.every((entry) => entry.isNew),
      };
    },
  };
}
