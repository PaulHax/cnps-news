import { isSame, photoFields } from '../shared/fields.js';
import { call, isWorthRetrying } from './api.js';
import { articleStore, createAutosave } from './autosave.js';
import { findProblems } from './checks.js';
import { createClashPanel } from './clash.js';
import { showCopies } from './copies.js';
import { isTyping, make, setText, show } from './dom.js';
import { createMailPanel, linkTo } from './mail.js';
import {
  afterPause, button, describeSaving, formatMoment, heading, isSmallScreen, keepInPlace, openPanel, paragraph, part, plainList, row, strong,
  thisDevice, watchBar,
} from './parts.js';
import { createPhotoList } from './photo-list.js';
import { createPieceForm } from './piece-form.js';
import { articleHTML, blocksOf } from './pieces.js';
import { createPreview } from './preview-frame.js';
import { setPaper } from './print.js';

// The photos from a phone are waited for eagerly at first, and patiently when the panel for them has been forgotten.
const PHONE_CHECK_MS = 3000;
const PHONE_EAGER_MS = 10 * 60_000;
const PHONE_PATIENT_MS = 30_000;
// On small screens a longer preview shows only its beginning, because the button for sending comes after it.
const LONG_PREVIEW_PX = 700;
const EXAMPLE = { title: 'Your title', body: '<p>Your words will appear here as you write.</p>' };

export const BLANK = {
  kind: 'article', title: '', subtitle: '', when: '', where: '', leader: '', signUp: '', readMore: '',
  author: '', contact: '', note: '', answer: '', body: '', photos: [], status: 'writing', question: '', askedAt: 0, version: 0,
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

const isUnanswered = ({ question, answer }) => Boolean(question) && !answer.trim();

// The same things the editor would have to ask about, while the one who knows the answers is still here.
const findDoubts = (article) => [
  ...(isUnanswered(article) ? [{ text: 'The editor asked you a question, and it has no answer yet.' }] : []),
  ...findProblems({ items: [{ id: '' }] }, [{ ...article, id: '', question: '' }]),
];

// Netlify emails this to the editor. The article is on the editor's page either way, so a problem here is not the writer's concern.
const tellEditor = ({ title, author }) =>
  fetch('/article.html', {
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

const describeProgressIn = (record) => {
  if (record.status === 'sent') return 'The editor has it.';
  return isUnanswered(record) ? 'The editor has a question for you, at the top of this page.' : 'Not sent yet.';
};

const describeState = (state, record) => [describeSaving(state, record), state === 'saved' && describeProgressIn(record)].filter(Boolean).join(' ');

// What was asked and answered before stays in view, because a new question is often about the old answer.
const createQuestion = ({ question, answered = [], status }, answerField) =>
  question && make('div', { className: status === 'sent' ? 'panel' : 'panel is-important' },
    make('h2', {}, 'A question from the editor'),
    make('p', { className: 'question' }, question),
    answerField,
    status !== 'sent' && paragraph('You can change your article as well. Then press “Send to the editor” at the end.'),
    answered.length > 0 && paragraph(strong('What you answered before:')),
    answered.flatMap((earlier) => [make('p', { className: 'quoted' }, earlier.question), make('p', { className: 'quoted' }, earlier.answer)]));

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
export function showWriting(article, {
  present, isOpen, kept, newsletter, deadline, look, listLink, onSent, onSaved, onPublished, onRemoved, createRestart,
}) {
  const isNew = !article.version;
  const status = make('p', { className: 'save-state', role: 'status' }, describeState(isNew ? 'empty' : 'saved', article));
  const phonePanel = make('div', { className: 'panel phone', hidden: true });
  const copiesPanel = make('div', { className: 'panel', hidden: true });
  const linkPanel = make('div', { hidden: true });
  const problems = make('div', { className: 'panel is-important', role: 'alert', hidden: true });
  const top = make('div', { className: 'form-top' });
  const finishInBar = make('div');
  const finishAtEnd = make('div', { className: 'buttons' });
  const previewPart = createPreviewPart((el) => { if (!form.goTo({ el })) form.focus('title'); });
  let autosave = null;
  let preview = null;
  let drawn = article;
  let goingIn = newsletter;
  let doubtsSeen = [];
  let phoneOpenedAt = 0;
  let phoneCheckedAt = 0;

  const current = () => ({ ...BLANK, question: drawn.question, ...form.read(), photos: form.photos() });

  const toHTML = () => {
    const shown = current();
    const isEmpty = !shown.body && !shown.photos.length && !['title', 'when', 'where'].some((name) => shown[name].trim());
    return articleHTML(isEmpty ? { ...BLANK, ...EXAMPLE } : shown, { look });
  };

  const refreshPreview = () => { if (isOpen()) preview?.show(toHTML()); };

  const refreshLater = afterPause(() => {
    refreshPreview();
    refreshObstacles();
  });

  // An article has its address from the first word on, so that opening the page again leads back to it.
  const claimAddress = () => {
    if (isOpen() && location.hash !== `#${article.id}`) history.replaceState(null, '', `#${article.id}`);
  };

  const onChange = () => {
    if (!autosave) return;
    claimAddress();
    autosave.touch();
    refreshLater();
  };

  const form = createPieceForm({
    article,
    kindQuestion: 'What are you sending?',
    extraFields: ['author', 'contact', 'note'],
    otherFields: ['answer'],
    labels: { note: 'Anything the editor should know?' },
    ensureCreated: () => autosave.ensureCreated(),
    onArticle: (next) => autosave.accept(next),
    onChange,
    onRefused: (error) => autosave.refuse(error),
  });

  const fillProblems = (...content) => {
    problems.replaceChildren(...content);
    show(problems, content.length > 0);
  };

  // What kept the article from being sent, as { found, find, describe }.
  let obstacles = null;
  // Whether the problem that is shown keeps the last words from being saved.
  let isRefused = false;

  // Saving is tried again and again, and a problem that is there already must not pull the page to it every time.
  const showProblem = (...content) => {
    obstacles = null;
    isRefused = false;
    if (!problems.hidden && content.map((el) => el.textContent).join('') === problems.textContent) return;
    fillProblems(...content);
    if (content.length && !isTyping()) problems.scrollIntoView({ block: 'nearest' });
  };

  const describeMissing = (missing) => (missing.length ? [
    paragraph(strong(missing.length === 1 ? 'One thing is still missing, so it was not sent yet.' : 'Some things are still missing, so it was not sent yet.')),
    make('div', { className: 'buttons is-column' }, missing.map(({ name, text }) => button(text, () => form.focus(name)))),
  ] : [paragraph(strong('Nothing is missing any more. Press “Send to the editor” again.'))]);

  const describeDoubts = (doubts) => (doubts.length ? [
    paragraph(strong('It was not sent yet. Please look at this once more:')),
    plainList(doubts.map(({ text }) => text)),
    paragraph('If it is as you want it, press “Send to the editor” again.'),
  ] : [paragraph(strong('That is put right. Press “Send to the editor” again.'))]);

  const showObstacles = (found, find, describe) => {
    showProblem(...describe(found));
    obstacles = { found, find, describe };
  };

  // What has been put right is no longer asked for.
  function refreshObstacles() {
    if (!obstacles) return;
    const { found, find, describe } = obstacles;
    const now = find(current());
    const isLeft = ({ text }) => now.some((other) => other.text === text);
    const left = found.filter(isLeft);
    if (left.length === found.length) return;
    found.filter((obstacle) => !isLeft(obstacle)).map(({ name, at }) => name || at?.field).filter(Boolean).forEach((name) => form.clearProblem(name));
    obstacles = { found: left, find, describe };
    fillProblems(...(left.length || !now.length ? describe(left) : []));
  }

  const clash = createClashPanel({ readMine: current, getAutosave: () => autosave });

  const endWith = (published, issue) => {
    autosave.abandon();
    onPublished(published, issue);
  };

  const describeRefusal = ({ reason, data }) => {
    if (reason === 'not-found') {
      return [
        paragraph(strong('The editor has deleted this article, so your words can no longer be saved in it.')),
        paragraph('They are still on this page.'),
        row(createRestart('Start a new article with them', current, { className: 'primary', onDone: autosave.discard })),
      ];
    }
    if (reason === 'too-long' && data.field?.startsWith('caption')) return [paragraph('The caption of a photo is too long to be saved. Make it shorter.')];
    if (reason === 'too-long') return [paragraph('This text is too long to be saved. Make it shorter, or send it to the editor by email.')];
    if (reason === 'too-many-today') return [paragraph('No more articles can be started today. Copy your words somewhere safe, and try again tomorrow.')];
    return [paragraph('Your words could not be saved. Copy them somewhere safe, then open this page again.')];
  };

  const onRefused = (error) => {
    const { reason, data } = error;
    if (reason === 'published') return endWith(data.article, data.newsletter);
    if (reason === 'changed-elsewhere') {
      setText(status, 'Not saved yet. Please answer the question at the top of this page.');
      return clash.ask(data.article, data.fields);
    }
    setText(status, 'Not saved yet. Please read the message at the end of this page.');
    showProblem(...describeRefusal(error));
    isRefused = true;
    return undefined;
  };

  autosave = createAutosave({
    record: article,
    readFields: form.read,
    isEmpty: (fields) => Object.entries(fields).every(([name, value]) => name === 'kind' || value === article[name]),
    onState(state) {
      setText(status, describeState(state, autosave.getRecord()));
      status.dataset.state = state;
      if (state === 'saved' && isRefused) showProblem();
    },
    onRecord(next, names) {
      const photosBefore = form.photos();
      form.fill(next, names);
      if (!isOpen()) return;
      claimAddress();
      show(others, true);
      if (names.length) refreshPreview();
      // One that was added on a phone is new to all fields.
      else if (!isSame(form.photos(), photosBefore)) refreshLater();
      if (['status', 'askedAt', 'keptAt'].some((name) => next[name] !== drawn[name])) keepInPlace(() => drawProgress(next));
    },
    // The editor can take the article into a newsletter, or send that out, while the page is open.
    onRefreshed({ newsletter: found, ...next }) {
      if (!isOpen() || autosave.hasChanges()) return;
      if (found?.sentAt) return endWith(next, found);
      if (isSame(found, goingIn)) return;
      goingIn = found;
      keepInPlace(() => drawProgress(next));
    },
    onRefused,
  });

  // Photos take longest, and leaving while one is on its way would lose it.
  const waitForPhotos = async (say) => {
    const isWaiting = form.photoList.isAdding();
    if (isWaiting) say('Your photos are still on their way. One moment…');
    const failures = await form.photoList.whenAdded();
    if (isWaiting) say('');
    if (failures.length) showProblem(paragraph(strong('A photo is missing.')), ...failures.map((text) => paragraph(text)), paragraph('Add it again, or go on without it.'));
    return !failures.length;
  };

  const saveFirst = async (say) => {
    showProblem();
    if (!(await waitForPhotos(say))) return false;
    if (await autosave.save()) return true;
    if (!clash.element.hidden) {
      clash.element.scrollIntoView({ block: 'nearest' });
    } else if (problems.hidden) {
      const isKept = status.dataset.state !== 'unsafe';
      showProblem(
        paragraph(strong('The internet connection has a problem.')),
        paragraph(isKept ? `Nothing is lost. Your words are safe on ${thisDevice()}. Try again in a minute.` : 'Keep this page open, and try again in a minute.'));
    }
    return false;
  };

  const sendNow = async (say) => {
    if (!(await saveFirst(say))) return;
    try {
      const { article: sent } = await call('POST', `/api/articles/${article.id}/send`, {});
      tellEditor(sent);
      onSent(sent);
    } catch (error) {
      if (!isWorthRetrying(error)) onRefused(error);
      else showProblem(paragraph(strong('Your article was not sent.')), paragraph('Nothing is lost. Check your internet connection, then press “Send to the editor” again.'));
    }
  };

  const send = async (event, say) => {
    const written = current();
    const missing = findMissing(written);
    form.showProblems(missing);
    if (missing.length) return showObstacles(missing, findMissing, describeMissing);
    const doubts = findDoubts(written);
    const isSeen = doubts.every(({ text }) => doubtsSeen.includes(text));
    doubtsSeen = doubts.map(({ text }) => text);
    if (!isSeen) return showObstacles(doubts, findDoubts, describeDoubts);
    setText(sendButton, 'Sending…');
    await sendNow(say);
    return setText(sendButton, 'Send to the editor');
  };

  const finish = async (event, say) => {
    if (!autosave.getRecord().version && !autosave.hasChanges() && !form.photoList.isAdding()) return say('There is nothing to save yet.');
    if (await saveFirst(say)) onSaved(autosave.getRecord());
    return undefined;
  };

  const openPhonePanel = async () => {
    const created = await autosave.ensureCreated();
    if (!created) throw new Error('The article these photos belong to is not saved.');
    await fillPhonePanel(phonePanel, created);
    phoneOpenedAt = Date.now();
    openPanel(phonePanel);
  };

  const openLinkPanel = async (event, say) => {
    if (!(await saveFirst(say))) return;
    linkPanel.replaceChildren(createLinkMail(autosave.getRecord()));
    openPanel(linkPanel);
  };

  const openCopies = async (event, say) => {
    if (!(await saveFirst(say))) return;
    await showCopies(copiesPanel, autosave.getRecord(), { store: articleStore, saveFirst, onRestore: (next) => autosave.replace(next) });
  };

  const remove = async (event, say) => {
    if (!(await saveFirst(say))) return;
    await call('PUT', `/api/articles/${article.id}/removed`, { removed: true });
    onRemoved();
  };

  const sendButton = button('Send to the editor', send, 'primary large');

  // Everything that depends on how far the article has come. The editor can ask something while the writer is typing.
  function drawProgress(record) {
    const isSent = record.status === 'sent';
    const finishText = isSent ? 'Save my changes' : 'Save and finish later';
    drawn = record;
    top.replaceChildren(...[
      heading(isSent ? record.title.trim() || 'Your article' : isNew ? 'Send an article' : 'Your article'),
      describeProgress(record, goingIn, deadline),
      createQuestion(record, form.fieldElement('answer')),
    ].filter(Boolean));
    finishInBar.replaceChildren(button(finishText, finish));
    finishAtEnd.replaceChildren(...(isSent ? [button(finishText, finish, 'primary large')] : [sendButton, button(finishText, finish)]));
  }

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

  const bar = make('div', { className: 'bar' }, listLink, status, finishInBar);
  watchBar(bar, status);
  drawProgress(article);
  present(
    bar,
    make('div', { className: 'layout' },
      make('div', { className: 'form' },
        top,
        clash.element,
        part(1, 'Your words', form.kindChoice, form.main),
        part(2, 'Photos (optional)',
          paragraph('Please use photos you took yourself, or have permission to use.'),
          form.photoList.element),
        part(3, 'About you', form.extra)),
      previewPart.element,
      make('div', { className: 'finish' },
        part(4, 'Check and send',
          paragraph('Read it through once more. Is it as you want it?'),
          problems,
          finishAtEnd),
        others)));
  preview = previewPart.start();
  setPaper(toHTML);
  if (kept) {
    form.restore(kept.fields);
    autosave.resume(kept);
  }
  refreshPreview();

  const checkPhone = () => {
    const now = Date.now();
    const wait = now - phoneOpenedAt < PHONE_EAGER_MS ? 0 : PHONE_PATIENT_MS;
    if (phonePanel.hidden || document.visibilityState === 'hidden' || now - phoneCheckedAt < wait) return;
    phoneCheckedAt = now;
    autosave.refresh();
  };
  const phoneCheck = setInterval(checkPhone, PHONE_CHECK_MS);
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
    readBlocks: () => blocksOf((autosave?.getRecord() || article).body),
    onArticle: (next) => autosave.accept(next),
    onChange: () => autosave.touch(),
    onRefused: (error) => autosave.refuse(error),
  });
  const endWith = (published, newsletter) => {
    autosave.abandon();
    onPublished(published, newsletter);
  };
  photoList.show(article);
  autosave = createAutosave({
    record: article,
    readFields: () => photoFields(photoList.read()),
    onState: (state) => setText(status, describeSaving(state, autosave.getRecord())),
    onRecord: photoList.show,
    onRefreshed({ newsletter, ...next }) {
      if (newsletter?.sentAt && !autosave.hasChanges()) endWith(next, newsletter);
    },
    onRefused({ reason, data }) {
      const giveUp = () => setText(problem, 'This could not be saved. Open this page again.');
      if (reason === 'published') return endWith(data.article, data.newsletter);
      // The same caption was changed on the computer meanwhile, and that one stays.
      if (reason === 'changed-elsewhere') return autosave.takeTheirs(data.article, data.fields).catch(giveUp);
      if (reason === 'too-long') return setText(problem, 'The caption is too long to be saved. Make it shorter.');
      return giveUp();
    },
  });
  present(
    heading('Add photos'),
    make('p', { className: 'lead' }, `These go with ${article.title.trim() ? `“${article.title.trim()}”` : 'your article'}.`),
    photoList.element,
    problem,
    status,
    paragraph('They also appear on your computer. When you have finished, you can close this page.'));
  return { leave: autosave.stop };
}
