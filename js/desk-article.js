import { call } from './api.js';
import { approvedStore } from './autosave.js';
import { describeContact, findProblems, nameOf, writerOf } from './checks.js';
import { createClashPanel } from './clash.js';
import { showCopies } from './copies.js';
import { describeTakenOut, placeLink } from './desk-add.js';
import { make, show } from './dom.js';
import { createMailPanel, linkTo } from './mail.js';
import { moveOut, possibleSectionOf, putInside, sectionOf, takeOut } from './outline.js';
import { afterPause, button, createKindChoice, formatMoment, heading, isSmallScreen, link, paragraph, row, strong } from './parts.js';
import { createPieceForm } from './piece-form.js';
import { eventListHTML, isBlank } from './pieces.js';
import { quote } from './text.js';

const describeWriter = (article) => {
  const { email, phone, other } = describeContact(article.contact);
  return [
    strong(writerOf(article)),
    email && [', ', make('a', { href: `mailto:${email}` }, email)],
    phone && [', ', make('a', { href: `tel:${phone.replace(/[^\d+]/g, '')}` }, phone)],
    other && `, ${other}`,
  ].flat().filter(Boolean);
};

const quoted = (text) => make('p', { className: 'quoted' }, text.trim());

const createNote = (article) =>
  article.note.trim() && make('div', { className: 'panel' }, paragraph(strong(`${writerOf(article)} wrote you a note:`)), quoted(article.note));

const createQuestion = (article) =>
  article.question && make('div', { className: 'panel' },
    paragraph(strong('You asked:')),
    quoted(article.question),
    paragraph(strong(article.answer.trim() ? `${writerOf(article)} answered:` : `${writerOf(article)} has not answered here yet.`)),
    article.answer.trim() && quoted(article.answer));

const backToNewsletter = (desk) => link('Back to the newsletter', desk.path());

const createList = (texts) => make('ul', { className: 'plain-list' }, texts.map((text) => make('li', {}, text)));

const createOthers = (...buttons) =>
  make('section', { className: 'others' }, make('h2', {}, 'Other things you can do'), make('div', { className: 'buttons is-column' }, ...buttons));

const createLinkMail = (article) =>
  createMailPanel({
    contact: article.contact,
    subject: `Your newsletter article: ${nameOf(article)}`,
    words: `Here is your article for the newsletter. Open this link to read or change it:\n\n${linkTo(article)}\n\nAnyone who has this link can change the article, so keep it to yourself.`,
  });

// Opens its panel right below the button that asks for it.
const createOpener = (text, createPanel) => {
  const holder = make('div', { hidden: true });
  const open = () => {
    holder.replaceChildren(createPanel(() => show(holder, false)));
    show(holder, true);
    holder.scrollIntoView({ block: 'nearest' });
  };
  return [button(text, open), holder];
};

const createDeletion = (desk, article) => (close) => {
  const message = make('p', { className: 'message error', role: 'alert' });
  const deleteIt = async () => {
    try {
      await call('DELETE', `/api/articles/${article.id}`);
    } catch (error) {
      if (error.reason !== 'in-newsletter') throw error;
      message.textContent = 'This article is in another newsletter. Take it out there first.';
      return;
    }
    await desk.reload();
    desk.go('', '', { replaces: true, notice: [paragraph(`${quote(nameOf(article))} has been deleted.`)] });
  };
  return make('div', { className: 'panel is-important' },
    paragraph(strong('This cannot be undone.')),
    paragraph(`The article, its photos and its earlier versions will be gone${article.isOwn ? '' : `, for ${writerOf(article)} as well`}.`),
    row(button('Delete it for good', deleteIt), button('Keep it', close, 'primary')),
    message);
};

export async function showArticle(desk, id) {
  if (desk.isListed(id)) return desk.go('edit', id, { replaces: true });
  const { article } = await call('GET', `/api/articles/${id}`);
  // The newsletter takes exactly the version that was read here, even if the writer changes it in the meantime.
  desk.seen.set(id, article);
  const isSent = article.status === 'sent';
  const problems = findProblems({ items: [{ id }] }, [{ ...article, approved: null, hasPendingChanges: false }]);
  const setAside = async () => {
    await call('PUT', `/api/articles/${id}/aside`, { aside: true });
    await desk.reload();
    desk.go('', '', { notice: [paragraph(`${quote(nameOf(article))} is set aside. You can find it again under “See other articles”.`)] });
  };
  desk.setBar(backToNewsletter(desk));
  desk.setSide(
    heading(nameOf(article)),
    !article.isOwn && paragraph('From ', ...describeWriter(article), isSent ? `. Sent ${formatMoment(article.sentAt)}.` : '. Not sent yet.'),
    createNote(article),
    createQuestion(article),
    problems.length > 0 && make('section', { className: 'others' },
      make('h2', {}, 'Worth checking'),
      createList(problems.map(({ text }) => text)),
      paragraph('You can correct the article once it is in the newsletter.')),
    row(placeLink(desk, id, 'Add to the newsletter', 'primary large')),
    createOthers(
      !article.isOwn && link('Ask a question about it', desk.path('ask', id)),
      ...(article.isOwn ? [] : createOpener('Email the writer a link to this article', () => createLinkMail(article))),
      isSent && !article.isOwn && button('Set it aside for later', setAside),
      ...createOpener('Delete it', createDeletion(desk, article))));
  desk.showOne(article, 'How it will look');
}

export async function showAsking(desk, id) {
  const { article } = await call('GET', `/api/articles/${id}`);
  const writer = writerOf(article);
  const question = make('textarea', { id: 'question', rows: 5, maxLength: 5000, value: article.answer.trim() ? '' : article.question });
  const message = make('p', { className: 'message error', role: 'alert' });
  const showAsked = (asked) => {
    const { email, phone } = describeContact(asked.contact);
    desk.setSide(
      heading('Your question is with the article'),
      paragraph(`${writer} will see it when opening the article, and can answer there.`),
      phone && paragraph(`Call ${writer} as well: `, make('a', { href: `tel:${phone.replace(/[^\d+]/g, '')}` }, phone)),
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
    showAsked(asked);
  };
  desk.setBar(backToNewsletter(desk));
  desk.setSide(
    heading(`Ask ${writer} about ${quote(nameOf(article))}`),
    make('div', { className: 'field' }, make('label', { className: 'label', htmlFor: 'question' }, 'Your question'), question, message),
    row(button('Ask this question', ask, 'primary large'), link('Cancel', desk.path(desk.isListed(id) ? 'edit' : 'read', id))));
  desk.showOne(article, 'The article');
}

export async function showEditing(desk, id) {
  if (!desk.isListed(id)) return desk.go('', '', { replaces: true });
  const kept = await desk.takeOver(id);
  const article = desk.article(id);
  const isDates = article.kind === 'dates';
  const copiesPanel = make('div', { className: 'panel', hidden: true });
  const problems = make('div', { className: 'panel is-important', hidden: true });
  const news = make('div', { className: 'panel is-important', hidden: true });
  let saver = null;

  const current = () => ({ ...desk.article(id), ...form.read(), photos: form.photos(), approved: null, hasPendingChanges: false });

  const showProblems = (edited) => {
    const found = desk.problems(edited).filter((problem) => problem.id === id && !problem.isEmpty && !desk.isAccepted(problem));
    problems.replaceChildren(paragraph(strong('To check:')), createList(found.map(({ text }) => text)));
    show(problems, found.length > 0);
  };

  const refresh = () => {
    const edited = current();
    showProblems(edited);
    if (isSmallScreen()) desk.showOne(edited, 'How it will look');
    else desk.showNewsletter(edited);
  };
  const refreshLater = afterPause(refresh);

  const onChange = () => {
    if (!saver) return;
    saver.touch();
    refreshLater();
  };

  const form = createPieceForm({
    article,
    store: approvedStore,
    extraFields: ['author'],
    labels: { author: 'Written by' },
    hasSizes: true,
    ensureCreated: () => saver.getRecord(),
    onArticle: (next) => saver.accept(next),
    onChange,
  });

  // The writer can go on changing the article. That waits for the editor's approval, and never touches this page.
  const showNews = ({ hasPendingChanges }) => {
    news.replaceChildren(
      paragraph(`${writerOf(article)} has changed this article since you approved it.`),
      row(link('See what changed', desk.path('changes', id))));
    show(news, hasPendingChanges);
  };

  const clash = createClashPanel({ readMine: current, getAutosave: () => saver });

  const start = () => desk.createSaver(id, form.read, {
    onRecord(next, names) {
      showNews(next);
      form.fill(next, names);
      if (names.length) refresh();
    },
    onRefused({ reason, data }) {
      if (reason === 'changed-elsewhere') clash.ask(approvedStore.view(data.article), data.fields);
      else if (reason === 'too-long') desk.showTrouble(paragraph('This text is too long to be saved. Make it shorter, or split it into two articles.'));
      else desk.showTrouble(paragraph('Your last words could not be saved. Copy them somewhere safe, then open this page again.'));
      return true;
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
    })));
  const photos = make('section', { className: 'others', hidden: isDates }, make('h2', {}, 'Photos'), form.photoList.element);

  const finish = async () => {
    if (form.photoList.isAdding()) {
      desk.showTrouble(paragraph('A photo is still being added. One moment…'));
      await form.photoList.whenAdded();
    }
    desk.go();
  };

  const saveFirst = async () => {
    if (!saver.hasChanges() || (await saver.save())) return true;
    desk.showTrouble(paragraph('Your last words could not be saved yet. Check your internet connection, then try again.'));
    return false;
  };

  const openCopies = async () => {
    if (await saveFirst()) await showCopies(copiesPanel, article, { store: approvedStore, saveFirst, onRestore: (next) => saver.replace(next) });
  };

  desk.setBar(button('Done', finish, 'primary'));
  desk.setSide(
    heading(article.title.trim() ? `Edit ${quote(article.title.trim())}` : 'Write an article'),
    !article.isOwn && paragraph('From ', ...describeWriter(article), '.'),
    news,
    createNote(article),
    createQuestion(article),
    problems,
    clash.element,
    !isDates && createKindChoice('What is it?', article.kind, form.setKind),
    datesNote,
    form.main,
    photos,
    !isDates && form.extra,
    row(button('Done', finish, 'primary large')),
    createOthers(
      possibleSection && button(`Put it under ${nameById(possibleSection)}`, change(putInside, 'This is now under the one above.')),
      section && button(`Move it out from under ${nameById(section)}`, change(moveOut, 'This now stands on its own.')),
      !article.isOwn && link('Ask the writer a question', desk.path('ask', id)),
      button('Go back to an earlier version', openCopies),
      copiesPanel,
      button('Take it out of the newsletter', () => change(takeOut, describeTakenOut([nameOf(current())]))())));
  desk.setPress('To change something, press on it.', (el, pressed) => {
    if (pressed && pressed !== id) desk.go('edit', pressed);
    else if (!form.goTo(el)) form.focus('title');
  });
  saver = start();
  if (kept) {
    form.restore(kept.fields);
    saver.resume(kept);
  } else {
    saver.refresh();
  }
  showNews(article);
  refresh();
  desk.scrollPreviewTo(id);

  return () => {
    desk.keep(id);
    if (article.isOwn && desk.isListed(id) && isBlank(current())) desk.changeItems(takeOut(desk.issue().items, id));
  };
}
