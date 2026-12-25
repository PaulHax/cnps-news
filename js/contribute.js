import { call, createId } from './api.js';
import { articleStore } from './autosave.js';
import { byId, make } from './dom.js';
import { button, createPresenter, formatMoment, heading, link, paragraph, row, thisDevice } from './parts.js';
import { articleHTML, printedOf } from './pieces.js';
import { createPreview } from './preview-frame.js';
import { printHTML, setPaper } from './print.js';
import { forgiveSlips } from './slips.js';
import { plural, quote } from './text.js';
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

const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });

const nameOf = ({ title }) => title.trim() || 'No title yet';
const quoted = ({ title }) => (title.trim() ? quote(title.trim()) : 'Your article');
const isListed = ({ removedAt }) => !removedAt;

const editorContact = () => {
  const { helpPhone, helpEmail } = settings;
  const ways = [
    helpPhone && ['call ', make('a', { href: `tel:${helpPhone.replace(/[^\d+]/g, '')}` }, helpPhone)],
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

const describeStatus = ({ id, status, question, newsletter, hasPendingChanges, sentAt, savedAt }) => {
  const name = newsletter?.title || 'the newsletter';
  if (newsletter?.sentAt) return { text: `Published in ${name}`, action: 'Read it' };
  if (articleStore.readBackup(id)) return { text: `Your last words are only on ${thisDevice()} so far. Open it to save them`, action: 'Open', isWaiting: true };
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

// Words of a new article that have never reached the server.
const createUnsavedCard = ({ fields }) =>
  createCard(nameOf({ ...BLANK, ...fields }), `#${NEW}`, { text: `This is only on ${thisDevice()} so far`, action: 'Carry on writing', isWaiting: true });

const createRemovedCard = (article) => {
  const putBack = async () => {
    await call('PUT', `/api/articles/${article.id}/removed`, { removed: false });
    route();
  };
  return make('li', { className: 'card' }, make('h2', {}, nameOf(article)), button('Put it back', putBack));
};

const startWithCapital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function createForgetPanel(onClose) {
  const hasUnsavedWords = articleStore.readBackup() || mine.some(({ id }) => articleStore.readBackup(id));
  const unfinished = mine.filter((article) => isListed(article) && article.status === 'writing');
  const forget = async () => {
    await call('DELETE', '/api/mine');
    route();
  };
  const label = { className: 'panel', role: 'group', 'aria-label': 'Forget my articles' };
  if (hasUnsavedWords) {
    return make('div', label,
      paragraph(`Some of your words are only on ${thisDevice()} so far. Open the article first, so that they are saved.`),
      row(button('Close', onClose)));
  }
  return make('div', label,
    paragraph(`${startWithCapital(thisDevice())} will stop listing your articles. Nothing is deleted, and the editor still has everything.`),
    ...unfinished.flatMap((article) => [
      paragraph(`${article.title.trim() ? quote(article.title.trim()) : 'One article'} is not finished yet. You will need this link to open it again:`),
      createLinkMail(article),
    ]),
    row(button('Forget them here', forget, 'primary'), button('Keep them listed', onClose)));
}

const createForgetButton = () => {
  const el = button(`Forget my articles on ${thisDevice()}`, () => {
    const panel = createForgetPanel(() => panel.replaceWith(createForgetButton()));
    el.replaceWith(panel);
  });
  return el;
};

function showList() {
  const byNewest = [...mine].sort((a, b) => b.savedAt - a.savedAt);
  const removed = byNewest.filter((article) => !isListed(article));
  const unsaved = articleStore.readBackup();
  present(
    heading('Your articles'),
    createDeadline(),
    !unsaved && link('Write a new article', `#${NEW}`, 'primary large'),
    make('ul', { className: 'cards' },
      unsaved && createUnsavedCard(unsaved),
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

function showSaved(article) {
  const isSent = article.status === 'sent';
  history.replaceState(null, '', '/article#saved');
  present(
    heading(isSent ? 'Your changes are saved' : 'Saved, but not sent yet'),
    make('p', { className: 'lead' }, `${quoted(article)} was saved ${formatMoment(article.savedAt)}. ${isSent ? 'The editor will see your changes.' : 'When it is finished, come back and press “Send to the editor”.'}`),
    !isSent && paragraph('The editor can already see it, but will wait until you send it.'),
    paragraph(`To carry on, open this page again on ${thisDevice()}, the same way as today:`),
    make('p', { className: 'address' }, `${location.host}/article`),
    row(link('Keep writing', `#${article.id}`, 'primary'), link('See your articles', LIST)),
    make('section', { className: 'aside' },
      make('h2', {}, 'To carry on from another computer or a phone'),
      paragraph('Send yourself this link:'),
      createLinkMail(article)));
}

// Leaders of a monthly walk need the same words again with another date. Photos stay with the article they were added to.
const REPEATED = ['kind', 'title', 'subtitle', 'when', 'where', 'leader', 'signUp', 'readMore', 'body', 'author', 'contact'];

function showPublished(article, newsletter) {
  const copy = createCopyToRead(article);
  const newId = createId();
  const startAgain = async () => {
    const { id } = await articleStore.create(newId, Object.fromEntries(REPEATED.map((name) => [name, article[name]])));
    location.hash = id;
  };
  present(
    make('div', { className: 'bar' }, link('Your articles', LIST)),
    heading(nameOf(article)),
    paragraph(`This was published in ${newsletter.title || 'the newsletter'}, so it can no longer be changed.`),
    row(createPrintButton(copy), button('Start a new article from this one', startAgain)),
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
  showHelp();
};

const newArticle = () => {
  const [newest] = [...mine].sort((a, b) => b.createdAt - a.createdAt);
  return { ...BLANK, author: newest?.author || '', contact: newest?.contact || '' };
};

async function route() {
  const thisVisit = (visit += 1);
  const isOpen = () => thisVisit === visit;
  const [name, view] = location.hash.slice(1).split('/');
  const id = OTHER_SCREENS.includes(name) ? '' : name;
  const leaving = leave;
  leave = async () => {};
  await Promise.race([leaving(), pause(LEAVING_MS)]);

  const write = (article, options) => {
    const { autosave, leave: close } = showWriting(article, {
      present,
      isOpen,
      deadline: createDeadline(),
      listLink: (mine.some((other) => other.id !== article.id) || articleStore.readBackup()) && link('Your articles', LIST),
      onSent: showSent,
      onSaved: showSaved,
      onPublished: showPublished,
      onRemoved: () => { location.hash = LIST; },
      onQuestion: () => setTimeout(route),
      ...options,
    });
    leave = () => {
      savers.set(autosave.getRecord().id || NEW, autosave);
      return close();
    };
  };

  const open = async (articleId) => {
    // Another saver may still be busy with this article. It hands over the words it could not save.
    await savers.get(articleId)?.abandon();
    const { article, newsletter } = await call('PUT', `/api/mine/${articleId}`);
    return () => {
      if (newsletter?.sentAt) return showPublished(article, newsletter);
      const backup = articleStore.readBackup(articleId);
      // Words that are only on this device are put back on the whole article's page, whichever page they were typed on.
      if (view === 'photos' && !backup) ({ leave } = showPhonePhotos(article, { present, onPublished: showPublished }));
      else write(article, { backup, newsletter });
      return undefined;
    };
  };

  const openNew = async () => {
    await savers.get(NEW)?.abandon();
    return () => write(newArticle(), { backup: articleStore.readBackup() });
  };

  try {
    await loadMine();
    const hasList = mine.some(isListed) || (name === 'list' && (mine.length || articleStore.readBackup()));
    const isWriting = id === NEW || (!id && !hasList);
    const showNext = isWriting ? await openNew() : id ? await open(id) : showList;
    if (isOpen()) showNext();
  } catch (error) {
    if (!isOpen()) return;
    if (error.status === 404) showTrouble('That link does not lead to an article. Part of it may be missing.', link('See your articles', LIST, 'primary'));
    else showTrouble('The page could not be loaded. Check your internet connection.', button('Try again', route, 'primary'));
  }
}

forgiveSlips();
window.addEventListener('hashchange', route);
route();
