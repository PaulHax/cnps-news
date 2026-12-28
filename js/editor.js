import { call, createId } from './api.js';
import { saveEverything } from './backup.js';
import { bringBack, describeAmount, findMissing, readCopy } from './bring-back.js';
import { nameOf, writerOf } from './checks.js';
import { formatDate, formatDay, MONTHS } from './dates.js';
import { openDesk } from './desk.js';
import { byId, make } from './dom.js';
import { LONGEST, LONGEST_SETTINGS } from '../shared/fields.js';
import { createFilePicker } from './file-picker.js';
import { showLook } from './look-screen.js';
import { byNewest, findCurrent, isKept, nameOfIssue } from './newsletters.js';
import { readOldNewsletters } from './old-newsletters.js';
import { button, createPresenter, formatMoment, heading, link, paragraph, pause, plainList, row, strong, watchBar } from './parts.js';
import { arrange } from './pieces.js';
import { describeWaiting, isNew } from './shelf.js';
import { forgiveSlips } from './slips.js';
import { splitPaste } from './split-paste.js';
import { listNames, plural, quote } from './text.js';

const SETTINGS = {
  deadline: { label: 'When articles are due', hint: 'For example: Articles for the January newsletter are due by December 20.' },
};

const LONGEST_LIST = 12;

// Leaving a newsletter waits this long for its last words to be saved. After that, saving goes on by itself.
const CLOSING_MS = 2000;

const showScreen = createPresenter(byId('screen'));
const writersPage = `${location.origin}/article`;
let desk = null;
let lastOpened = '';
let closed = Promise.resolve();
let visit = 0;
let notice = [];
let hasJustSignedIn = false;

function goTo(hash, { replaces = false, notice: next = [] } = {}) {
  notice = next;
  history[replaces || hash === location.hash ? 'replaceState' : 'pushState'](null, '', hash);
  return route();
}

const createNotice = (content) => content.length > 0 && make('div', { className: 'panel is-important', role: 'status' }, ...content);

const createField = (name, { label, hint, ...properties }, value = '') => {
  const id = `field-${name}`;
  const input = make('input', { id, name, value, maxLength: LONGEST_SETTINGS[name] || LONGEST[name], 'aria-describedby': hint && `${id}-hint`, ...properties });
  const element = make('div', { className: 'field' },
    make('label', { className: 'label', htmlFor: id }, label),
    hint && make('span', { className: 'hint', id: `${id}-hint` }, hint),
    input);
  return { element, input };
};

function showSignIn(present = showScreen) {
  // Whoever has just given the right password only comes back here if the browser does not keep what the server gives it.
  const isForgetful = hasJustSignedIn;
  hasJustSignedIn = false;
  const password = make('input', { id: 'password', type: 'password', autocomplete: 'current-password' });
  const message = make('p', { className: 'message error', role: 'alert' }, isForgetful
    && 'That is the password, but this computer does not remember it. Turn on cookies for this page in the settings of your browser, or use another computer.');
  const reveal = button('Show the password', () => {
    const isHidden = password.type === 'password';
    password.type = isHidden ? 'text' : 'password';
    reveal.textContent = isHidden ? 'Hide the password' : 'Show the password';
  });
  const explain = {
    'wrong-password': 'That is not the password. Capital letters matter. Press “Show the password” to see what you have typed.',
    'too-many-guesses': 'That was not the password several times in a row. Wait 15 minutes, then try again.',
    'no-password-set': 'This page has no password yet. Ask the person who looks after the website to choose one.',
  };
  const open = async (event) => {
    event.preventDefault();
    try {
      await call('POST', '/api/sign-in', { password: password.value });
      hasJustSignedIn = true;
      await route();
      hasJustSignedIn = false;
    } catch (error) {
      message.textContent = explain[error.reason] || 'The page could not be opened. Check your internet connection and try again.';
      password.focus();
    }
  };
  present(
    heading('Editor’s page'),
    make('form', { className: 'form-part narrow', onsubmit: open },
      make('input', { type: 'text', autocomplete: 'username', value: 'editor', hidden: true }),
      make('div', { className: 'field' }, make('label', { className: 'label', htmlFor: 'password' }, 'Password'), password, message),
      row(make('button', { type: 'submit', className: 'button primary large' }, 'Open'), reveal)),
    !isForgetful && paragraph('This computer will remember you.'),
    make('section', { className: 'aside' }, paragraph('Did you come to write an article?'), link('Go to the writers’ page', '/article')));
  password.focus();
}

const describeIssue = ({ sentAt, savedAt }) =>
  sentAt ? `Went out on ${formatDay(sentAt)}` : `Being put together. Last changed ${formatMoment(savedAt)}`;

const createCard = (name, text, ...actions) =>
  make('li', { className: 'card' }, make('div', {}, strong(name), text && make('p', { className: 'status' }, text)), row(...actions));

const createCards = (cards) => make('ul', { className: 'cards' }, cards);

const createPart = (text, ...content) => make('section', { className: 'others' }, make('h2', {}, text), ...content);

// The ids are chosen once, so that a second press goes on with whatever the first has already brought.
const createBringing = ({ name, title, body }) => {
  const id = createId();
  let pieces = null;
  return async () => {
    const found = pieces ? null : splitPaste(body);
    pieces ||= found.pieces.map((piece) => ({ id: createId(), fields: { title: piece.title, body: piece.body }, inside: piece.inside }));
    await call('POST', '/api/issues', { id, title: title || name });
    if (pieces.length) await call('POST', `/api/issues/${id}/pieces`, { pieces });
    goTo(`#${id}`);
  };
};

const createOldList = (issues) => {
  const isHere = ({ title, name }) => issues.some((issue) => issue.title === (title || name));
  const old = readOldNewsletters().filter((newsletter) => !isHere(newsletter));
  return old.length > 0 && createPart('Made in the original editor, on this computer',
    createCards(old.map((newsletter) => createCard(newsletter.name, '', button('Bring it here', createBringing(newsletter))))));
};

async function showAll(present, news) {
  const { issues, waiting } = await call('GET', '/api/editor');
  const current = findCurrent(issues);
  const countNew = waiting.filter(isNew).length;
  const kept = issues.filter(isKept).sort(byNewest);
  const removed = issues.filter((issue) => !isKept(issue)).sort(byNewest);
  // An article is in one newsletter only, so some may have to stay in the one that has them now.
  const putBack = async ({ id, items }) => {
    const { issue } = await call('PATCH', `/api/issues/${id}`, { removed: false });
    const count = items.length - issue.items.length;
    const text = count === 1 ? '1 article is missing from it, because it is' : `${count} articles are missing from it, because they are`;
    goTo('#all', { notice: count > 0 ? [paragraph(`${quote(nameOfIssue(issue))} is back. ${text} in another newsletter now.`)] : [] });
  };
  present(
    heading('All newsletters'),
    createNotice(news),
    countNew > 0 && paragraph(describeWaiting(countNew, current)),
    row(link('Start the next newsletter', '#start', current ? 'large' : 'primary large'), link('Settings', '#settings')),
    createCards(kept.map((issue) => createCard(nameOfIssue(issue), describeIssue(issue), link('Open', `#${issue.id}`, issue === current ? 'primary' : '')))),
    createOldList(issues),
    removed.length > 0 && createPart('Removed newsletters',
      createCards(removed.map((issue) => createCard(nameOfIssue(issue), '', button('Put it back', () => putBack(issue)))))));
}

// "CNPS Marin Newsletter, December 2026" is followed by "CNPS Marin Newsletter, January 2027".
function suggestTitle(previous, today = new Date()) {
  const found = previous?.match(new RegExp(`\\b(${MONTHS.join('|')})(,?\\s+)(\\d{4})\\b`, 'i'));
  if (!found) return `${MONTHS[(today.getMonth() + 1) % 12]} ${today.getFullYear() + (today.getMonth() === 11 ? 1 : 0)}`;
  const [text, month, space, year] = found;
  const next = MONTHS.findIndex((name) => name.toLowerCase() === month.toLowerCase()) + 1;
  return previous.replace(text, `${MONTHS[next % 12]}${space}${Number(year) + (next === 12 ? 1 : 0)}`);
}

async function showStart(present) {
  const { issues } = await call('GET', '/api/editor');
  const [previous] = issues.filter(isKept).sort(byNewest);
  const contents = previous && (await call('GET', `/api/issues/${previous.id}`));
  const choices = contents
    ? arrange(contents.issue, contents.articles).flat().map(({ id, inside, isKept: wasKept, article }) =>
      ({ id, inside, name: nameOf(article), box: make('input', { type: 'checkbox', checked: wasKept }) }))
    : [];
  const { element, input: title } = createField('title', { label: 'Name of the newsletter', hint: 'It is shown at the top.' }, suggestTitle(previous?.title));
  const id = createId();
  const start = async () => {
    const keep = choices.filter(({ box }) => box.checked).map((choice) => choice.id);
    await call('POST', '/api/issues', { id, title: title.value.trim(), from: previous?.id, keep });
    goTo(`#${id}`, { replaces: true });
  };
  present(
    heading('Start a newsletter'),
    make('div', { className: 'form-part narrow' }, element),
    choices.length > 0 && createPart(`Use anything from ${previous.title.trim() || 'the last newsletter'} again?`,
      paragraph('Tick what stays from month to month, such as a heading or a list of contacts. You can change the words afterwards.'),
      make('ul', { className: 'tick-list' }, choices.map(({ inside, name, box }) =>
        make('li', { className: inside ? 'is-inside' : '' }, make('label', { className: 'choice' }, box, name))))),
    row(button('Start this newsletter', start, 'primary large'), issues.length > 0 && link('Cancel', '#all')),
    !issues.length && createOldList(issues));
}

const createStatus = () => make('p', { className: 'message', role: 'status' });

// Tells how far something has come. If it fails, the button that began it says so instead.
const tellIn = (status, action) => async () => {
  const tell = (text) => { status.textContent = text; };
  try {
    await action(tell);
  } catch (error) {
    tell('');
    throw error;
  }
};

const describeLost = ({ articles, issues, photos }) => {
  const names = [
    ...issues.map(({ title }) => (title.trim() ? `The newsletter ${quote(title.trim())}` : 'A newsletter without a name')),
    ...articles.map((article) => `${quote(nameOf(article))}${article.isOwn ? '' : `, from ${writerOf(article)}`}`),
  ];
  return [
    ...(names.length > LONGEST_LIST ? describeAmount({ articles, issues, photos: [] }) : names),
    ...(photos.length ? [plural(photos.length, 'photo')] : []),
  ];
};

// Tells what is in a saved copy but no longer here, before anything is brought back.
function createReturn() {
  const found = make('div', { className: 'others' });
  const read = async (file) => {
    found.replaceChildren();
    const copy = await readCopy(file);
    if (!copy) throw new Error('This is not a copy of your newsletters. Look for a file whose name begins with “Newsletters”.');
    const lost = await findMissing(copy).catch(() => { throw new Error('That did not work. Check your internet connection, then choose the file again.'); });
    const saved = `This copy was saved on ${formatDate(new Date(copy.savedAt))}.`;
    const amount = describeAmount(lost);
    if (!amount.length) return `${saved} Everything in it is still here.`;
    const progress = createStatus();
    const bring = async (tell) => {
      await bringBack(await findMissing(copy), copy, tell);
      const isOne = lost.articles.length + lost.issues.length + lost.photos.length === 1;
      found.replaceChildren(make('p', { className: 'message', role: 'status' }, `${listNames(amount)} ${isOne ? 'is' : 'are'} back. Nothing else was changed.`));
    };
    found.replaceChildren(
      paragraph(`${saved} This is in it, but no longer here:`),
      plainList(describeLost(lost)),
      row(button('Bring all of this back', tellIn(progress, bring), 'primary')),
      progress);
    return '';
  };
  return createFilePicker(read, { text: 'Bring back from a saved copy', accept: '.html,.htm', result: found });
}

async function showSettings(present) {
  const { issues, settings } = await call('GET', '/api/editor');
  const newsletterId = lastOpened || findCurrent(issues)?.id;
  const bar = make('div', { className: 'bar' }, newsletterId && link('Back to the newsletter', `#${newsletterId}`), link('All newsletters', '#all'));
  const saved = createStatus();
  const progress = createStatus();
  const copied = createStatus();
  const save = async () => {
    await call('PUT', '/api/settings', Object.fromEntries(fields.map(([name, { input }]) => [name, input.value])));
    saved.textContent = `Saved ${formatMoment(Date.now())}. Writers see this on their page.`;
  };
  const onchange = () => save().catch(() => { saved.textContent = 'Not saved yet. Check your internet connection, then press “Save”.'; });
  const fields = Object.entries(SETTINGS).map(([name, options]) => [name, createField(name, { ...options, onchange }, settings[name])]);
  const words = `Would you like to write something for the CNPS Marin newsletter? You can write it or paste it here:\n\n${writersPage}\n\nThere is no password. Your words are saved as you write, and nothing goes in the newsletter until I have read it.\n\nIf you would rather email it to me, please do.`;
  const copyAddress = async () => {
    await navigator.clipboard.writeText(writersPage);
    copied.textContent = 'The address is copied.';
  };
  const close = async () => {
    await call('POST', '/api/sign-out');
    showSignIn();
  };
  present(
    bar,
    heading('Settings'),
    make('section', { className: 'others narrow' },
      make('h2', {}, 'What writers see on their page'),
      make('div', { className: 'form-part' }, fields.map(([, { element }]) => element)),
      row(button('Save', save, 'primary large')),
      saved),
    createPart('Look of the newsletter',
      paragraph('Choose the color of the bars and the size of the words and titles.'),
      row(link('Change the look', '#look'))),
    createPart('The writers’ page',
      paragraph('Anyone can write an article for you here. They need no password.'),
      make('p', { className: 'address' }, make('a', { href: writersPage }, writersPage.replace(/^https?:\/\//, ''))),
      row(
        button('Copy the address', copyAddress),
        link('Email it to someone', `mailto:?subject=${encodeURIComponent('Writing for the newsletter')}&body=${encodeURIComponent(words)}`),
        link('Print instructions for writers', '/instructions')),
      copied),
    createPart('Keep a copy of everything',
      paragraph('This puts all newsletters, articles and photos into one file on this computer. Do it now and then, for example after each newsletter.'),
      // Whatever was typed in a newsletter just before has to be in the copy.
      row(button('Save a copy of everything', tellIn(progress, (tell) => closed.then(() => saveEverything(tell))))),
      progress,
      paragraph('If something is lost one day, it can be brought back from such a file. Whatever is still here stays as it is.'),
      createReturn()),
    createPart('Is this a shared computer?',
      paragraph('After this, the password is needed to open the editor’s page here.'),
      row(button('Close the editor’s page on this computer', close))));
  watchBar(bar, bar);
}

async function openNewest() {
  const { issues } = await call('GET', '/api/editor');
  const current = findCurrent(issues);
  return goTo(current ? `#${current.id}` : issues.length ? '#all' : '#start', { replaces: true });
}

const SCREENS = { '': openNewest, all: showAll, start: showStart, settings: showSettings, look: showLook };

const explainFailure = (error) =>
  error.status === 404
    ? ['This newsletter could not be found.', link('See all newsletters', '#all', 'primary')]
    : ['The page could not be loaded. Check your internet connection.', button('Try again', route, 'primary')];

async function closeDesk(options) {
  const closing = desk;
  desk = null;
  if (!closing) return;
  closed = closing.close(options);
  await Promise.race([closed, pause(CLOSING_MS)]);
}

const onSignedOut = () => {
  closeDesk({ isSignedOut: true });
  showSignIn();
};

// Every change of address starts a visit. Whatever an earlier one is still waiting for is then no longer shown.
async function route() {
  const thisVisit = (visit += 1);
  const isCurrent = () => thisVisit === visit;
  const present = (...content) => {
    if (isCurrent()) showScreen(...content);
    return isCurrent();
  };
  const [name, view, id] = location.hash.slice(1).split('/');
  const news = notice;
  notice = [];
  try {
    if (desk?.issueId !== name) await closeDesk();
    if (!isCurrent()) return;
    if (name in SCREENS) {
      await SCREENS[name](present, news);
      return;
    }
    const opened = desk || (await openDesk(name, { present, goTo, onSignedOut }));
    if (!isCurrent()) return;
    desk = opened;
    lastOpened = name;
    await desk.open(view, id, news);
  } catch (error) {
    if (!isCurrent()) return;
    console.error(error);
    await closeDesk({ isSignedOut: true });
    if (error.reason === 'sign-in' || error.reason === 'no-password-set') {
      showSignIn(present);
      return;
    }
    const [text, action] = explainFailure(error);
    present(heading('Something went wrong'), paragraph(text), row(action));
  }
}

forgiveSlips();
window.addEventListener('hashchange', route);
route();
