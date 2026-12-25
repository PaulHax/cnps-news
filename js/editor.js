import { call, createId } from './api.js';
import { saveEverything } from './backup.js';
import { bringBack, describeAmount, findMissing, readCopy } from './bring-back.js';
import { nameOf, writerOf } from './checks.js';
import { formatDate, formatDay } from './dates.js';
import { openDesk } from './desk.js';
import { byId, make } from './dom.js';
import { createFilePicker } from './file-picker.js';
import { readOldNewsletters } from './old-newsletters.js';
import { button, createPresenter, formatMoment, heading, link, paragraph, row, strong } from './parts.js';
import { arrange } from './pieces.js';
import { forgiveSlips } from './slips.js';
import { splitPaste } from './split-paste.js';
import { listNames, plural, quote } from './text.js';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SETTINGS = {
  helpName: { label: 'Who writers can ask for help', hint: 'A name, such as Pat Jones' },
  helpPhone: { label: 'Phone number', type: 'tel' },
  helpEmail: { label: 'Email', type: 'email' },
  deadline: { label: 'When articles are due', hint: 'For example: Articles for the January newsletter are due by December 20.' },
};

const LONGEST_LIST = 12;

// Leaving a newsletter waits this long for its last words to be saved. After that, saving goes on by itself.
const CLOSING_MS = 2000;

const showScreen = createPresenter(byId('screen'));
const writersPage = `${location.origin}/article`;
let desk = null;
let visit = 0;
let notice = [];

const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });

function goTo(hash, { replaces = false, notice: next = [] } = {}) {
  notice = next;
  history[replaces || hash === location.hash ? 'replaceState' : 'pushState'](null, '', hash);
  return route();
}

const isKept = ({ removedAt }) => !removedAt;

const byNewest = (a, b) => b.createdAt - a.createdAt;

const createNotice = (content) => content.length > 0 && make('div', { className: 'panel is-important', role: 'status' }, ...content);

const createField = (name, { label, hint, ...properties }, value = '') => {
  const id = `field-${name}`;
  const input = make('input', { id, name, value, maxLength: 200, 'aria-describedby': hint && `${id}-hint`, ...properties });
  const element = make('div', { className: 'field' },
    make('label', { className: 'label', htmlFor: id }, label),
    hint && make('span', { className: 'hint', id: `${id}-hint` }, hint),
    input);
  return { element, input };
};

function showSignIn(present = showScreen) {
  const password = make('input', { id: 'password', type: 'password', autocomplete: 'current-password' });
  const message = make('p', { className: 'message error', role: 'alert' });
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
      route();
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
    paragraph('This computer will remember you.'),
    make('section', { className: 'aside' }, paragraph('Did you come to write an article?'), link('Go to the writers’ page', '/article')));
  password.focus();
}

const describeIssue = ({ sentAt, savedAt }) =>
  sentAt ? `Went out on ${formatDay(sentAt)}` : `Being put together. Last changed ${formatMoment(savedAt)}`;

const createCard = (name, text, ...actions) =>
  make('li', { className: 'card' }, make('div', {}, strong(name || 'Newsletter without a name'), text && make('p', { className: 'status' }, text)), row(...actions));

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
  return old.length > 0 && createPart('Made on the old page, on this computer',
    createCards(old.map((newsletter) => createCard(newsletter.name, '', button('Bring it here', createBringing(newsletter))))));
};

async function showAll(present, news) {
  const { issues } = await call('GET', '/api/editor');
  const kept = issues.filter(isKept).sort(byNewest);
  const removed = issues.filter((issue) => !isKept(issue)).sort(byNewest);
  const putBack = async (id) => {
    await call('PATCH', `/api/issues/${id}`, { removed: false });
    goTo('#all');
  };
  present(
    heading('All newsletters'),
    createNotice(news),
    row(link('Start the next newsletter', '#start', 'primary large'), link('Settings', '#settings')),
    createCards(kept.map((issue) => createCard(issue.title, describeIssue(issue), link('Open', `#${issue.id}`)))),
    createOldList(issues),
    removed.length > 0 && createPart('Removed newsletters',
      createCards(removed.map(({ id, title }) => createCard(title, '', button('Put it back', () => putBack(id)))))));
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
    const bring = async () => {
      await bringBack(await findMissing(copy), copy, (text) => { progress.textContent = text; });
      const isOne = lost.articles.length + lost.issues.length + lost.photos.length === 1;
      found.replaceChildren(make('p', { className: 'message', role: 'status' }, `${listNames(amount)} ${isOne ? 'is' : 'are'} back. Nothing else was changed.`));
    };
    found.replaceChildren(
      make('ul', { className: 'plain-list' }, describeLost(lost).map((text) => make('li', {}, text))),
      row(button('Bring all of this back', bring, 'primary')),
      progress);
    return `${saved} This is in it, but no longer here:`;
  };
  return [createFilePicker(read, { text: 'Bring back from a saved copy', accept: '.html,.htm' }), found];
}

async function showSettings(present) {
  const { settings } = await call('GET', '/api/editor');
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
    heading('Settings'),
    row(link('All newsletters', '#all')),
    make('section', { className: 'others narrow' },
      make('h2', {}, 'What writers see on their page'),
      make('div', { className: 'form-part' }, fields.map(([, { element }]) => element)),
      row(button('Save', save, 'primary large')),
      saved),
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
      row(button('Save a copy of everything', () => saveEverything((text) => { progress.textContent = text; }))),
      progress,
      paragraph('If something is lost one day, it can be brought back from such a file. Whatever is still here stays as it is.'),
      ...createReturn()),
    createPart('Is this a shared computer?',
      paragraph('After this, the password is needed to open the editor’s page here.'),
      row(button('Close the editor’s page on this computer', close))));
}

async function openNewest() {
  const { issues } = await call('GET', '/api/editor');
  const [newest] = issues.filter((issue) => isKept(issue) && !issue.sentAt).sort(byNewest);
  goTo(newest ? `#${newest.id}` : issues.length ? '#all' : '#start', { replaces: true });
}

const SCREENS = { '': openNewest, all: showAll, start: showStart, settings: showSettings };

const explainFailure = (error) =>
  error.status === 404
    ? ['This newsletter could not be found.', link('See all newsletters', '#all', 'primary')]
    : ['The page could not be loaded. Check your internet connection.', button('Try again', route, 'primary')];

async function closeDesk(options) {
  const closing = desk;
  desk = null;
  if (closing) await Promise.race([closing.close(options), pause(CLOSING_MS)]);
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
    await desk.open(view, id, news);
  } catch (error) {
    if (!isCurrent()) return;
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
