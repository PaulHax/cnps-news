import { photoFields, withFields } from '../shared/fields.js';
import { call } from './api.js';
import { approvedStore, createAutosave, issueStore } from './autosave.js';
import { findProblems, nameOf } from './checks.js';
import { showHeading, showOthers, showPasting, showPlaces } from './desk-add.js';
import { showArticle, showAsking, showEditing } from './desk-article.js';
import { showChanges } from './desk-changes.js';
import { showMain } from './desk-main.js';
import { make, setText, show } from './dom.js';
import { describeSaving, isSmallScreen, link, paragraph, watchBar } from './parts.js';
import { arrange, articleHTML, dayOf, eventsOf, newsletterHTML } from './pieces.js';
import { createPreview } from './preview-frame.js';
import { setPaper } from './print.js';
import { describeLoaded, isUnused } from './shelf.js';
import { quote } from './text.js';

const SAVED_FIELDS = ['title', 'items', 'accepted'];
const TEXTS = ['title', 'subtitle', 'when', 'where', 'leader', 'signUp', 'readMore', 'body'];
const WORST_FIRST = ['refused', 'failed', 'saving', 'saved'];
const SLOW_MS = 300;
const VIEWS = {
  read: showArticle, ask: showAsking, changes: showChanges, edit: showEditing,
  place: showPlaces, heading: showHeading, paste: showPasting, others: showOthers,
};

// Everything about an article that can be changed here, in the form in which it is saved.
const flatten = (article) => ({ ...Object.fromEntries(['kind', 'author', ...TEXTS].map((name) => [name, article[name]])), ...photoFields(article.photos) });

const newestOf = (known, article) => (known && known.version > article.version ? known : article);

// The place where one newsletter is put together. The left side changes, and the newsletter stays in view beside it.
// Answers with nothing if something else has been opened by the time it is loaded.
export async function openDesk(issueId, { present, goTo, onSignedOut }) {
  let draft;
  let waiting;
  let articles = new Map();
  let main = null;
  let lastChange = null;
  let lastUsed = '';
  let visits = 0;
  let leave = () => {};
  // Words typed here that the server does not have yet, and whatever is still saving them.
  const unsaved = new Map();
  const savers = new Map();

  const setArticle = (article) => articles.set(article.id, approvedStore.view(article));

  const load = async () => {
    const [overview, contents] = await Promise.all([call('GET', '/api/editor'), call('GET', `/api/issues/${issueId}`)]);
    waiting = overview.waiting;
    articles = new Map(contents.articles.map(approvedStore.view).map((article) => [article.id, newestOf(articles.get(article.id), article)]));
    return contents.issue;
  };
  draft = await load();
  const states = new Map([['newsletter', { state: 'saved', savedAt: draft.savedAt }]]);

  const bar = make('div', { className: 'bar' });
  const status = make('p', { className: 'save-state', role: 'status' });
  const side = make('div', { className: 'form' });
  const trouble = make('div', { className: 'panel is-important', role: 'alert', hidden: true });
  const previewHeading = make('h2', { id: 'preview-heading' });
  const frame = make('iframe', { title: 'The newsletter' });

  const isListed = (id) => draft.items.some((item) => item.id === id);
  const articleOf = (id) => {
    const article = articles.get(id);
    return article && unsaved.has(id) ? approvedStore.view({ ...article, approved: withFields(article.approved, unsaved.get(id)) }) : article;
  };
  const allArticles = () => [...articles.keys()].map(articleOf);
  const withEdited = (edited) => (edited ? [...allArticles().filter(({ id }) => id !== edited.id), edited] : allArticles());

  // One line speaks for both the newsletter and its articles, so it reports whichever is worst, or else the latest.
  const showStates = () => {
    const [first] = [...states.values()].sort((a, b) =>
      WORST_FIRST.indexOf(a.state) - WORST_FIRST.indexOf(b.state) || b.savedAt - a.savedAt);
    setText(status, describeSaving(first.state, first));
    status.dataset.state = first.state;
  };

  const noteState = (name, state, { savedAt }) => {
    states.set(name, { state, savedAt });
    showStates();
  };

  const showTrouble = (...content) => {
    trouble.replaceChildren(...content);
    show(trouble, content.length > 0);
  };

  const path = (view, id) => `#${[issueId, view, id].filter(Boolean).join('/')}`;

  const go = (view, id, options) => goTo(path(view, id), options);

  const autosave = createAutosave({
    record: draft,
    store: { ...issueStore, load },
    readFields: () => Object.fromEntries(SAVED_FIELDS.map((name) => [name, draft[name]])),
    onState: (state) => noteState('newsletter', state, autosave.getRecord()),
    onRecord: (next, changedElsewhere) => {
      const mine = SAVED_FIELDS.filter((name) => !changedElsewhere.includes(name)).map((name) => [name, draft[name]]);
      draft = { ...next, ...Object.fromEntries(mine) };
      // Undo would put back a list from before the other change.
      if (changedElsewhere.includes('items')) lastChange = null;
    },
    onRefreshed: () => main?.refresh(),
    onRefused: async (error) => {
      if (error.reason === 'sign-in') return onSignedOut();
      if (error.reason !== 'changed-elsewhere') return showTrouble(paragraph('Your last change could not be saved. Open this page again to see what is there.'));
      await autosave.takeTheirs(error.data.issue, error.data.fields);
      await autosave.refresh();
      showTrouble(paragraph('This newsletter was changed in another place at the same time, such as another computer. This is the latest version, and your last change is not in it.'));
    },
  });

  const pieces = () => arrange(draft, allArticles()).flat();

  // The change can be named, with the article it was about, so that it is shown in the list and can be undone there.
  const changeItems = (items, change = null) => {
    lastChange = change && { ...change, at: pieces().findIndex(({ id }) => id === change.id), before: draft.items };
    lastUsed = change?.id || lastUsed;
    draft = { ...draft, items };
    return autosave.save();
  };

  // Saves an approved article. This goes on after its screen has been left, so that nobody has to wait for it.
  const createSaver = (id, readFields, { onState = () => {}, onRecord = () => {}, onRefused = () => false } = {}) => {
    const saver = createAutosave({
      record: articles.get(id),
      store: approvedStore,
      readFields,
      onState(state) {
        if (state === 'saved') unsaved.delete(id);
        noteState(id, state, saver.getRecord());
        onState(state);
      },
      onRecord(next, changedElsewhere) {
        setArticle(next);
        onRecord(next, changedElsewhere);
        main?.refresh();
      },
      onRefused(error) {
        if (error.reason === 'sign-in') return onSignedOut();
        if (onRefused(error)) return;
        showTrouble(
          paragraph(`Your last words in ${quote(nameOf(articleOf(id)))} are not saved yet, because the same words were changed in another place as well.`),
          link('Open it to choose', path('edit', id), 'primary'));
      },
    });
    savers.set(id, saver);
    return saver;
  };

  // Words from an earlier visit, when the connection was lost before they could be saved.
  const saveKeptWords = ({ id }) => {
    const backup = approvedStore.readBackup(id);
    if (!backup || !articles.has(id)) return;
    let words = {};
    const readFields = () => ({ ...flatten(articles.get(id)), ...words });
    const saver = createSaver(id, readFields);
    words = backup.fields;
    unsaved.set(id, saver.changes());
    saver.resume(backup);
  };

  const showNewsletter = (edited) => {
    setText(previewHeading, 'The newsletter so far');
    preview.show(newsletterHTML(draft, withEdited(edited), { isMarked: true }));
  };

  const showOne = (article, text) => {
    setText(previewHeading, text);
    preview.show(articleHTML(article, desk.events(article)));
  };

  const setSide = (...content) => {
    side.replaceChildren(trouble, ...content.flat().filter(Boolean));
    window.scrollTo(0, 0);
    side.querySelector('h1').focus({ preventScroll: true });
  };

  const desk = {
    path,
    showTrouble,
    changeItems,
    createSaver,
    onSignedOut,
    // The versions that were read here, and what was typed or pasted here to be put into the newsletter.
    seen: new Map(),
    toPlace: new Map(),
    issue: () => draft,
    article: articleOf,
    isListed,
    pieces,
    toHTML: () => newsletterHTML(draft, allArticles()),
    // Articles that are in no newsletter, together with those just taken out of this one.
    others() {
      const loaded = [...articles.values()].map(describeLoaded);
      return [...waiting.filter(({ id }) => !articles.has(id)), ...loaded].filter((article) => !isListed(article.id) && !isUnused(article));
    },
    problems: (edited) => findProblems(draft, withEdited(edited)),
    isAccepted: ({ id, text }) => draft.accepted.includes(`${id} ${text}`),
    // Things to check that the editor has looked at and found to be fine.
    setAccepted({ id, text }, isAccepted) {
      const others = draft.accepted.filter((key) => key !== `${id} ${text}`);
      draft = { ...draft, accepted: isAccepted ? [...others, `${id} ${text}`] : others };
      return autosave.save();
    },
    events: (edited) => eventsOf(arrange(draft, withEdited(edited)).flat().map(({ article }) => article), dayOf(draft)),
    lastChange: () => lastChange,
    setArticle,
    setTitle(title) {
      draft = { ...draft, title };
      autosave.touch();
    },
    save: autosave.save,
    reload: load,
    // Takes in what the server has changed in the newsletter by itself.
    accept({ issue, articles: added = [] }, text = '') {
      const before = draft.items;
      added.forEach(setArticle);
      autosave.accept(issue);
      lastUsed = added[0]?.id || lastUsed;
      lastChange = text ? { id: added[0].id, text, before } : null;
    },
    // The words on a screen that is being left count at once, wherever this newsletter is shown.
    keep(id) {
      const saver = savers.get(id);
      if (saver.hasChanges()) unsaved.set(id, saver.changes());
      saver.stop();
    },
    // Hands the words that are not saved yet to a new screen, together with what is needed to go on saving them.
    async takeOver(id) {
      const known = await savers.get(id)?.abandon();
      const backup = approvedStore.readBackup(id);
      const fields = unsaved.get(id) || backup?.fields;
      return fields && { fields, known: { ...backup?.known, ...known } };
    },
  };

  // An answer can arrive after its screen has been left. It may then still save something, but not change what is shown.
  const createVisit = (visit) => {
    const whileOpen = (action) => (...values) => (visit === visits ? action(...values) : undefined);
    const drawing = {
      go,
      goTo,
      showNewsletter,
      showOne,
      setBar: (...content) => bar.replaceChildren(...content, status),
      setSide,
      scrollPreviewTo: (id) => preview.scrollTo(id),
    };
    return { ...desk, ...Object.fromEntries(Object.entries(drawing).map(([name, action]) => [name, whileOpen(action)])) };
  };

  const isShown = present(bar, make('div', { className: 'layout' },
    side,
    make('section', { className: 'preview', 'aria-labelledby': 'preview-heading' }, previewHeading, frame)));
  if (!isShown) {
    autosave.stop();
    return null;
  }
  watchBar(bar, status);
  setPaper(desk.toHTML);
  const preview = createPreview(frame, {
    grows: isSmallScreen,
    onPress: (el, id) => { if (main && id) go('edit', id); },
  });

  const backup = issueStore.readBackup(issueId);
  if (backup) {
    draft = { ...draft, ...backup.fields };
    autosave.resume(backup);
  }
  draft.items.forEach(saveKeptWords);

  return {
    issueId,
    async open(view, id, notice = []) {
      const visit = (visits += 1);
      const isOpen = () => visit === visits;
      const screen = createVisit(visit);
      main = null;
      showTrouble(...notice);
      leave();
      leave = () => {};
      if (!(view in VIEWS)) {
        main = showMain(screen, lastUsed);
        return;
      }
      if (isListed(id)) lastUsed = id;
      const timer = setTimeout(() => { if (isOpen()) setText(status, 'One moment…'); }, SLOW_MS);
      try {
        const next = (await VIEWS[view](screen, id)) || (() => {});
        if (isOpen()) leave = next;
        else next();
      } catch (error) {
        if (error.reason === 'sign-in') return onSignedOut();
        const text = error.status === 404
          ? 'That article could not be found.'
          : 'That could not be opened, because the internet connection has a problem. Try again in a minute.';
        screen.go('', '', { notice: [paragraph(text)], replaces: true });
      } finally {
        clearTimeout(timer);
        if (isOpen()) showStates();
      }
    },
    // Whatever cannot be saved now stays on this computer, and is saved when the newsletter is opened again.
    async close({ isSignedOut = false } = {}) {
      visits += 1;
      main = null;
      leave();
      setPaper();
      const all = [autosave, ...savers.values()];
      if (!isSignedOut) await Promise.all(all.map((saver) => saver.stop()));
      await Promise.all(all.map((saver) => saver.abandon()));
    },
  };
}
