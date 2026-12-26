import { fingerprint, fingerprintOf, hasField, isPhotoField, isPlace, isSame, readField, withFields } from '../shared/fields.js';
import { call, isWorthRetrying } from './api.js';
import { isJoined, joinWords } from './both-words.js';
import { createKeptWords, page } from './kept-words.js';

const PAUSE_MS = 1000;
// Each save uses a little of the monthly hosting allowance, so steady typing is saved in batches.
const LEAST_GAP_MS = 5000;
const RETRY_MS = 5000;
// What is refused for a reason that the page can settle by itself goes out again at once. Where that does not help, it has to wait,
// because going round in circles would soon use up the allowance.
const MOST_AT_ONCE = 3;
const BACKUP_MS = 500;
// Going back and forth between two windows does not ask the server every time.
const FOCUS_GAP_MS = 30_000;

const TROUBLE = ['failed', 'unsafe', 'refused'];

// Photos move along with the paragraphs around them, so where one stands is not worth a question.
const isAboutPlace = (name) => /^(place|size) /.test(name);

// This page numbers what it sends. What is sent again, because no answer came, keeps its number, and the server takes it in only once.
let lastCount = 0;

const unique = (values) => [...new Set(values)];

const mapFields = (names, toValue) => Object.fromEntries(names.map((name) => [name, toValue(name)]));

// Every request that changes an article answers with the article as it is afterwards. When it is only read, its newsletter comes along.
const createArticleStore = ({ name, path, view }) => {
  const change = async (method, id, rest, body) => view((await call(method, `${path(id)}${rest}`, body)).article);
  return {
    ...createKeptWords(name),
    view,
    change,
    create: async (id, changes) => view((await call('POST', '/api/articles', { id, ...changes })).article),
    async load(id) {
      const { article, newsletter } = await call('GET', `/api/articles/${id}`);
      return { ...view(article), newsletter };
    },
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
  ...createKeptWords('issue'),
  save: async (id, changes) => (await call('PATCH', `/api/issues/${id}`, changes)).issue,
};

// Saves shortly after typing stops, and keeps trying while the connection is down.
//
// "readFields" answers with a flat list of everything that can be changed on the page. "onRecord" brings news from the server:
// the record, and the names of the fields to be shown as they are in it. A record without a version is not on the server yet,
// and is not made there while "isEmpty" is true. "onRefreshed" gets what the server has whenever the page has looked for news.
export function createAutosave({
  record, store = articleStore, readFields, isEmpty = () => false, onState, onRecord, onRefused, onRefreshed = () => {},
}) {
  // The record as the server last sent it, and what the page showed for it, which can be tidier.
  let latest = record;
  let settled = readFields();
  // For each field, the fingerprints of the words this page has shown or sent. The server replaces no others.
  let known = mapFields(Object.keys(settled), (name) => [fingerprintOf(record, name)]);
  // The fields that were sent without an answer so far. What the server has for them is uncertain, so they count as changed
  // even when the page shows what it showed before.
  let unanswered = [];
  let attempt = { count: 0, fields: {} };
  let inherited = null;
  let keepsCopy = false;
  let state = '';
  let lastSave = 0;
  // What was sent last, and how many times it has followed itself at once.
  let lastSent = null;
  let countRepeated = 0;
  let lastLook = Date.now();
  let timer = 0;
  let backupTimer = 0;
  let running = null;
  // A decision between two versions while it is being carried out.
  let choice = null;
  let isAwaited = false;
  let isAbandoned = false;
  let isDiscarded = false;

  // While there is trouble the page tries again and again, and says so only once.
  const tell = (next) => {
    if (next === state || (next === 'saving' && TROUBLE.includes(state))) return;
    state = next;
    onState(next);
  };

  // A text goes along with the places of its photos, which are counted in it. Of a photo that is gone there is nothing left to save.
  const changes = () => {
    const fields = readFields();
    if (!latest.version) return isEmpty(fields) && !unanswered.length ? {} : fields;
    const isGone = (name) => isPhotoField(name) && !hasField(latest, name);
    const isChanged = (name) => unanswered.includes(name) || !isSame(fields[name], settled[name]);
    const hasNewText = isChanged('body');
    return Object.fromEntries(Object.entries(fields).filter(([name]) => !isGone(name) && (isChanged(name) || (hasNewText && isPlace(name)))));
  };

  const hasChanges = () => Object.keys(changes()).length > 0;

  const isKnown = (record, name) => Boolean(known[name]?.includes(fingerprintOf(record, name)));

  // From now on the page may replace what a record has in these fields.
  const learn = (record, names) => {
    known = { ...known, ...mapFields(names, (name) => unique([...(known[name] || []), fingerprintOf(record, name)])) };
  };

  // Which words the page has seen in these fields, and in the text where the places among them are counted.
  const knownIn = (names) =>
    mapFields(names.some(isPlace) ? unique([...names, 'body']) : names, (name) => known[name] || [fingerprintOf(latest, name)]);

  // Answers whether nothing would be lost if the page were closed now.
  const keepBackup = () => {
    clearTimeout(backupTimer);
    backupTimer = 0;
    const fields = isDiscarded ? {} : changes();
    const names = Object.keys(fields);
    if (!names.length) {
      store.dropOwn(latest.id);
      return true;
    }
    return store.keep(latest.id, {
      fields,
      known: knownIn(names),
      keepsCopy,
      count: attempt.count,
      sent: mapFields(Object.keys(attempt.fields), (name) => fingerprint(attempt.fields[name])),
      isNew: !latest.version,
    });
  };

  // Takes in the server's answer, except where the page has newer words than those it answers.
  // Where both sides have new words, the page's stay, and the next save tells the server that it has not seen the others.
  const settle = (answer, sent, wanted = []) => {
    const before = latest;
    const next = answer.version < before.version ? before : answer; // An answer can be overtaken by a later one.
    const now = readFields();
    const isSameText = isSame(withFields(before, now).body, next.body);
    const isThere = (name) => isSame(now[name], readField(next, name)) && (isSameText || !isPlace(name));
    const isChanged = (name) => unanswered.includes(name) || !isSame(now[name], settled[name]);
    const isTyped = (name) => !isThere(name) && (name in sent ? !isSame(now[name], sent[name]) : isChanged(name));
    const names = Object.keys(now);
    // Words that this page has neither shown nor sent are new, however often the server has answered with them already.
    const taken = names.filter((name) => wanted.includes(name) || (!isKnown(next, name) && !isTyped(name)));
    const clashing = names.filter((name) => !wanted.includes(name) && !isKnown(next, name) && isTyped(name));
    latest = next;
    unanswered = unanswered.filter((name) => !wanted.includes(name));
    onRecord(next, taken);
    const shown = readFields();
    settled = mapFields(Object.keys(shown), (name) => {
      const value = readField(next, name);
      // A photo that stands at another place here than on the server still has to be saved, whoever has changed the text around it.
      if (isPlace(name)) return value;
      if (taken.includes(name) || !(name in now)) return shown[name];
      if (name in sent) return sent[name];
      return clashing.includes(name) || isSame(value, readField(before, name)) ? settled[name] : value;
    });
    known = mapFields(Object.keys(shown), (name) => {
      const seen = clashing.includes(name) ? [] : [fingerprintOf(next, name)];
      return clashing.includes(name) || unanswered.includes(name) ? unique([...(known[name] || []), ...seen]) : seen;
    });
  };

  const saveOnce = async () => {
    const readWanted = () => (latest.version ? changes() : readFields());
    countRepeated = isSame(readWanted(), lastSent) ? countRepeated + 1 : 0;
    if (countRepeated >= MOST_AT_ONCE) await new Promise((resolve) => { setTimeout(resolve, RETRY_MS); });
    const fields = readWanted();
    lastSent = fields;
    const names = Object.keys(fields);
    // An answer can get lost although the words have arrived, so they count as known from now on.
    learn(withFields(latest, fields), names);
    unanswered = names;
    if (!isSame(fields, attempt.fields)) attempt = { count: (lastCount += 1), fields };
    keepBackup();
    const save = latest.version ? store.save : store.create;
    const answer = await save(latest.id, { fields, knows: knownIn(names), keepsCopy, page, count: attempt.count });
    unanswered = [];
    keepsCopy = false;
    // From now on the same words are a new wish, because they may replace others that have come in between.
    attempt = { ...attempt, fields: {} };
    settle(answer, fields);
  };

  // Where two pages had kept different words for the same field, the older ones become an earlier version.
  const finishInherited = async () => {
    if (!inherited) return;
    await Promise.all(inherited.lost.map(({ fields }) => store.keepCopy?.(latest.id, fields)));
    store.drop(inherited.entries);
    inherited = null;
  };

  const plan = () => {
    clearTimeout(timer);
    timer = setTimeout(start, Math.max(PAUSE_MS, lastSave + LEAST_GAP_MS - Date.now()));
  };

  const run = async (isWanted) => {
    const isNeeded = () => hasChanges() || (isWanted && !latest.version);
    do {
      if (isNeeded()) {
        tell('saving');
        lastSave = Date.now();
        await saveOnce();
      }
      await finishInherited();
      // Whoever goes on typing meanwhile is saved again at the next pause, unless something waits for all of it.
      // Whatever is left when this page has been abandoned is for whoever comes next.
      if ((!isAwaited || isAbandoned) && hasChanges()) return plan();
    } while (isNeeded());
    store.dropOwn(latest.id);
    return tell(latest.version ? 'saved' : 'empty');
  };

  // What is on the page becomes an earlier version before something else takes its place, with all that is typed until then.
  const keepAsCopy = async () => {
    const fields = readFields();
    await store.keepCopy?.(latest.id, fields);
    if (!isSame(fields, readFields())) await keepAsCopy();
  };

  // Whoever chooses a text also chooses where the photos are in it.
  const withPlaces = (names) => (names.includes('body') ? unique([...names, ...Object.keys(readFields()).filter(isPlace)]) : names);

  // Settles by itself whatever nobody has to decide about, and answers with the fields that are left.
  const settleClash = (theirs, names) => {
    const joined = names.filter(isJoined);
    const left = names.filter((name) => !isJoined(name) && !isAboutPlace(name));
    if (joined.length) {
      const now = readFields();
      learn(theirs, joined);
      onRecord({ ...latest, ...mapFields(joined, (name) => joinWords(name, now[name], readField(theirs, name))) }, joined);
    }
    if (!left.length) {
      // Nothing of what was sent has been taken, and the answer says what is there instead.
      unanswered = [];
      settle(theirs, {});
      learn(theirs, names);
    }
    return left;
  };

  const fail = (error) => {
    const { reason, data } = error;
    const isKept = keepBackup();
    // What was on its way when a decision was made knows nothing of it.
    if (isAbandoned || choice) return false;
    if (isWorthRetrying(error)) {
      tell(isKept ? 'failed' : 'unsafe');
      lastSent = null;
      timer = setTimeout(start, RETRY_MS);
      return false;
    }
    const isClash = reason === 'changed-elsewhere' && data.article;
    const left = isClash ? settleClash(store.view(data.article), data.fields) : data.fields;
    if (isClash && !left.length) return save();
    tell('refused');
    onRefused({ reason, data: { ...data, fields: left } });
    return false;
  };

  // Everything else that is to be saved waits until a decision has been carried out.
  const carryOut = (action) => {
    clearTimeout(timer);
    choice ||= Promise.resolve(running).then(action).finally(() => {
      choice = null;
      if (hasChanges()) plan();
    });
    return choice.then(save);
  };

  function start(isWanted = false) {
    clearTimeout(timer);
    if (isAbandoned) return Promise.resolve(false);
    if (choice) return choice.then(() => start(isWanted), () => false);
    lastSave = Date.now();
    running ||= run(isWanted).then(() => null, (error) => error).then((error) => {
      running = null;
      isAwaited = false;
      return error ? fail(error) : true;
    });
    return running;
  }

  // Answers once everything on the page is saved, or with false when that did not work.
  async function save() {
    isAwaited = true;
    return (await start()) && (!hasChanges() || save());
  }

  // Called at every key that is pressed, so it leaves the work for later.
  const touch = () => {
    tell('saving');
    backupTimer ||= setTimeout(keepBackup, BACKUP_MS);
    plan();
  };

  const refresh = async () => {
    const isIdle = () => latest.version && !running && !choice && !hasChanges();
    if (!isIdle()) return;
    lastLook = Date.now();
    const next = await store.load(latest.id).catch(() => null);
    if (!next) return;
    if (isIdle() && next.version > latest.version) settle(next, {});
    onRefreshed(next);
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
  store.dropArrived(record);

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
      while (!latest.version) if (!(await start(true))) return null;
      return latest;
    },
    accept: (next) => settle(next, {}),
    // For something else about the article that the server refuses, such as another photo, for a reason that concerns the words as well.
    refuse: ({ reason, data }) => onRefused({ reason, data }),
    // For an earlier version that was chosen here, and replaces everything on the page.
    replace: (next) => carryOut(async () => {
      if (hasChanges()) await keepAsCopy();
      settle(next, {}, Object.keys(readFields()));
    }),
    // Goes on with words that were kept here, which the page shows again by now. Whether the server ever got them is uncertain.
    resume(kept) {
      const names = Object.keys(kept.fields);
      settled = { ...settled, ...mapFields(names, (name) => readField(latest, name)) };
      known = { ...known, ...mapFields(names, (name) => kept.known[name] || []) };
      learn(withFields(latest, kept.fields), names);
      unanswered = names;
      ({ keepsCopy } = kept);
      inherited = kept;
      if (keepBackup()) store.dropTakenOver(kept);
      return save();
    },
    // After a clash the page's words can replace the others, or the other way around. Whichever is not chosen is kept as an earlier version.
    keepMine: (theirs, names) => carryOut(() => {
      learn(theirs, withPlaces(names));
      keepsCopy = true;
    }),
    takeTheirs: (theirs, names) => carryOut(async () => {
      await keepAsCopy();
      settle(theirs, {}, withPlaces(names));
    }),
    // Saves what is left, and goes on trying until that has worked.
    stop() {
      if (isAbandoned) return Promise.resolve(false);
      keepBackup();
      stop();
      return save();
    },
    // Leaves what is not saved to whoever opens the same record next, once the answer to the last attempt is there.
    async abandon() {
      if (!isAbandoned) {
        isAbandoned = true;
        stop();
        keepBackup();
      }
      await running;
    },
    // For words that have gone somewhere else.
    discard() {
      isAbandoned = true;
      isDiscarded = true;
      stop();
      store.dropOwn(latest.id);
    },
  };
}
