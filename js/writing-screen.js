import { photoFields } from '../shared/fields.js';
import { call } from './api.js';
import { articleStore, createAutosave } from './autosave.js';
import { findProblems } from './checks.js';
import { createClashPanel } from './clash.js';
import { showCopies } from './copies.js';
import { make, setText, show } from './dom.js';
import { createMailPanel, linkTo } from './mail.js';
import {
  afterPause, button, createKindChoice, describeSaving, formatMoment, heading, isSmallScreen, paragraph, part, row, strong, thisDevice, watchBar,
} from './parts.js';
import { createPhotoList } from './photo-list.js';
import { createPieceForm } from './piece-form.js';
import { articleHTML, countBlocks } from './pieces.js';
import { createPreview } from './preview-frame.js';
import { setPaper } from './print.js';

const PHONE_CHECK_MS = 3000;
// On small screens a longer preview shows only its beginning, because the button for sending comes after it.
const LONG_PREVIEW_PX = 700;
const EXAMPLE = { title: 'Your title', body: '<p>Your words will appear here as you write.</p>' };

export const BLANK = {
  kind: 'article', title: '', subtitle: '', when: '', where: '', leader: '', signUp: '', readMore: '',
  author: '', contact: '', note: '', answer: '', body: '', photos: [], status: 'writing', question: '', askedAt: 0,
};

const isPhone = () => matchMedia('(pointer: coarse) and (max-width: 700px)').matches;

export const createLinkMail = (article) =>
  createMailPanel({
    contact: article.contact,
    subject: `My newsletter article: ${article.title.trim() || 'not finished'}`,
    words: `Open this link to carry on with my article:\n\n${linkTo(article)}\n\nAnyone who has this link can change the article, so I keep it to myself.`,
  });

const findMissing = ({ kind, title, when, body, author, contact, photos }) =>
  [
    !title.trim() && { name: 'title', text: 'Please give it a title.' },
    kind === 'event' && !when.trim() && { name: 'when', text: 'Please say when it is.' },
    kind === 'article' && !body && !photos.length && { name: 'body', text: 'Please add your article here.' },
    !author.trim() && { name: 'author', text: 'Please add your name.' },
    !contact.trim() && { name: 'contact', text: 'Please add an email or a phone number, so the editor can reach you.' },
  ].filter(Boolean);

// The same things the editor would have to ask about, while the one who knows the answers is still here.
const findDoubts = (article) => findProblems({ items: [{ id: '' }] }, [{ ...article, id: '' }]).map(({ text }) => text);

const createList = (texts) => make('ul', { className: 'plain-list' }, texts.map((text) => make('li', {}, text)));

// Netlify emails this to the editor. The article is on the editor's page either way, so a problem here is not the writer's concern.
const tellEditor = ({ title, author }) =>
  fetch('/', {
    method: 'POST',
    keepalive: true,
    body: new URLSearchParams({ 'form-name': 'article', subject: `Newsletter article: ${title}`, title, author, website: '' }),
  }).catch(() => {});

// Lets the phone in someone's hand add photos to the article open on this computer.
async function fillPhonePanel(panel, article) {
  const { default: createCode } = await import('./vendor/qrcode.js');
  const code = createCode(0, 'M');
  code.addData(`${linkTo(article)}/photos`);
  code.make();
  const picture = make('div', { className: 'phone-code', role: 'img', 'aria-label': 'Square code for your phone' });
  picture.innerHTML = code.createSvgTag({ cellSize: 6, margin: 12, scalable: true });
  panel.replaceChildren(picture, make('div', {},
    paragraph(strong('To add photos that are on your phone:')),
    make('ol', {},
      make('li', {}, 'Open the camera on your phone.'),
      make('li', {}, 'Point it at this square, as if to take a picture.'),
      make('li', {}, 'Tap the link that appears on the phone.')),
    paragraph('The photos will appear here by themselves.'),
    button('Close', () => show(panel, false))));
}

function describeProgress({ status, sentAt, keptAt, savedAt }, newsletter, deadline) {
  if (keptAt && keptAt === savedAt) return paragraph('The editor decided to use the version from before your last changes. What you wrote then is still here: press “Go back to an earlier version” below.');
  if (newsletter) return paragraph(`This is going in ${newsletter.title || 'the newsletter'}. You can still change it. The editor looks at every change before it is used.`);
  if (status === 'sent') return paragraph(`You sent this ${formatMoment(sentAt)}. You can still change it, and the editor will see your changes.`);
  return deadline;
}

const describeState = (state, record) =>
  [describeSaving(state, record), state === 'saved' && (record.status === 'sent' ? 'The editor has it.' : 'Not sent yet.')].filter(Boolean).join(' ');

// The part of the screen that shows how the article will look, and leads to whatever is pressed in it.
function createPreviewPart(onPress) {
  const frame = make('iframe', { title: 'How your article will look' });
  const holder = make('div', { className: 'preview-window' }, frame);
  let isWhole = false;
  let height = 0;
  const update = () => {
    const isLong = isSmallScreen() && height > LONG_PREVIEW_PX;
    holder.classList.toggle('is-cut', isLong && !isWhole);
    setText(toggle, isWhole ? 'Show less of it' : 'Show all of it');
    show(toggle, isLong);
  };
  const toggle = button('', () => {
    isWhole = !isWhole;
    update();
    if (!isWhole) element.scrollIntoView({ block: 'nearest' });
  });
  const element = make('section', { className: 'preview', 'aria-labelledby': 'preview-heading' },
    make('h2', { id: 'preview-heading' }, 'How it will look'),
    make('p', { className: 'hint' }, 'To change something, press on it.'),
    holder,
    toggle);
  update();
  return {
    element,
    // The frame only has a page of its own once it is on the screen.
    start: () => createPreview(frame, {
      onPress,
      grows: isSmallScreen,
      onHeight(next) {
        height = next;
        update();
      },
    }),
  };
}

// The screen where an article is written. Answers with what has to be done when it is left.
export function showWriting(article, { present, isOpen, backup, newsletter, deadline, listLink, onSent, onSaved, onPublished, onRemoved, onQuestion }) {
  const isSent = article.status === 'sent';
  const isNew = !article.id;
  const finishText = isSent ? 'Save my changes' : 'Save and finish later';
  const status = make('p', { className: 'save-state', role: 'status' }, describeState(isNew ? 'empty' : 'saved', article));
  const phonePanel = make('div', { className: 'panel phone', hidden: true });
  const copiesPanel = make('div', { className: 'panel', hidden: true });
  const linkPanel = make('div', { hidden: true });
  const problems = make('div', { className: 'panel is-important', role: 'alert', hidden: true });
  const previewPart = createPreviewPart((el) => { if (!form.goTo(el)) form.focus('title'); });
  let autosave = null;
  let preview = null;
  let doubtsSeen = [];

  const current = () => ({ ...BLANK, ...form.read(), photos: form.photos() });

  const toHTML = () => {
    const shown = current();
    const isEmpty = !shown.body && !shown.photos.length && !['title', 'when', 'where'].some((name) => shown[name].trim());
    return articleHTML(isEmpty ? { ...BLANK, ...EXAMPLE } : shown);
  };

  const refreshPreview = () => { if (isOpen()) preview?.show(toHTML()); };
  const refreshLater = afterPause(refreshPreview);

  const onChange = () => {
    if (!autosave) return;
    autosave.touch();
    refreshLater();
  };

  const form = createPieceForm({
    article,
    extraFields: ['author', 'contact', 'note', ...(article.question ? ['answer'] : [])],
    labels: { note: 'Anything the editor should know?' },
    ensureCreated: () => autosave.ensureCreated(),
    onArticle: (next) => autosave.accept(next),
    onChange,
  });

  const showProblem = (...content) => {
    problems.replaceChildren(...content);
    show(problems, content.length > 0);
    if (content.length) problems.scrollIntoView({ block: 'nearest' });
  };

  const showMissing = (missing) => {
    form.showProblems(missing);
    showProblem(
      paragraph(strong(missing.length === 1 ? 'One thing is still missing, so it was not sent yet.' : 'Some things are still missing, so it was not sent yet.')),
      make('div', { className: 'buttons is-column' }, missing.map(({ name, text }) => button(text, () => form.focus(name)))));
  };

  const showDoubts = (doubts) => showProblem(
    paragraph(strong('It was not sent yet. Please look at this once more:')),
    createList(doubts),
    paragraph('If it is as you want it, press “Send to the editor” again.'));

  const clash = createClashPanel({ readMine: current, getAutosave: () => autosave });

  autosave = createAutosave({
    record: article,
    readFields: form.read,
    isEmpty: (fields) => Object.entries(fields).every(([name, value]) => name === 'kind' || value === article[name]),
    onState(state) {
      setText(status, describeState(state, autosave.getRecord()));
      status.dataset.state = state;
    },
    onRecord(next, names) {
      form.fill(next, names);
      if (!isOpen()) return;
      if (location.hash !== `#${next.id}`) history.replaceState(null, '', `#${next.id}`);
      show(others, true);
      if (names.length) refreshPreview();
      if (next.askedAt !== article.askedAt) onQuestion();
    },
    onRefused({ reason, data }) {
      if (reason === 'published') onPublished(data.article, data.newsletter);
      else if (reason === 'changed-elsewhere') clash.ask(data.article, data.fields);
      else if (reason === 'too-long') showProblem(paragraph('This text is too long to be saved. Make it shorter, or send it to the editor by email.'));
      else if (reason === 'too-many-today') showProblem(paragraph('No more articles can be started today. Copy your words somewhere safe, and try again tomorrow.'));
      else showProblem(paragraph('Your words could not be saved. Copy them somewhere safe, then open this page again.'));
    },
  });

  // Photos take longest, and leaving while one is on its way would lose it.
  const waitForPhotos = async () => {
    if (form.photoList.isAdding()) showProblem(paragraph('Your photos are still on their way. One moment…'));
    const failures = await form.photoList.whenAdded();
    showProblem();
    if (failures.length) showProblem(paragraph(strong('A photo is missing.')), ...failures.map((text) => paragraph(text)), paragraph('Add it again, or go on without it.'));
    return !failures.length;
  };

  const saveFirst = async () => {
    if (!(await waitForPhotos())) return false;
    if (await autosave.save()) return true;
    if (clash.element.hidden && problems.hidden) showProblem(paragraph(strong('The internet connection has a problem.')), paragraph(`Nothing is lost. Your words are safe on ${thisDevice()}. Try again in a minute.`));
    return false;
  };

  const sendNow = async () => {
    if (!(await saveFirst())) return;
    const sent = await call('POST', `/api/articles/${autosave.getRecord().id}/send`, {}).catch(() => null);
    if (!sent) return void showProblem(paragraph(strong('Your article was not sent.')), paragraph('Nothing is lost. Check your internet connection, then press “Send to the editor” again.'));
    tellEditor(sent.article);
    onSent(sent.article);
  };

  const send = async () => {
    const written = current();
    const missing = findMissing(written);
    if (missing.length) return showMissing(missing);
    form.showProblems([]);
    const doubts = findDoubts(written);
    const isSeen = doubts.every((text) => doubtsSeen.includes(text));
    doubtsSeen = doubts;
    if (!isSeen) return showDoubts(doubts);
    setText(sendButton, 'Sending…');
    await sendNow();
    return setText(sendButton, 'Send to the editor');
  };

  const finish = async () => {
    if (!autosave.getRecord().id && !autosave.hasChanges() && !form.photoList.isAdding()) return showProblem(paragraph('There is nothing to save yet.'));
    if (await saveFirst()) onSaved(autosave.getRecord());
    return undefined;
  };

  const openPhonePanel = async () => {
    const created = await autosave.ensureCreated();
    if (!created) throw new Error('The article these photos belong to is not saved.');
    await fillPhonePanel(phonePanel, created);
    show(phonePanel, true);
    phonePanel.scrollIntoView({ block: 'nearest' });
  };

  const openLinkPanel = async () => {
    if (!(await saveFirst())) return;
    linkPanel.replaceChildren(createLinkMail(autosave.getRecord()));
    show(linkPanel, true);
    linkPanel.scrollIntoView({ block: 'nearest' });
  };

  const openCopies = async () => {
    if (await saveFirst()) await showCopies(copiesPanel, autosave.getRecord(), { store: articleStore, saveFirst, onRestore: (next) => autosave.replace(next) });
  };

  const remove = async () => {
    if (!(await saveFirst())) return;
    await call('PUT', `/api/articles/${autosave.getRecord().id}/removed`, { removed: true });
    onRemoved();
  };

  const sendButton = button('Send to the editor', send, 'primary large');

  if (!isPhone()) form.photoList.picker.append(button('Add photos from my phone', openPhonePanel));
  form.photoList.element.append(phonePanel);

  const others = make('section', { className: 'others', hidden: isNew },
    make('h2', {}, 'Other things you can do'),
    make('div', { className: 'buttons is-column' },
      button('Email me a link, to carry on from another computer', openLinkPanel),
      linkPanel,
      button('Go back to an earlier version', openCopies),
      copiesPanel,
      button('Remove this article', remove)));

  const question = article.question && make('div', { className: isSent ? 'panel' : 'panel is-important' },
    make('h2', {}, 'A question from the editor'),
    make('p', { className: 'question' }, article.question),
    form.fieldElement('answer'),
    !isSent && paragraph('You can change your article as well. Then press “Send to the editor” at the end.'));

  const bar = make('div', { className: 'bar' }, listLink, status, button(finishText, finish));
  watchBar(bar, status);
  present(
    bar,
    make('div', { className: 'layout' },
      make('div', { className: 'form' },
        heading(isSent ? article.title.trim() || 'Your article' : isNew ? 'Send an article' : 'Your article'),
        describeProgress(article, newsletter, deadline),
        question,
        clash.element,
        part(1, 'Your words', createKindChoice('What are you sending?', article.kind, form.setKind), form.main),
        part(2, 'Photos (optional)',
          paragraph('Please use photos you took yourself, or have permission to use.'),
          form.photoList.element),
        part(3, 'About you', form.extra)),
      previewPart.element,
      make('div', { className: 'finish' },
        part(4, 'Check and send',
          paragraph('Read it through once more. Is it as you want it?'),
          problems,
          row(isSent ? button(finishText, finish, 'primary large') : sendButton, !isSent && button(finishText, finish))),
        others)));
  preview = previewPart.start();
  setPaper(toHTML);
  if (backup) {
    form.restore(backup.fields);
    autosave.resume(backup);
  }
  refreshPreview();

  const phoneCheck = setInterval(() => {
    if (!phonePanel.hidden && document.visibilityState === 'visible') autosave.refresh();
  }, PHONE_CHECK_MS);
  return {
    autosave,
    leave() {
      clearInterval(phoneCheck);
      return autosave.stop();
    },
  };
}

// The smaller screen that opens on a phone, for adding its photos to an article that is being written on a computer.
export function showPhonePhotos(article, { present, onPublished }) {
  const status = make('p', { className: 'save-state', role: 'status' });
  const problem = make('p', { className: 'message error', role: 'alert' });
  let autosave = null;
  const photoList = createPhotoList({
    store: articleStore,
    ensureCreated: () => autosave.getRecord(),
    countParagraphs: () => countBlocks(article.body),
    onArticle: (next) => autosave.accept(next),
    onChange: () => autosave.touch(),
  });
  photoList.show(article.photos);
  autosave = createAutosave({
    record: article,
    readFields: () => photoFields(photoList.read()),
    onState: (state) => setText(status, describeSaving(state, autosave.getRecord())),
    onRecord: (next, names) => photoList.show(next.photos, names),
    onRefused({ reason, data }) {
      if (reason === 'published') return onPublished(data.article, data.newsletter);
      // The same caption was changed on the computer meanwhile, and that one stays.
      if (reason === 'changed-elsewhere') return autosave.takeTheirs(data.article, data.fields);
      return setText(problem, 'This could not be saved. Open this page again.');
    },
  });
  present(
    heading('Add photos'),
    make('p', { className: 'lead' }, `These go with ${article.title.trim() ? `“${article.title.trim()}”` : 'your article'}.`),
    photoList.element,
    problem,
    status,
    paragraph('They also appear on your computer. When you have finished, you can close this page.'));
  return { autosave, leave: autosave.stop };
}
