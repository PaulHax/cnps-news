import { call } from './api.js';
import { isTooLong, nameOf, writerOf } from './checks.js';
import { placeLink } from './desk-add.js';
import { formatDay } from './dates.js';
import { make, setText } from './dom.js';
import { LONGEST } from '../shared/fields.js';
import { nameOfIssue } from './newsletters.js';
import { afterPause, button, formatMoment, heading, link, moveTo, paragraph, part, row, strong } from './parts.js';
import { printHTML } from './print.js';
import { describeWaiting, isAsked, isNew } from './shelf.js';
import { plural, quote } from './text.js';

const describePiece = ({ kind, when, author, photos }) =>
  [kind === 'event' && when.trim(), author.trim(), photos.length > 0 && plural(photos.length, 'photo')].filter(Boolean).join(' · ');

const keepScroll = (change) => {
  const { scrollY } = window;
  change();
  window.scrollTo(0, scrollY);
};

const keyOf = ({ id, text }) => `${id} ${text}`;

// The newsletter's own screen. Each part of it is drawn again only when something in it has changed,
// so that news from the server never takes away the button or the box somebody is just using.
export function showMain(desk, { lastUsed, isChecking, hasNews }) {
  const { openSections } = desk;
  let justAccepted = [];
  let isJustCopied = false;

  const createNote = ({ id, text, canUndo }) => {
    const undo = async () => {
      await desk.undo();
      refresh();
      (find(`[data-id="${CSS.escape(id)}"] .button`) || find('.row.is-out .button'))?.focus({ preventScroll: true });
    };
    return make('div', { className: 'row-note', role: 'status' }, make('span', {}, text), canUndo && button('Undo', undo));
  };

  const createToggle = (id, name, count) => {
    const isOpen = openSections.has(id);
    const text = `${isOpen ? 'Hide' : 'Show'} ${count > 1 ? 'them' : 'it'}`;
    const el = button(text, () => {
      openSections[isOpen ? 'delete' : 'add'](id);
      redraw(['outline']);
      find(`[data-id="${CSS.escape(id)}"] [aria-expanded]`).focus({ preventScroll: true });
    }, 'is-whole-row');
    el.setAttribute('aria-expanded', String(isOpen));
    el.setAttribute('aria-label', `${text}: ${plural(count, 'article')} under ${quote(name)}`);
    return el;
  };

  const createRow = ({ id, inside, article }, under = []) => {
    const name = nameOf(article);
    const change = desk.lastChange();
    const action = (text, view, className = '') =>
      make('a', { href: desk.path(view, id), className: `button ${className}`, 'aria-label': `${text} ${quote(name)}` }, text);
    const details = [describePiece(article), under.length > 0 && `${plural(under.length, 'article')} under it`].filter(Boolean).join(' · ');
    return make('li', { className: `row${inside ? ' is-inside' : ''}`, 'data-id': id },
      make('div', { className: 'row-name' }, strong(name), make('span', { className: 'hint' }, details)),
      row(
        under.length > 0 && createToggle(id, name, under.length),
        action('Edit', 'edit', under.length ? '' : 'is-whole-row'),
        action('Move', 'place')),
      change?.id === id && createNote(change));
  };

  const drawOutline = () => {
    const change = desk.lastChange();
    const rows = desk.groups().flatMap(([first, ...under]) =>
      [createRow(first, under), ...under.filter(() => openSections.has(first.id)).map((piece) => createRow(piece))]);
    if (!rows.length && !change) return paragraph('There is nothing in this newsletter yet.');
    if (!change || desk.isListed(change.id)) return make('ol', { className: 'outline' }, rows);
    // What was taken out leaves its note where it was, below the last row that stood before it.
    const earlier = change.before.slice(0, change.before.findIndex(({ id }) => id === change.id)).map(({ id }) => id);
    const at = rows.findLastIndex((el) => earlier.includes(el.dataset.id)) + 1;
    const gap = make('li', { className: 'row is-out' }, createNote(change));
    return make('ol', { className: 'outline' }, rows.slice(0, at), gap, rows.slice(at));
  };

  const createWaitingCard = (article) =>
    make('li', { className: 'card' },
      make('div', {},
        strong(nameOf({ ...article, body: article.opening })),
        make('p', { className: 'status' }, isAsked(article)
          ? `From ${writerOf(article)}. You asked a question ${formatMoment(article.askedAt)}`
          : `From ${writerOf(article)}, sent ${formatMoment(article.sentAt)}`)),
      link('Read it', desk.path('read', article.id), 'primary'));

  const createNextLink = () => {
    const next = desk.next();
    return next ? link(`Open ${quote(nameOfIssue(next))}`, `#${next.id}`, 'primary') : link('Start the next newsletter', '#start', 'primary');
  };

  const drawAdding = () => {
    const outside = desk.others();
    const bySent = (a, b) => a.sentAt - b.sentAt;
    const news = outside.filter(isNew).sort(bySent);
    if (desk.issue().sentAt) {
      return part(1, 'Add articles',
        paragraph(strong('This newsletter has gone out.'), ` ${describeWaiting(news.length, desk.next())}`),
        row(createNextLink()));
    }
    const cards = [...news, ...outside.filter(isAsked).sort(bySent)];
    const others = outside.length - cards.length;
    const hasDates = desk.pieces().some(({ article }) => article.kind === 'dates');
    return part(1, 'Add articles',
      cards.length ? make('ul', { className: 'cards' }, cards.map(createWaitingCard)) : paragraph('Nothing new has been sent to you.'),
      row(
        placeLink(desk, 'new', 'Write an article'),
        link('Paste in several articles', desk.path('paste')),
        link('Add a heading', desk.path('heading')),
        !hasDates && placeLink(desk, 'dates', 'Add a list of upcoming events'),
        others > 0 && link(`See other articles (${others})`, desk.path('others'))));
  };

  const setAccepted = (problem, isAccepted) => () => {
    const key = keyOf(problem);
    justAccepted = isAccepted ? [...justAccepted, key] : justAccepted.filter((other) => other !== key);
    desk.setAccepted(problem, isAccepted);
    refresh();
    find(`[data-problem="${CSS.escape(key)}"] button`)?.focus({ preventScroll: true });
  };

  const createAccepted = (problem) =>
    make('li', { className: 'row-note', 'data-problem': keyOf(problem) },
      make('span', {}, `You said this is fine: ${problem.text}`),
      button('Undo', setAccepted(problem, false)));

  const createProblem = (problem) => {
    const { id, text, at, isChange, isLate } = problem;
    const showIt = link('Show me', desk.path('edit', id));
    showIt.addEventListener('click', () => desk.aimAt(id, { at, text, isCheck: true }));
    return make('li', { className: 'card', 'data-problem': keyOf(problem) },
      make('div', {}, id && strong(nameOf(desk.article(id))), paragraph(text)),
      row(
        id && (isChange ? link('See what changed', desk.path('changes', id)) : showIt),
        (!isChange || isLate) && button('It is fine', setAccepted(problem, true))));
  };

  // What was just accepted stays in the list until this screen is left, so that a slip can be undone.
  const drawChecks = () => {
    const wholeNewsletter = isTooLong(desk.toHTML())
      ? [{ id: '', text: 'The newsletter is very long. Gmail shows only the first part of an email this long, with a link to the rest at the end.' }]
      : [];
    const problems = [...desk.problems(), ...wholeNewsletter]
      .filter((problem) => !desk.isAccepted(problem) || justAccepted.includes(keyOf(problem)));
    if (!problems.length) return paragraph(desk.issue().items.length ? 'Nothing was found that needs checking.' : 'Dates, links and photos are checked here once there are articles.');
    return make('ul', { className: 'cards' }, problems.map((problem) => (desk.isAccepted(problem) ? createAccepted : createProblem)(problem)));
  };

  // Once the newsletter has gone out, it no longer matters what was copied before.
  // What was copied on an earlier visit, or on another computer, may not be there to paste any more.
  const drawCopied = () => {
    const { copied, sentAt } = desk.issue();
    const line = (text, className = 'message') => make('p', { className, role: 'status' }, text);
    if (!copied || (copied.at < sentAt && !isJustCopied)) return line('');
    const time = formatMoment(copied.at);
    if (copied.look !== desk.look()) return line(`You copied it ${time}, and it has changed since then. Copy it again.`, 'panel is-important');
    return line(isJustCopied
      ? `Copied ${time}. Now go to Luminate and paste it there.`
      : `You copied it ${time}, and nothing has changed since then. To paste it now, copy it again.`);
  };

  const copy = async () => {
    const isCopied = await navigator.clipboard.writeText(desk.toHTML()).then(() => true, () => false);
    if (!isCopied) return setText(parts.copied, 'It was not copied. Press the button once more.');
    isJustCopied = true;
    desk.noteCopy();
    refresh();
  };

  const markSent = async (sent) => {
    await desk.save();
    desk.accept(await call('PATCH', `/api/issues/${desk.issue().id}`, { sent }));
    isJustCopied = false;
    refresh();
    moveTo(parts.sending);
  };

  const drawSending = () => {
    const { sentAt } = desk.issue();
    return sentAt
      ? make('div', { className: 'panel' },
        paragraph(`You said on ${formatDay(sentAt)} that this newsletter has gone out. Its articles can no longer be changed by the people who wrote them.`),
        row(createNextLink(), button('It has not gone out yet', () => markSent(false))))
      : make('div', { className: 'panel' },
        paragraph('When the newsletter has gone out to everyone, press this button.'),
        row(button('It has gone out', () => markSent(true))));
  };

  const remove = async () => {
    await desk.save();
    const { id, title } = desk.issue();
    await call('PATCH', `/api/issues/${id}`, { removed: true });
    const putBack = () => call('PATCH', `/api/issues/${id}`, { removed: false }).then(() => { location.hash = id; });
    desk.goTo('#all', {
      notice: [
        paragraph(`${title.trim() ? quote(title.trim()) : 'The newsletter'} has been removed.`),
        row(button('Put it back', putBack)),
      ],
    });
  };

  desk.openSectionOf(lastUsed);
  const lastChange = desk.lastChange();
  if (lastChange) desk.openSectionOf(lastChange.id, lastChange.before);

  const drawing = {
    title: () => heading(desk.issue().title.trim() || 'Your newsletter'),
    adding: drawAdding,
    outline: drawOutline,
    checks: drawChecks,
    copied: drawCopied,
    sending: drawSending,
  };
  const parts = Object.fromEntries(Object.entries(drawing).map(([name, draw]) => [name, draw()]));
  const find = (selector) => parts.title.parentElement.querySelector(selector);

  const redraw = (names) => keepScroll(() => names.forEach((name) => {
    const next = drawing[name]();
    if (parts[name].isEqualNode(next)) return;
    parts[name].replaceWith(next);
    parts[name] = next;
  }));

  const title = make('input', { id: 'newsletter-title', maxLength: LONGEST.title, value: desk.issue().title, autocomplete: 'off' });

  // Above the first article there is only the name of the newsletter.
  const press = (el, id) => {
    if (!id) return title.focus();
    desk.aimAt(id, { el });
    return desk.go('edit', id);
  };

  const showNewsletter = () => {
    desk.setPress(desk.issue().items.length ? 'To change an article, press on it.' : '', press);
    desk.showNewsletter();
  };

  function refresh() {
    if (document.activeElement !== title) title.value = desk.issue().title;
    redraw(Object.keys(drawing));
    showNewsletter();
  }

  const redrawForTitle = afterPause(() => {
    redraw(['title', 'copied']);
    showNewsletter();
  });
  title.addEventListener('input', () => {
    desk.setTitle(title.value);
    redrawForTitle();
  });

  const checks = part(3, 'Check', parts.checks);
  desk.setBar(link('All newsletters', '#all'), link('Settings', '#settings'));
  desk.setSide(
    parts.title,
    parts.adding,
    part(2, 'Put them in order',
      make('div', { className: 'field' },
        make('label', { className: 'label', htmlFor: 'newsletter-title' }, 'Name at the top of the newsletter'), title),
      parts.outline),
    checks,
    part(4, 'Copy and send', row(button('Copy the newsletter', copy, 'primary large')), parts.copied, parts.sending),
    make('section', { className: 'others' },
      make('h2', {}, 'Other things you can do'),
      row(button('Print the newsletter', () => printHTML(desk.toHTML())), button('Remove this newsletter', remove)))
  );
  showNewsletter();

  // Goes on where the work was, unless there is news at the top of the page.
  const goOnAt = (el, block) => {
    if (!el) return;
    el.scrollIntoView({ block });
    el.querySelector('.button')?.focus({ preventScroll: true });
  };
  if (lastUsed) desk.scrollPreviewTo(lastUsed);
  if (isChecking && !hasNews) goOnAt(checks, 'start');
  else if (lastUsed && !hasNews) goOnAt(find(`[data-id="${CSS.escape(lastUsed)}"], .row.is-out`), 'center');

  return { refresh };
}
