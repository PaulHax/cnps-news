import { fingerprint, fingerprintOf, isPlace, isSame, photoFields, readField, withFields } from '../shared/fields.js';
import { lookOf } from '../shared/look.js';
import { pickItems, revert, sectionOf } from '../shared/outline.js';
import { followText } from '../shared/photo-places.js';
import { call } from './api.js';
import { approvedStore, createAutosave, issueStore } from './autosave.js';
import { findProblems, nameOf } from './checks.js';
import { describeAbsent, describeKept, describeTakenOut, showHeading, showOthers, showPlaces } from './desk-add.js';
import { showArticle, showAsking, showEditing } from './desk-article.js';
import { showChanges } from './desk-changes.js';
import { showMain } from './desk-main.js';
import { showPasting } from './desk-paste.js';
import { isTyping, make, setText, show } from './dom.js';
import { findCurrent } from './newsletters.js';
import { describeSaving, isSmallScreen, link, paragraph, row, watchBar } from './parts.js';
import { arrange, articleHTML, blocksOf, dayOf, eventsOf, newsletterHTML } from './pieces.js';
import { createPreview } from './preview-frame.js';
import { setPaper } from './print.js';
import { describeLoaded, isUnused } from './shelf.js';
import { quote } from './text.js';

const SAVED_FIELDS = ['title', 'items', 'accepted', 'copied'];
// What an article gets when it is pasted once more.
const WORDS = ['title', 'body'];
const TEXTS = ['title', 'subtitle', 'when', 'where', 'leader', 'signUp', 'readMore', 'body'];
const WORST_FIRST = ['refused', 'unsafe', 'failed', 'saving', 'saved'];
const SLOW_MS = 300;
const VIEWS = {
  read: showArticle, ask: showAsking, changes: showChanges, edit: showEditing,
  place: showPlaces, heading: showHeading, paste: showPasting, others: showOthers,
};
// Screens that lead to something new in the newsletter, which is too late once it has gone out.
const ADDING = ['heading', 'paste', 'others'];

const UNDECIDED = {
  'changed-elsewhere': ['because the same words were changed in another place as well', 'Open it to choose'],
  'too-long': ['because the text is too long', 'Open it to make it shorter'],
};

const idsOf = (items) => items.map(({ id }) => id);

// What anybody can see of the list. The marks of pasted words are not part of it.
const orderOf = (items) => items.map(({ id, inside }) => ({ id, inside }));

// Everything about an article that can be changed here, in the form in which it is saved.
const flatten = (article) => ({ ...Object.fromEntries(['kind', 'author', ...TEXTS].map((name) => [name, article[name]])), ...photoFields(article.photos) });

const placesOf = (photos) => Object.fromEntries(Object.entries(photoFields(photos)).filter(([name]) => isPlace(name)));

const describeUndone = (takenOut, restored, kept, age) =>
  [
    takenOut.length > 0 && describeTakenOut(takenOut),
    restored > 0 && `${restored === 1 ? `The ${age} words are` : `${restored} articles have their ${age} words`} back.`,
    kept.length > 0 && describeKept(kept),
  ].filter(Boolean).join(' ');

// The place where one newsletter is put together. The left side changes, and the newsletter stays in view beside it.
// Answers with nothing if something else has been opened by the time it is loaded.
export async function openDesk(issueId, { present, goTo, onSignedOut }) {
  let draft = { items: [] };
  let issues;
  let waiting;
  let settings;
  // Every article this page has seen, and the ids of those that were in the newsletter since the server last described the others.
  const articles = new Map();
  let here = new Set();
  let main = null;
  let news = [];
  let lastChange = null;
  let lastUsed = '';
  let aim = null;
  let isChecking = false;
  let visits = 0;
  let leave = () => {};
  const openSections = new Set();
  // Words typed here that the server does not have yet, and whatever is still saving them.
  const unsaved = new Map();
  const savers = new Map();
  // Articles whose last words the server has refused, with its reason.
  const undecided = new Map();

  const setArticle = (article) => articles.set(article.id, approvedStore.view(article));

  const load = async () => {
    const [overview, contents] = await Promise.all([call('GET', '/api/editor'), call('GET', `/api/issues/${issueId}`)]);
    ({ issues, waiting, settings } = overview);
    contents.articles.filter(({ id, version }) => !(articles.get(id)?.version > version)).forEach(setArticle);
    here = new Set([...idsOf(contents.articles), ...idsOf(draft.items)]);
    return contents.issue;
  };
  draft = await load();
  const states = new Map([['newsletter', 'saved']]);

  const bar = make('div', { className: 'bar' });
  const status = make('p', { className: 'save-state', role: 'status' });
  // What somebody has come to a screen to check stays in view there, as the line about saving does.
  const subject = make('p', { className: 'subject', role: 'status', hidden: true });
  const lines = make('div', { className: 'bar-lines' }, status, subject);
  const side = make('div', { className: 'form' });
  const trouble = make('div', { className: 'panel is-important', role: 'alert', hidden: true });
  const previewHeading = make('h2', { id: 'preview-heading' });
  const pressHint = make('p', { className: 'hint', hidden: true });
  const frame = make('iframe', { title: 'The newsletter' });

  const isListed = (id) => draft.items.some((item) => item.id === id);
  const articleOf = (id) => {
    const article = articles.get(id);
    return article && unsaved.has(id) ? approvedStore.view({ ...article, approved: withFields(article.approved, unsaved.get(id)) }) : article;
  };
  const allArticles = () => [...articles.keys()].map(articleOf);
  const withEdited = (edited) => (edited ? [...allArticles().filter(({ id }) => id !== edited.id), edited] : allArticles());
  const namesOf = (ids) => ids.map(articleOf).filter(Boolean).map(nameOf);

  // One line speaks for both the newsletter and its articles, so it reports whichever is worst, or else what was saved last.
  const showStates = () => {
    const worst = WORST_FIRST.find((state) => [...states.values()].includes(state));
    const savedAt = Math.max(autosave.getRecord().savedAt, ...draft.items.map(({ id }) => articles.get(id)?.savedAt || 0));
    setText(status, `${describeSaving(worst, { savedAt })}${worst === 'refused' ? ' Please look at the top of this page.' : ''}`);
    status.dataset.state = worst;
  };

  const noteState = (name, state) => {
    states.set(name, state);
    showStates();
  };

  const path = (view, id) => `#${[issueId, view, id].filter(Boolean).join('/')}`;

  const go = (view, id, options) => goTo(path(view, id), options);

  const describeUndecided = ([id, reason]) => {
    const [name] = namesOf([id]).map(quote);
    if (reason === 'not-found') return [paragraph(`${name} has been deleted in another place, so your last words in it could not be saved.`)];
    const [cause, action] = UNDECIDED[reason] || ['because something went wrong', 'Open it to look'];
    return [paragraph(`Your last words in ${name} are not saved yet, ${cause}.`), row(link(action, path('edit', id), 'primary'))];
  };

  // The news of the moment, and below it every article that still needs a decision.
  const drawTrouble = () => {
    trouble.replaceChildren(...news, ...[...undecided].flatMap(describeUndecided));
    show(trouble, trouble.childElementCount > 0);
  };

  const announceTrouble = () => {
    drawTrouble();
    if (!trouble.hidden && !isTyping()) trouble.scrollIntoView({ block: 'nearest' });
  };

  const showTrouble = (...content) => {
    news = content;
    announceTrouble();
  };

  const autosave = createAutosave({
    record: draft,
    store: { ...issueStore, load },
    readFields: () => Object.fromEntries(SAVED_FIELDS.map((name) => [name, draft[name]])),
    onState: (state) => noteState('newsletter', state),
    onRecord: (next, changedElsewhere) => {
      const mine = SAVED_FIELDS.filter((name) => !changedElsewhere.includes(name)).map((name) => [name, draft[name]]);
      draft = { ...next, ...Object.fromEntries(mine) };
      idsOf(draft.items).forEach((id) => here.add(id));
      // Another computer can have added an article that this page has not seen.
      if (draft.items.some(({ id }) => !articles.has(id))) setTimeout(autosave.refresh);
      if (!lastChange || isListed(lastChange.id) || !idsOf(lastChange.after).includes(lastChange.id)) return;
      const [name] = namesOf([lastChange.id]);
      lastChange = null;
      if (name) showTrouble(paragraph(describeAbsent(name)));
    },
    onRefreshed() {
      main?.refresh();
      showStates();
    },
    onRefused: async (error) => {
      if (error.reason === 'sign-in') return onSignedOut();
      if (error.reason !== 'changed-elsewhere') return showTrouble(paragraph('Your last change could not be saved. Open this page again to see what is there.'));
      const { issue: theirs, fields } = error.data;
      // What was found to be fine on one computer or the other is fine.
      const { accepted } = autosave.getRecord();
      const wasTakenBack = (key) => accepted.includes(key) && !draft.accepted.includes(key);
      const added = draft.accepted.filter((key) => !accepted.includes(key) && !theirs.accepted.includes(key));
      draft = { ...draft, accepted: [...theirs.accepted.filter((key) => !wasTakenBack(key)), ...added] };
      const lost = fields.filter((name) => name !== 'accepted');
      if (!lost.length) return autosave.keepMine(theirs, fields);
      await autosave.takeTheirs(theirs, lost);
      await autosave.refresh();
      return showTrouble(paragraph('This newsletter was changed in another place at the same time, such as another computer. This is the latest version, and your last change is not in it.'));
    },
  });

  const pieces = () => arrange(draft, allArticles()).flat();

  // A change can be named, with the article it was about, so that it is shown in the list and can be undone there.
  const noteChange = (change) => {
    if (change) isChecking = false;
    const noted = change && { before: draft.items, after: draft.items, moved: [], words: [], ...change };
    lastChange = noted && { ...noted, canUndo: !isSame(orderOf(noted.before), orderOf(noted.after)) || noted.words.length > 0 || Boolean(noted.takeBack) };
    lastUsed = change?.id || lastUsed;
  };

  const changeItems = (items, change = null) => {
    noteChange(change && { after: items, ...change });
    draft = { ...draft, items };
    idsOf(items).forEach((id) => here.add(id));
    return autosave.save();
  };

  // Saves an approved article. This goes on after its screen has been left, so that nobody has to wait for it.
  const createSaver = (id, readFields, { onRecord = () => {}, onRefused = () => false, onSaved = () => {} } = {}) => {
    const saver = createAutosave({
      record: articles.get(id),
      store: approvedStore,
      readFields,
      onState(state) {
        if (state === 'saved') {
          unsaved.delete(id);
          if (undecided.delete(id)) drawTrouble();
          onSaved();
        }
        noteState(id, state);
      },
      onRecord(next, changedElsewhere) {
        setArticle(next);
        onRecord(next, changedElsewhere);
        main?.refresh();
      },
      onRefused(error) {
        if (error.reason === 'sign-in') return onSignedOut();
        if (onRefused(error)) return;
        undecided.set(id, error.reason);
        announceTrouble();
      },
    });
    savers.set(id, saver);
    return saver;
  };

  // Answers whether the server has everything that was typed here about an article, once the last of it has arrived.
  const isSaved = async (id) => !savers.get(id)?.hasChanges() || savers.get(id).save();

  // Words from an earlier visit, when the connection was lost before they could be saved.
  const saveKeptWords = ({ id }) => {
    const kept = articles.has(id) && approvedStore.readKept(articles.get(id));
    if (!kept) return;
    // They only cover the article until they are saved, so that news about it is not taken for something to be saved.
    const saver = createSaver(id, () => ({ ...flatten(articles.get(id)), ...unsaved.get(id) }));
    unsaved.set(id, kept.fields);
    saver.resume(kept);
  };

  const showNewsletter = (edited) => {
    setText(previewHeading, 'The newsletter so far');
    preview.show(newsletterHTML(draft, withEdited(edited), { look: lookOf(draft, settings), isMarked: true }));
  };

  const showOne = (article, text) => {
    setText(previewHeading, text);
    preview.show(articleHTML(article, { look: lookOf(draft, settings), events: desk.events(article) }));
  };

  const setPress = (text, action = null) => {
    setText(pressHint, text);
    show(pressHint, Boolean(text));
    preview.setPress(action);
  };

  const setSubject = (text, isDone = false) => {
    setText(subject, text);
    subject.classList.toggle('is-done', isDone);
    show(subject, Boolean(text));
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
    noteChange,
    createSaver,
    // The versions that were read here, and what was typed or pasted here to be put into the newsletter.
    seen: new Map(),
    toPlace: new Map(),
    // The headings whose articles are all in the list. Every other one takes a single row.
    openSections,
    openSectionOf(id, items = draft.items) {
      const section = sectionOf(items, id);
      if (section) openSections.add(section.id);
    },
    issue: () => draft,
    // The newsletter that is being put together, when this one is not.
    next: () => findCurrent(issues.filter(({ id }) => id !== issueId)),
    article: articleOf,
    // An article as the server has it, with the last words that were typed here.
    async loadArticle(id) {
      await isSaved(id);
      return (await call('GET', `/api/articles/${id}`)).article;
    },
    isListed,
    pieces,
    groups: () => arrange(draft, allArticles()),
    toHTML: () => newsletterHTML(draft, allArticles(), { look: lookOf(draft, settings) }),
    // Stands for the newsletter as readers would see it now, at whichever address this site is opened.
    look: () => fingerprint(desk.toHTML().replaceAll(location.origin, '')),
    // Remembers what was copied, so that a later change is noticed on any computer. One made elsewhere may not be here yet.
    async noteCopy() {
      draft = { ...draft, copied: { look: desk.look(), at: Date.now() } };
      if (await autosave.save()) autosave.refresh();
    },
    // Articles that are in no newsletter, together with those just taken out of this one.
    others() {
      const loaded = [...here].map((id) => articles.get(id)).filter(Boolean).map(describeLoaded);
      return [...waiting.filter(({ id }) => !here.has(id)), ...loaded].filter((article) => !isListed(article.id) && !isUnused(article));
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
    // Where the next screen for an article should lead: to the words, the photo or the field that was pressed or has to be checked.
    aimAt(id, next) {
      aim = { ...next, id };
    },
    takeAim(id) {
      const taken = aim?.id === id ? aim : null;
      aim = null;
      return taken;
    },
    lastChange: () => lastChange,
    // Takes back the last change and nothing else, whatever has happened to the newsletter since.
    async undo() {
      const change = lastChange;
      const answer = await change.takeBack?.();
      const undone = await desk.replaceWords(change.words.map((words) => ({ ...words, before: words.after, after: words.before })));
      // One that was deleted for good in the meantime cannot come back.
      const before = change.before.filter(({ id }) => isListed(id) || articles.has(id));
      const items = revert(draft.items, { ...change, before });
      const takenOut = idsOf(draft.items).filter((id) => !idsOf(items).includes(id));
      const kept = idsOf(change.words).filter((id) => !idsOf(undone).includes(id));
      // Taking back what was taken back brings the new words again.
      const isBack = !change.isBack;
      const text = answer || describeUndone(namesOf(takenOut), undone.length, namesOf(kept), isBack ? 'old' : 'new');
      changeItems(items, text ? { id: change.id, text, words: undone, isBack } : null);
      lastUsed = change.id;
    },
    setArticle(article) {
      setArticle(article);
      showStates();
    },
    // Gives articles another title and text, except where they no longer have those that are to be replaced.
    // Answers with the changes that were made, each with the places of the photos before and after it, so that it can be taken back.
    async replaceWords(changes) {
      const replace = async ({ id, before, after }) => {
        const hasAll = await isSaved(id);
        if (!hasAll && !undecided.has(id)) throw new Error('The last words of this article are still on their way.');
        const article = articleOf(id);
        if (!hasAll || !article || WORDS.some((name) => ![before[name], after[name]].includes(article[name]))) return null;
        // The photos stay beside the same paragraphs. When the earlier words are back, those that nobody has moved since return to where they were.
        const followed = placesOf(followText(article.photos, blocksOf(article.body), blocksOf(after.body)));
        const isUnmoved = (name) => name in after && readField(article, name) === before[name];
        const places = Object.fromEntries(Object.entries(followed).map(([name, place]) => [name, isUnmoved(name) ? after[name] : place]));
        const fields = { title: after.title, body: after.body, ...places };
        const seen = [article, withFields(article, fields)];
        const knows = Object.fromEntries(Object.keys(fields).map((name) => [name, seen.map((version) => fingerprintOf(version, name))]));
        try {
          setArticle(await approvedStore.save(id, { fields, knows, keepsCopy: true }));
          return { id, before: { title: before.title, body: before.body, ...placesOf(article.photos) }, after: fields };
        } catch (error) {
          if (error.reason !== 'changed-elsewhere') throw error;
          setArticle(error.data.article);
          return null;
        }
      };
      return (await Promise.all(changes.map(replace))).filter(Boolean);
    },
    setTitle(title) {
      draft = { ...draft, title };
      autosave.touch();
    },
    save: autosave.save,
    reload: load,
    // An article that was deleted for good can no longer be listed, or put back.
    async forget(id) {
      savers.get(id)?.discard();
      [articles, here, savers, states, unsaved, undecided].forEach((known) => known.delete(id));
      if (lastChange?.id === id) lastChange = null;
      drawTrouble();
      showStates();
      await load();
    },
    // Takes in what the server has changed in the newsletter by itself.
    accept({ issue, articles: added = [] }, text = '') {
      added.forEach(setArticle);
      autosave.accept(issue);
      const before = pickItems(issue.items, ({ id }) => !idsOf(added).includes(id));
      noteChange(text && isListed(added[0].id) ? { id: added[0].id, text, before } : null);
      lastUsed = added[0]?.id || lastUsed;
      showStates();
    },
    // The words on a screen that is being left count at once, wherever this newsletter is shown.
    keep(id) {
      const saver = savers.get(id);
      if (saver.hasChanges()) unsaved.set(id, saver.changes());
      saver.stop();
    },
    // Hands the words that are not saved yet to a new screen, which goes on saving them.
    async takeOver(id) {
      await savers.get(id)?.abandon();
      if (undecided.delete(id)) drawTrouble();
      return approvedStore.readKept(articles.get(id));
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
      setPress,
      setBar: (...content) => bar.replaceChildren(...content, lines),
      setSubject,
      setSide,
      scrollPreviewTo: (id, place) => preview.scrollTo(id, place),
    };
    return { ...desk, ...Object.fromEntries(Object.entries(drawing).map(([name, action]) => [name, whileOpen(action)])) };
  };

  showStates();
  const isShown = present(bar, make('div', { className: 'layout' },
    side,
    make('section', { className: 'preview', 'aria-labelledby': 'preview-heading' }, previewHeading, pressHint, frame)));
  if (!isShown) {
    autosave.stop();
    return null;
  }
  watchBar(bar, lines);
  setPaper(desk.toHTML);
  const preview = createPreview(frame, { grows: isSmallScreen });

  const kept = issueStore.readKept(draft);
  if (kept) {
    draft = { ...draft, ...kept.fields };
    autosave.resume(kept);
  }
  draft.items.forEach(saveKeptWords);

  return {
    issueId,
    async open(view, id, notice = []) {
      const visit = (visits += 1);
      const isOpen = () => visit === visits;
      const screen = createVisit(visit);
      const isAdding = ADDING.includes(view) || (view === 'place' && !isListed(id));
      if (draft.sentAt && isAdding) {
        screen.go('', '', { replaces: true });
        return;
      }
      main = null;
      news = notice;
      leave();
      leave = () => {};
      drawTrouble();
      setPress('');
      setSubject('');
      if (!(view in VIEWS)) {
        main = showMain(screen, { lastUsed, isChecking, hasNews: !trouble.hidden });
        isChecking = false;
        showStates();
        return;
      }
      if (isListed(id)) {
        lastUsed = id;
        isChecking = Boolean(aim?.isCheck) && aim.id === id;
      }
      const timer = setTimeout(() => { if (isOpen()) setText(status, 'One moment…'); }, SLOW_MS);
      try {
        const next = (await VIEWS[view](screen, id)) || (() => {});
        if (isOpen()) leave = next;
        else next();
      } catch (error) {
        if (error.reason === 'sign-in') {
          onSignedOut();
          return;
        }
        console.error(error);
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
