import { fingerprint, readField } from '../shared/fields.js';
import { call, createId, isWorthRetrying } from './api.js';

const PAUSE_MS = 1000;
// Each save uses a little of the monthly hosting allowance, so steady typing is saved in batches.
const LEAST_GAP_MS = 5000;
const RETRY_MS = 5000;
const BACKUP_MS = 500;
// Going back and forth between two windows does not ask the server every time.
const FOCUS_GAP_MS = 30_000;

const isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const mapFields = (names, toValue) => Object.fromEntries(names.map((name) => [name, toValue(name)]));

// Words the server does not have yet are kept on this device. Some browsers allow no such copy, and the page has to work there as well.
const tryStorage = (action, otherwise = null) => {
  try {
    return action(localStorage);
  } catch {
    return otherwise;
  }
};

const createBackups = (name) => {
  const prefix = `unsaved-${name}-`;
  const keyOf = (id) => `${prefix}${id || 'new'}`;
  return {
    readBackup: (id) => tryStorage((storage) => JSON.parse(storage.getItem(keyOf(id)) || 'null')),
    keepBackup: (id, backup) => tryStorage((storage) => storage.setItem(keyOf(id), JSON.stringify(backup))),
    dropBackup: (id) => tryStorage((storage) => storage.removeItem(keyOf(id))),
    dropAllBackups: () =>
      tryStorage((storage) => Object.keys(storage).filter((key) => key.startsWith(prefix)).forEach((key) => storage.removeItem(key))),
  };
};

// Every request that changes an article answers with the article as it is afterwards.
const createArticleStore = ({ name, path, view }) => {
  const change = async (method, id, rest, body) => view((await call(method, `${path(id)}${rest}`, body)).article);
  return {
    ...createBackups(name),
    view,
    change,
    create: async (id, fields) => view((await call('POST', '/api/articles', { id, fields })).article),
    load: async (id) => view((await call('GET', `/api/articles/${id}`)).article),
    save: (id, changes) => change('PATCH', id, '', changes),
    keepCopy: (id, fields) => call('POST', `${path(id)}/copies`, { fields }),
  };
};

// The writers' page shows and changes what the writer has written.
export const articleStore = createArticleStore({
  name: 'article',
  path: (id) => `/api/articles/${id}`,
  view: (article) => article,
});

// The editor's page shows and changes the approved version of an article, with the rest of the article around it.
export const approvedStore = createArticleStore({
  name: 'approved',
  path: (id) => `/api/articles/${id}/approved`,
  view: (article) => ({ ...article, ...article.approved, approved: article.approved, savedAt: article.approved?.approvedAt || article.savedAt }),
});

export const issueStore = {
  ...createBackups('issue'),
  save: async (id, changes) => (await call('PATCH', `/api/issues/${id}`, changes)).issue,
};

// Saves shortly after typing stops, and keeps trying while the connection is down.
// Until the server has the words, a copy stays on this device, so closing the page loses nothing.
//
// "readFields" answers with a flat list of everything that can be changed on the page. "onRecord" brings news from the server:
// the record, and the names of the fields to be shown as they are in it. Nothing is made on the server while "isEmpty" is true.
export function createAutosave({
  record, store = articleStore, readFields, isEmpty = () => false, onState, onRecord, onRefused, onRefreshed = () => {},
}) {
  // The record as the server last sent it, and what the page showed for it, which can be tidier.
  let latest = record;
  let settled = readFields();
  // For each field, the fingerprints of the words this page has shown or sent. The server replaces no others.
  let known = mapFields(Object.keys(settled), (name) => [fingerprint(readField(record, name))]);
  // The fields that were sent without an answer so far. What the server has for them is uncertain, so they count as changed
  // even when the page shows what it showed before.
  let unanswered = [];
  let newId = createId();
  let keepsCopy = false;
  let lastSave = 0;
  let lastLook = Date.now();
  let timer = 0;
  let backupTimer = 0;
  let running = null;
  let isAbandoned = false;

  const isChanged = ([name, value]) => unanswered.includes(name) || !isSame(value, settled[name]);

  const changedFields = (fields) => (!latest.id && isEmpty(fields) ? {} : Object.fromEntries(Object.entries(fields).filter(isChanged)));

  const changes = () => changedFields(readFields());

  const hasChanges = () => Object.keys(changes()).length > 0;

  const keepBackup = () => {
    backupTimer = 0;
    const fields = changes();
    if (Object.keys(fields).length) store.keepBackup(latest.id, { fields, known, newId });
  };

  // Takes in the server's answer, except where the page has newer words than those it answers.
  // Where both sides have new words, the page's stay, and the next save tells the server that it has not seen the others.
  const settle = (next, sent, wanted = []) => {
    if (next.version < latest.version) return; // An answer that was overtaken by a later one.
    const now = readFields();
    const isNew = (name) => !isSame(readField(next, name), name in sent ? sent[name] : readField(latest, name));
    const isTyped = (name) => !isSame(now[name], readField(next, name)) && (name in sent ? !isSame(now[name], sent[name]) : isChanged([name, now[name]]));
    const names = Object.keys(now);
    const taken = names.filter((name) => wanted.includes(name) || (isNew(name) && !isTyped(name)));
    const clashing = names.filter((name) => !wanted.includes(name) && isNew(name) && isTyped(name));
    latest = next;
    onRecord(next, taken);
    const shown = readFields();
    settled = mapFields(Object.keys(shown), (name) => {
      if (taken.includes(name) || !(name in now)) return shown[name];
      return name in sent ? sent[name] : settled[name];
    });
    known = mapFields(Object.keys(shown), (name) => (clashing.includes(name) ? known[name] : [fingerprint(readField(next, name))]));
    unanswered = unanswered.filter((name) => !wanted.includes(name));
  };

  const create = async () => {
    const fields = readFields();
    keepBackup();
    const next = await store.create(newId, fields);
    unanswered = [];
    store.dropBackup();
    settle(next, fields);
  };

  const saveOnce = async () => {
    const fields = changes();
    // An answer can get lost although the words have arrived, so they count as known from now on.
    known = { ...known, ...mapFields(Object.keys(fields), (name) => [...(known[name] || []), fingerprint(fields[name])]) };
    unanswered = Object.keys(fields);
    keepBackup();
    const next = await store.save(latest.id, { fields, knows: mapFields(Object.keys(fields), (name) => known[name]), keepsCopy });
    unanswered = [];
    keepsCopy = false;
    settle(next, fields);
  };

  const run = async (isWanted) => {
    if (isWanted && !latest.id) await create();
    while (hasChanges()) {
      onState('saving');
      lastSave = Date.now();
      await (latest.id ? saveOnce() : create());
    }
    store.dropBackup(latest.id);
    onState(latest.id ? 'saved' : 'empty');
  };

  const fail = (error) => {
    keepBackup();
    if (isAbandoned) return false;
    if (isWorthRetrying(error)) {
      onState('failed');
      timer = setTimeout(save, RETRY_MS);
    } else {
      onState('refused');
      onRefused(error);
    }
    return false;
  };

  const start = (isWanted = false) => {
    clearTimeout(timer);
    lastSave = Date.now();
    running ||= run(isWanted).then(() => null, (error) => error).then((error) => {
      running = null;
      return error ? fail(error) : true;
    });
    return running;
  };

  function save() {
    return start();
  }

  // Called at every key that is pressed, so it leaves the work for later.
  const touch = () => {
    onState('saving');
    backupTimer ||= setTimeout(keepBackup, BACKUP_MS);
    clearTimeout(timer);
    timer = setTimeout(save, Math.max(PAUSE_MS, lastSave + LEAST_GAP_MS - Date.now()));
  };

  const refresh = async () => {
    const isIdle = () => latest.id && !running && !hasChanges();
    if (!isIdle()) return;
    lastLook = Date.now();
    const next = await store.load(latest.id).catch(() => latest);
    if (isIdle() && next.version > latest.version) settle(next, {});
    onRefreshed();
  };

  const saveBeforeLeaving = () => {
    if (document.visibilityState !== 'hidden') return;
    keepBackup();
    if (hasChanges()) save();
  };
  const refreshOnReturn = () => {
    if (document.visibilityState === 'visible') refresh();
  };
  const refreshOnFocus = () => {
    if (Date.now() - lastLook > FOCUS_GAP_MS) refresh();
  };

  const listeners = [
    [window, 'online', save], [window, 'focus', refreshOnFocus],
    [document, 'visibilitychange', saveBeforeLeaving], [document, 'visibilitychange', refreshOnReturn],
  ];
  listeners.forEach(([target, type, listener]) => target.addEventListener(type, listener));

  const stop = () => {
    clearTimeout(timer);
    clearTimeout(backupTimer);
    listeners.forEach(([target, type, listener]) => target.removeEventListener(type, listener));
  };

  return {
    touch,
    save,
    refresh,
    changes,
    hasChanges,
    getRecord: () => latest,
    // Photos belong to an article, so one has to exist before the first photo is added.
    async ensureCreated() {
      while (!latest.id) if (!(await start(true))) return null;
      return latest;
    },
    accept: (next) => settle(next, {}),
    // For an earlier version that was chosen here, and replaces everything on the page.
    replace: (next) => settle(next, {}, Object.keys(readFields())),
    // Goes on with words from an earlier visit, which the page shows again by now. Whether the server ever got them is uncertain.
    resume(backup) {
      known = { ...known, ...backup.known };
      newId = backup.newId || newId;
      unanswered = Object.keys(backup.fields);
      return save();
    },
    // After a clash the page's words can replace the others, or the other way around. Whichever is not chosen is kept as an earlier version.
    keepMine(theirs, names) {
      known = { ...known, ...mapFields(names, (name) => [...known[name], fingerprint(readField(theirs, name))]) };
      keepsCopy = true;
      return save();
    },
    async takeTheirs(theirs, names) {
      await store.keepCopy?.(latest.id, readFields());
      settle(theirs, {}, names);
      return save();
    },
    // Saves what is left, and goes on trying until that has worked.
    stop() {
      keepBackup();
      stop();
      return hasChanges() || running ? save() : Promise.resolve(true);
    },
    // Leaves the saving to whoever opens the same record next, once the answer to the last attempt is there.
    async abandon() {
      isAbandoned = true;
      stop();
      await running;
      return known;
    },
  };
}
