import { isSame, withFields } from '../shared/fields.js';
import { call, createId } from './api.js';
import { articleStore } from './autosave.js';
import { describeChanges } from './comparison.js';
import { byId, make } from './dom.js';
import {
  button, createPresenter, formatMoment, heading, link, openPanel, paragraph, pause, phoneLink, row, strong, thisDevice,
} from './parts.js';
import { articleHTML, printedOf } from './pieces.js';
import { createPreview } from './preview-frame.js';
import { printHTML, setPaper } from './print.js';
import { forgiveSlips } from './slips.js';
import { listNames, plural, quote, shorten, startWithCapital, wordsIn } from './text.js';
import { BLANK, createLinkMail, showPhonePhotos, showWriting } from './writing-screen.js';

const NEW = 'new';
const LIST = '#list';
const OTHER_SCREENS = ['list', 'sent', 'saved'];
// Leaving an article waits this long for its last words to be saved. After that, saving goes on by itself.
const LEAVING_MS = 2000;

let settings = {};
let mine = [];
let visit = 0;
let leave = async () => {};
const savers = new Map();

// An article without a title is known by its first words.
const findName = ({ title, body = '', opening = body }) => title.trim() || shorten(wordsIn(opening), 40);
const nameOf = (article) => findName(article) || 'No title yet';
const quoted = ({ title }) => (title.trim() ? quote(title.trim()) : 'Your article');
const isListed = ({ removedAt }) => !removedAt;

// Articles that so far are only on this device, and any others with words here that this person's list does not have.
const findUnlisted = () =>
  articleStore.keptIds().filter((id) => !mine.some((article) => article.id === id)).map((id) => ({ id, ...articleStore.readKept({ id }) }));

const editorContact = () => {
  const { helpPhone, helpEmail } = settings;
  const ways = [
    helpPhone && ['call ', phoneLink(helpPhone)],
    helpEmail && ['email ', make('a', { href: `mailto:${helpEmail}` }, helpEmail)],
  ].filter(Boolean);
  return ways.flatMap((way, i) => (i ? [' or ', ...way] : way));
};

const showHelp = () => {
  const ways = editorContact();
  const who = settings.helpName ? `Ask ${settings.helpName}: ` : 'Ask the editor: ';
  byId('help').replaceChildren(...(ways.length ? ['Need help? ', who, ...ways, '.'] : []));
};

const showScreen = createPresenter(byId('screen'));

const present = (...content) => {
  setPaper();
  showScreen(...content);
};

const createDeadline = () => settings.deadline && make('p', { className: 'deadline' }, settings.deadline);

const describeStatus = (article) => {
  const { status, question, newsletter, hasPendingChanges, sentAt, savedAt } = article;
  const name = newsletter?.title || 'the newsletter';
  const hasKept = Boolean(articleStore.readKept(article));
  const isLate = hasKept || hasPendingChanges;
  if (newsletter?.sentAt) return { text: `Published in ${name}${isLate ? '. Your last changes came too late for it' : ''}`, action: 'Read it', isWaiting: hasKept };
  if (hasKept) return { text: `Your last words are only on ${thisDevice()} so far. Open it to save them`, action: 'Open', isWaiting: true };
  if (status === 'writing' && question) return { text: 'The editor has a question for you', action: 'Read and answer', isWaiting: true };
  if (newsletter && hasPendingChanges) return { text: `Going in ${name}. The editor will look at your latest changes`, action: 'Open' };
  if (newsletter) return { text: `Approved for ${name}`, action: 'Open' };
  if (status === 'writing') return { text: `Not sent yet. Last changed ${formatMoment(savedAt)}`, action: 'Carry on writing', isWaiting: true };
  return { text: `Sent to the editor ${formatMoment(sentAt)}`, action: 'Open' };
};

const createCard = (name, address, { text, action, isWaiting }) =>
  make('li', { className: 'card' },
    make('div', {},
      make('h2', {}, name),
      make('p', { className: isWaiting ? 'status is-waiting' : 'status' }, text)),
    link(action, address, isWaiting ? 'primary' : ''));

const createUnlistedCard = ({ id, fields, isNew }) =>
  createCard(nameOf({ ...BLANK, ...fields }), `#${id}`, {
    text: isNew ? `This is only on ${thisDevice()} so far` : `Your last words are only on ${thisDevice()} so far`,
    action: isNew ? 'Carry on writing' : 'Open',
    isWaiting: true,
  });

const createRemovedCard = (article) => {
  const putBack = async () => {
    await call('PUT', `/api/articles/${article.id}/removed`, { removed: false });
    route();
  };
  return make('li', { className: 'card' }, make('h2', {}, nameOf(article)), button('Put it back', putBack));
};

function createForgetPanel(onClose) {
  const unlisted = findUnlisted().map(({ id, fields }) => ({ ...BLANK, ...fields, id }));
  const unsaved = [...mine.filter(articleStore.readKept), ...unlisted];
  const unfinished = mine.filter((article) => isListed(article) && article.status === 'writing');
  const forget = async () => {
    await call('DELETE', '/api/mine');
    route();
  };
  const label = { className: 'panel', role: 'group', 'aria-label': 'Forget my articles' };
  if (unsaved.length) {
    return make('div', label,
      paragraph(`Some of your words are only on ${thisDevice()} so far. Open ${unsaved.length === 1 ? 'this article' : 'these articles'} first, to save those words or leave them out:`),
      make('div', { className: 'buttons is-column' }, unsaved.map((article) => link(nameOf(article), `#${article.id}`, 'primary'))),
      row(button('Close', onClose)));
  }
  return make('div', label,
    paragraph(`${startWithCapital(thisDevice())} will stop listing your articles. Nothing is deleted, and the editor still has everything.`),
    ...unfinished.flatMap((article) => [
      paragraph(`${findName(article) ? quote(findName(article)) : 'One article'} is not finished yet. You will need this link to open it again:`),
      createLinkMail(article),
    ]),
    row(button('Forget them here', forget, 'primary'), button('Keep them listed', onClose)));
}

const createForgetButton = () => {
  const el = button(`Forget my articles on ${thisDevice()}`, () => {
    const panel = createForgetPanel(() => {
      panel.replaceWith(el);
      el.focus({ preventScroll: true });
    });
    el.replaceWith(panel);
    openPanel(panel);
  });
  return el;
};

function showList() {
  const byNewest = [...mine].sort((a, b) => b.savedAt - a.savedAt);
  const removed = byNewest.filter((article) => !isListed(article));
  present(
    heading('Your articles'),
    createDeadline(),
    link('Write a new article', `#${NEW}`, 'primary large'),
    make('ul', { className: 'cards' },
      findUnlisted().map(createUnlistedCard),
      byNewest.filter(isListed).map((article) => createCard(nameOf(article), `#${article.id}`, describeStatus(article)))),
    removed.length > 0 && make('h2', {}, 'Removed articles'),
    removed.length > 0 && make('ul', { className: 'cards' }, removed.map(createRemovedCard)),
    make('section', { className: 'aside' }, paragraph('Is this a shared computer?'), createForgetButton()));
}

// Shows the whole article as it will be printed, with the page around it doing the scrolling.
const createCopyToRead = (article) => {
  const frame = make('iframe', { title: 'Your article' });
  const html = articleHTML(printedOf(article));
  return {
    element: make('section', { className: 'preview is-alone' }, frame),
    show() {
      createPreview(frame, { grows: () => true }).show(html);
      setPaper(() => html);
    },
    print: () => printHTML(html),
  };
};

const createPrintButton = (copy) => button('Print a copy', copy.print);

const describePhotos = ({ photos }) => (photos.length ? `, with ${plural(photos.length, 'photo')},` : '');

function showSent(article) {
  const ways = editorContact();
  const copy = createCopyToRead({ ...article, approved: null });
  const writer = article.author.trim().replace(/\.$/, '');
  history.replaceState(null, '', '/article#sent');
  present(
    heading('Your article has arrived'),
    make('p', { className: 'lead' }, `Thank you, ${writer}. ${quoted(article)}${describePhotos(article)} was sent ${formatMoment(article.sentAt)}.`),
    paragraph('There is nothing more to do, and you do not need to email it as well.'),
    paragraph(`${settings.helpName || 'The editor'} will read it, and will get in touch if there is a question. You can still change it until the newsletter goes out.`),
    ways.length > 0 && paragraph('Questions? You can ', ...ways, '.'),
    row(link('See your articles', LIST, 'primary'), link('Write another article', `#${NEW}`), createPrintButton(copy)),
    copy.element);
  copy.show();
}

const createWayBack = (article) => [
  paragraph(`To carry on, open this page again on ${thisDevice()}, the same way as today:`),
  make('p', { className: 'address' }, `${location.host}/article`),
  row(link('Keep writing', `#${article.id}`, 'primary'), link('See your articles', LIST)),
  make('section', { className: 'aside' },
    make('h2', {}, 'To carry on from another computer or a phone'),
    paragraph('Send yourself this link:'),
    createLinkMail(article)),
];

// Some people have set their browser to keep nothing, and then only the link leads back.
const createOnlyWayBack = (article) => [
  make('div', { className: 'panel is-important' },
    paragraph(strong(`${startWithCapital(thisDevice())} will not remember your article.`)),
    paragraph('To carry on another time you need this link, so send it to yourself now:'),
    createLinkMail(article)),
  row(link('Keep writing', `#${article.id}`, 'primary')),
];

async function showSaved(article) {
  const isSent = article.status === 'sent';
  const presentWith = (wayBack) => present(
    heading(isSent ? 'Your changes are saved' : 'Saved, but not sent yet'),
    make('p', { className: 'lead' }, `${quoted(article)} was saved ${formatMoment(article.savedAt)}. ${isSent ? 'The editor will see your changes.' : 'When it is finished, come back and press “Send to the editor”.'}`),
    !isSent && paragraph('The editor can already see it, but will wait until you send it.'),
    ...wayBack);
  const thisVisit = visit;
  history.replaceState(null, '', '/article#saved');
  presentWith(createWayBack(article));
  const isLoaded = await loadMine().then(() => true, () => false);
  if (isLoaded && visit === thisVisit && !mine.some(({ id }) => id === article.id)) presentWith(createOnlyWayBack(article));
}

// Leaders of a monthly walk need the same words again with another date. Photos stay with the article they were added to.
const REPEATED = ['kind', 'title', 'subtitle', 'when', 'where', 'leader', 'signUp', 'readMore', 'body', 'author', 'contact'];

// The id is chosen here, so that a second press, after the first answer was lost, does not make another article.
const createRestart = (text, readArticle, { className = '', onDone = () => {} } = {}) => {
  const newId = createId();
  return button(text, async () => {
    const article = readArticle();
    const { id } = await articleStore.create(newId, { fields: Object.fromEntries(REPEATED.map((name) => [name, article[name]])) });
    onDone();
    location.hash = id;
  }, className);
};

const createRestartWith = (article, kept) =>
  createRestart('Start a new article with them', () => article, { className: 'primary', onDone: () => articleStore.drop(kept?.entries || []) });

const createLeavingOut = (kept) =>
  button('Leave them out', () => {
    articleStore.drop(kept.entries);
    route();
  });

// The last words of an article can come too late, when the newsletter with it has gone out already.
// Those that the server has are always shown here, and those that are only on this device until somebody decides about them.
const createLateWords = (printed, written, kept) => {
  const hasWords = REPEATED.some((name) => written[name] !== printed[name]);
  return make('div', { className: 'panel is-important' },
    paragraph(strong('Your last changes came too late for this newsletter, so they are not in it.')),
    ...describeChanges(printed, written),
    hasWords && written.photos.length > 0 && paragraph('A new article begins without photos, so add them again there.'),
    (hasWords || kept) && row(hasWords && createRestartWith(written, kept), kept && createLeavingOut(kept)));
};

function showPublished(article, newsletter) {
  const copy = createCopyToRead(article);
  const printed = printedOf(article);
  const kept = articleStore.readKept(article);
  const written = withFields(article, kept?.fields || {});
  const isUnsaved = !isSame(written, article);
  if (kept && !isUnsaved) articleStore.drop(kept.entries);
  const countPhotos = Math.max(printed.photos.length, written.photos.length);
  const left = [
    printed.kind === 'event' && printed.when.trim() && 'the date',
    countPhotos > 0 && (countPhotos === 1 ? 'the photo' : 'the photos'),
  ].filter(Boolean);
  present(
    make('div', { className: 'bar' }, link('Your articles', LIST)),
    heading(nameOf(printed)),
    paragraph(`This was published in ${newsletter.title || 'the newsletter'}, so it can no longer be changed.`),
    (isUnsaved || article.hasPendingChanges) && createLateWords(printed, written, isUnsaved && kept),
    row(createPrintButton(copy), createRestart('Start a new article from this one', () => ({ ...printed, when: '' }))),
    left.length > 0 && paragraph(`“Start a new article from this one” begins with the same words, but without ${listNames(left)}.`),
    copy.element);
  copy.show();
}

// The editor has deleted the article for good, and this device still has some of its words.
function showDeleted(kept) {
  const article = { ...BLANK, ...kept.fields };
  const copy = createCopyToRead(article);
  present(
    make('div', { className: 'bar' }, link('Your articles', LIST)),
    heading(nameOf(article)),
    make('p', { className: 'lead' }, `The editor has deleted this article. These words of it are still on ${thisDevice()}.`),
    row(createRestartWith(article, kept), createLeavingOut(kept)),
    copy.element);
  copy.show();
}

function showTrouble(text, ...actions) {
  present(heading('Something went wrong'), make('p', { className: 'lead' }, text), row(...actions));
}

const loadMine = async () => {
  const data = await call('GET', '/api/mine');
  mine = data.articles;
  settings = data.settings;
  mine.forEach(articleStore.dropArrived);
  showHelp();
};

const createNew = (id = createId()) => {
  const [newest] = [...mine].sort((a, b) => b.createdAt - a.createdAt);
  return { ...BLANK, id, author: newest?.author || '', contact: newest?.contact || '' };
};

// An article that is not on the server can still have words here. It has not got there yet, or it was deleted there.
const load = async (id) => {
  try {
    return await call('PUT', `/api/mine/${id}`);
  } catch (error) {
    if (error.status !== 404 || !articleStore.readKept({ id })) throw error;
    return { article: createNew(id) };
  }
};

async function route() {
  const thisVisit = (visit += 1);
  const isOpen = () => thisVisit === visit;
  // Leads from an open article to the screen that comes after it, which nothing that happens to the article later may change.
  const whileOpen = (showNext) => (...values) => {
    if (!isOpen()) return;
    visit += 1;
    leave();
    leave = async () => {};
    showNext(...values);
  };
  const [name, view] = location.hash.slice(1).split('/');
  const leaving = leave;
  leave = async () => {};
  await Promise.race([leaving(), pause(LEAVING_MS)]);

  const write = (article, options) => {
    const isOther = ({ id }) => id !== article.id;
    const { autosave, leave: close } = showWriting(article, {
      present,
      isOpen,
      deadline: createDeadline(),
      listLink: (mine.some(isOther) || findUnlisted().some(isOther)) && link('Your articles', LIST),
      onSent: whileOpen(showSent),
      onSaved: whileOpen(showSaved),
      onPublished: whileOpen(showPublished),
      onRemoved: whileOpen(() => { location.hash = LIST; }),
      createRestart,
      ...options,
    });
    leave = () => {
      savers.set(article.id, autosave);
      return close();
    };
  };

  const open = async (id) => {
    // Another saver may still be busy with this article. It leaves the words it could not save on this device.
    await savers.get(id)?.abandon();
    const { article, newsletter } = await load(id);
    return () => {
      const kept = articleStore.readKept(article);
      if (newsletter?.sentAt) showPublished(article, newsletter);
      else if (!article.version && !kept.isNew) showDeleted(kept);
      // Words that are only on this device are put back on the whole article's page, whichever page they were typed on.
      else if (view === 'photos' && !kept) ({ leave } = showPhonePhotos(article, { present, onPublished: whileOpen(showPublished) }));
      else write(article, { kept, newsletter });
    };
  };

  const choose = async () => {
    if (name === NEW) return () => write(createNew());
    if (name && !OTHER_SCREENS.includes(name)) return open(name);
    const unlisted = findUnlisted();
    if (mine.some(isListed) || unlisted.length > 1 || (name === 'list' && (mine.length || unlisted.length))) return showList;
    return unlisted.length ? open(unlisted[0].id) : () => write(createNew());
  };

  try {
    await loadMine();
    const showNext = await choose();
    if (isOpen()) showNext();
  } catch (error) {
    if (!isOpen()) return;
    console.error(error);
    if (error.reason === 'deleted') showTrouble('The editor has deleted this article.', link('See your articles', LIST, 'primary'));
    else if (error.status === 404) showTrouble('That link does not lead to an article. Part of it may be missing.', link('See your articles', LIST, 'primary'));
    else showTrouble('The page could not be loaded. Check your internet connection.', button('Try again', route, 'primary'));
  }
}

forgiveSlips();
window.addEventListener('hashchange', route);
route();
