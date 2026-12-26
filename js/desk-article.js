import { call } from './api.js';
import { approvedStore } from './autosave.js';
import { describeContact, findProblems, nameOf, writerOf } from './checks.js';
import { createClashPanel } from './clash.js';
import { showCopies } from './copies.js';
import { backToNewsletter, describeTakenOut, placeLink } from './desk-add.js';
import { createLinkMail, createNote, createQuestion, describeWriter } from './desk-writer.js';
import { make, show } from './dom.js';
import { isSame, LONGEST_QUESTION } from '../shared/fields.js';
import { createMailPanel, linkTo } from './mail.js';
import { nameOfIssue } from './newsletters.js';
import { moveOut, possibleSectionOf, putInside, sectionOf, takeOut } from '../shared/outline.js';
import {
  afterPause, button, formatMoment, heading, isSmallScreen, keepInPlace, link, openPanel, paragraph, phoneLink, plainList, row, strong,
} from './parts.js';
import { createPieceForm } from './piece-form.js';
import { eventListHTML, isBlank } from './pieces.js';
import { quote } from './text.js';

const createOthers = (...buttons) =>
  make('section', { className: 'others' }, make('h2', {}, 'Other things you can do'), make('div', { className: 'buttons is-column' }, ...buttons));

// Opens its panel right below the button that asks for it.
const createOpener = (text, createPanel) => {
  const holder = make('div', { hidden: true });
  const open = () => {
    holder.replaceChildren(createPanel(() => show(holder, false)));
    openPanel(holder);
  };
  return [button(text, open), holder];
};

const createDeletion = (desk, article) => (close) => {
  const deleteIt = async (event, say) => {
    try {
      await call('DELETE', `/api/articles/${article.id}`);
    } catch (error) {
      if (error.reason !== 'in-newsletter') throw error;
      say('This article is in another newsletter. Take it out there first.', true);
      return;
    }
    await desk.forget(article.id);
    desk.go('', '', { replaces: true, notice: [paragraph(`${quote(nameOf(article))} has been deleted.`)] });
  };
  const forWhom = article.isOwn ? '' : `, for ${writerOf(article)} as well`;
  return make('div', { className: 'panel is-important' },
    paragraph(strong('This cannot be undone.')),
    paragraph(`The article, its photos and its earlier versions will be gone${forWhom}.`),
    article.storedPhotos.length > 0 && paragraph('If it was in a newsletter that has gone out, its photos disappear from those emails too.'),
    row(button('Delete it for good', deleteIt), button('Keep it', close, 'primary')));
};

// Nothing can be added to a newsletter that has gone out, but the same article can be read in the next one and added there.
const createAdding = (desk, id) => {
  if (!desk.issue().sentAt) return row(placeLink(desk, id, 'Add to the newsletter', 'primary large'));
  const next = desk.next();
  return make('div', { className: 'panel' },
    paragraph(`This newsletter has gone out, so this can only be added to ${next ? quote(nameOfIssue(next)) : 'the next one'}.`),
    row(next
      ? link(`Open ${quote(nameOfIssue(next))}`, `#${next.id}/read/${id}`, 'primary')
      : link('Start the next newsletter', '#start', 'primary')));
};

export async function showArticle(desk, id) {
  if (desk.isListed(id)) return desk.go('edit', id, { replaces: true });
  const article = await desk.loadArticle(id);
  // The newsletter takes exactly the version that was read here, even if the writer changes it in the meantime.
  desk.seen.set(id, article);
  const problems = findProblems({ items: [{ id }] }, [{ ...article, question: '', approved: null, hasPendingChanges: false }]);
  const setAside = async () => {
    await call('PUT', `/api/articles/${id}/aside`, { aside: true });
    await desk.reload();
    desk.go('', '', { notice: [paragraph(`${quote(nameOf(article))} is set aside. You can find it again under “See other articles”.`)] });
  };
  desk.setBar(backToNewsletter(desk));
  desk.setSide(
    heading(nameOf(article)),
    !article.isOwn && paragraph('From ', ...describeWriter(article), article.sentAt ? `. Sent ${formatMoment(article.sentAt)}.` : '. Not sent yet.'),
    createNote(article),
    createQuestion(article),
    problems.length > 0 && make('section', { className: 'others' },
      make('h2', {}, 'To check'),
      plainList(problems.map(({ text }) => text)),
      paragraph('You can correct the article once it is in the newsletter.')),
    createAdding(desk, id),
    createOthers(
      !article.isOwn && link('Ask the writer a question', desk.path('ask', id)),
      ...(article.isOwn ? [] : createOpener('Email the writer a link to this article', () => createLinkMail(article))),
      article.sentAt > 0 && !article.isOwn && button('Set it aside for later', setAside),
      ...createOpener('Delete it', createDeletion(desk, article))));
  return desk.showOne(article, 'How it will look');
}

export async function showAsking(desk, id) {
  const article = await desk.loadArticle(id);
  const writer = writerOf(article);
  const question = make('textarea', { id: 'question', rows: 5, maxLength: LONGEST_QUESTION, value: article.answer.trim() ? '' : article.question });
  const message = make('p', { className: 'message error', role: 'alert' });
  const showAsked = (asked) => {
    const { email, phone } = describeContact(asked.contact);
    desk.setSide(
      heading('Your question is with the article'),
      paragraph(`${writer} will see it when opening the article, and can answer there.`),
      phone && paragraph(`Call ${writer} as well: `, phoneLink(phone)),
      (email || !phone) && paragraph(`Send an email as well, so that ${writer} knows to look.`),
      (email || !phone) && createMailPanel({
        contact: asked.contact,
        subject: `A question about ${quote(nameOf(asked))}`,
        words: `I have a question about your newsletter article, ${quote(nameOf(asked))}:\n\n${asked.question}\n\nYou can reply to this email, and I will put it in. Or open your article and change it yourself:\n\n${linkTo(asked)}`,
      }),
      row(backToNewsletter(desk)));
  };
  const ask = async () => {
    if (!question.value.trim()) {
      message.textContent = 'Please type your question first.';
      return question.focus();
    }
    const { article: asked } = await call('POST', `/api/articles/${id}/ask`, { question: question.value.trim() });
    if (desk.isListed(id)) desk.setArticle(asked);
    await desk.reload();
    return showAsked(asked);
  };
  desk.setBar(backToNewsletter(desk));
  desk.setSide(
    heading(`Ask ${writer} about ${quote(nameOf(article))}`),
    make('div', { className: 'field' }, make('label', { className: 'label', htmlFor: 'question' }, 'Your question'), question, message),
    row(button('Ask this question', ask, 'primary large'), link('Cancel', desk.path(desk.isListed(id) ? 'edit' : 'read', id))));
  desk.showOne(article, 'The article');
}

const isAboutSame = ({ at: a }, { at: b }) => Boolean(a && b) && a.field === b.field && a.photo === b.photo && Boolean(a.words) === Boolean(b.words);

// What was found when the article was opened. No line comes or goes while somebody types below them:
// one that no longer holds is crossed out, or says what is wrong at the same place now.
const createChecklist = (found) => {
  let lines = found.map((problem) => ({ problem, isDone: false, el: make('li', {}, problem.text) }));
  const draw = ({ el, problem, isDone }) =>
    el.replaceChildren(...(isDone ? [make('s', {}, problem.text), make('span', { className: 'visually-hidden' }, ' (corrected)')] : [problem.text]));
  return {
    element: make('div', { className: 'panel is-important', hidden: !lines.length },
      paragraph(strong('To check:')), make('ul', { className: 'plain-list' }, lines.map(({ el }) => el))),
    // Answers with how the problem that led here stands now.
    update(problems, subject) {
      const isKnown = ({ text }) => lines.some((line) => line.problem.text === text);
      const others = problems.filter((problem) => !isKnown(problem));
      const follow = (line) => {
        if (problems.some(({ text }) => text === line.problem.text)) return { ...line, isDone: false };
        const next = others.find((problem) => isAboutSame(problem, line.problem));
        return next ? { ...line, problem: next, isDone: false } : { ...line, isDone: true };
      };
      const followed = lines.map((line) => ({ ...follow(line), isSubject: line.isSubject || line.problem.text === subject }));
      followed.filter((line, i) => line.isDone !== lines[i].isDone || line.problem !== lines[i].problem).forEach(draw);
      lines = followed;
      return lines.find(({ isSubject }) => isSubject) || null;
    },
  };
};

export async function showEditing(desk, id) {
  if (!desk.isListed(id)) return desk.go('', '', { replaces: true });
  const kept = await desk.takeOver(id);
  const aim = desk.takeAim(id);
  const article = desk.article(id);
  const isDates = article.kind === 'dates';
  const copiesPanel = make('div', { className: 'panel', hidden: true });
  const news = make('div', { className: 'panel is-important', hidden: true });
  let saver = null;
  let isLeft = false;
  let isInPreview = false;
  // Whether the page says that the last words could not be saved.
  let isRefused = false;

  const current = () => ({ ...desk.article(id), ...form.read(), photos: form.photos(), approved: null, hasPendingChanges: false });

  const findOwnProblems = (edited) => desk.problems(edited).filter((problem) => problem.id === id && !problem.isEmpty && !desk.isAccepted(problem));

  const showSubject = (line) => {
    if (line) desk.setSubject(line.isDone ? 'That is corrected.' : `To check: ${line.problem.text}`, line.isDone);
  };

  const refresh = () => {
    const edited = current();
    keepInPlace(() => showSubject(checklist.update(findOwnProblems(edited), aim?.text)));
    if (isSmallScreen()) desk.showOne(edited, 'How it will look');
    else desk.showNewsletter(edited);
    // A new article appears in the newsletter with its first words, and has to be followed while it grows at the very end.
    isInPreview ||= desk.scrollPreviewTo(id);
  };
  const refreshLater = afterPause(refresh);

  const onChange = () => {
    if (!saver) return;
    saver.touch();
    refreshLater();
  };

  const form = createPieceForm({
    article,
    kindQuestion: 'What is it?',
    store: approvedStore,
    extraFields: ['author'],
    labels: { author: 'Written by' },
    hasSizes: true,
    ensureCreated: () => saver.getRecord(),
    onArticle: (next) => saver.accept(next),
    onChange,
    onRefused: (error) => saver.refuse(error),
  });

  // The writer can go on changing the article. That waits for the editor's approval, and never touches this page.
  const showNews = ({ hasPendingChanges }) => {
    news.replaceChildren(
      paragraph(`${writerOf(article)} has changed this since you added it.`),
      row(link('See what changed', desk.path('changes', id))));
    show(news, hasPendingChanges);
  };

  const clash = createClashPanel({ readMine: current, getAutosave: () => saver });

  const describeRefusal = ({ reason, data }) => {
    if (reason !== 'too-long') return 'Your last words could not be saved. Copy them somewhere safe, then open this page again.';
    return data.field?.startsWith('caption')
      ? 'The caption of a photo is too long to be saved. Make it shorter.'
      : 'This text is too long to be saved. Make it shorter, or split it into two articles.';
  };

  const start = () => desk.createSaver(id, form.read, {
    onRecord(next, names) {
      const photosBefore = form.photos();
      // A photo can arrive, or be gone, after this screen has been left, and the last words are saved together with its place.
      form.fill(next, names);
      if (isLeft) return;
      showNews(next);
      if (names.length) refresh();
      else if (!isSame(form.photos(), photosBefore)) refreshLater();
    },
    // Once this screen has been left, the newsletter's own screen has to say that something was not saved.
    onRefused(error) {
      if (isLeft) return false;
      if (error.reason === 'changed-elsewhere') {
        clash.ask(approvedStore.view(error.data.article), error.data.fields);
      } else {
        desk.showTrouble(paragraph(describeRefusal(error)));
        isRefused = true;
      }
      return true;
    },
    onSaved() {
      if (isRefused && !isLeft) desk.showTrouble();
      isRefused = false;
    },
  });

  const change = (toItems, text) => () => {
    desk.changeItems(toItems(desk.issue().items, id), { id, text });
    desk.go();
  };

  const nameById = (item) => quote(nameOf(desk.article(item.id)));
  const section = sectionOf(desk.issue().items, id);
  const possibleSection = possibleSectionOf(desk.issue().items, id);

  const datesNote = make('div', { className: 'panel', hidden: !isDates },
    paragraph('This list makes itself from the walks, talks and events in the newsletter, in order of date. To change a line in it, change that event.'),
    row(button('Turn it into ordinary text', () => {
      form.restore({ kind: 'article', body: eventListHTML(desk.events()) });
      show(datesNote, false);
      show(photos, true);
      onChange();
      form.focus('body');
    })));
  const photos = make('section', { className: 'others', hidden: isDates }, make('h2', {}, 'Photos'), form.photoList.element);

  const finish = async (event, say) => {
    if (form.photoList.isAdding()) say('A photo is still being added. One moment…');
    const failures = await form.photoList.whenAdded();
    if (failures.length) return say(`${failures.join(' ')} Press “Done” to go on without it.`, true);
    return desk.go();
  };

  const saveFirst = async (say) => {
    if (await saver.save()) return true;
    if (clash.element.hidden) say('Your last words could not be saved yet. Check your internet connection, then try again.', true);
    else clash.element.scrollIntoView({ block: 'nearest' });
    return false;
  };

  const openCopies = async (event, say) => {
    if (await saveFirst(say)) await showCopies(copiesPanel, article, { store: approvedStore, saveFirst, onRestore: (next) => saver.replace(next) });
  };

  if (kept) form.restore(kept.fields);
  const checklist = createChecklist(findOwnProblems(current()));

  desk.setBar(button('Done', finish, 'primary'));
  desk.setSide(
    heading(article.title.trim() ? `Edit ${quote(article.title.trim())}` : 'Write an article'),
    !article.isOwn && paragraph('From ', ...describeWriter(article), '.'),
    news,
    createNote(article),
    createQuestion(article),
    checklist.element,
    clash.element,
    !isDates && form.kindChoice,
    datesNote,
    form.main,
    photos,
    !isDates && form.extra,
    row(button('Done', finish, 'primary large')),
    createOthers(
      possibleSection && button(`Put it under ${nameById(possibleSection)}`, change(putInside, 'This is now under the one above.')),
      section && button(`Move it out from under ${nameById(section)}`, change(moveOut, 'This now stands on its own.')),
      // The writer's page says no more than that the article was published, once the newsletter has gone out.
      !article.isOwn && !desk.issue().sentAt && link('Ask the writer a question', desk.path('ask', id)),
      button('Go back to an earlier version', openCopies),
      copiesPanel,
      button('Take it out of the newsletter', () => change(takeOut, describeTakenOut([nameOf(current())]))())));
  desk.setPress('To change something, press on it.', (el, pressed) => {
    if (!pressed || pressed === id) return form.goTo({ el }) || form.focus('title');
    desk.aimAt(pressed, { el });
    return desk.go('edit', pressed);
  });
  saver = start();
  if (kept) saver.resume(kept);
  else saver.refresh();
  showNews(article);
  // What was pressed in the preview is in view there already.
  isInPreview = Boolean(aim?.el);
  refresh();
  if (aim?.at) desk.scrollPreviewTo(id, aim.at);
  if (aim) form.goTo(aim.el ? aim : { ...aim.at });

  return () => {
    isLeft = true;
    desk.keep(id);
    if (article.isOwn && desk.isListed(id) && isBlank(current())) desk.changeItems(takeOut(desk.issue().items, id));
  };
}
