import { call } from './api.js';
import { isTooLong, nameOf, writerOf } from './checks.js';
import { describeTakenOut, placeLink } from './desk-add.js';
import { make, setText } from './dom.js';
import { formatDay } from './dates.js';
import { afterPause, button, formatMoment, heading, link, paragraph, part, row, strong } from './parts.js';
import { isOnlyTitle } from './pieces.js';
import { printHTML } from './print.js';
import { isNew } from './shelf.js';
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
export function showMain(desk, lastUsed) {
  let justAccepted = [];
  let copiedHTML = '';

  const createNote = ({ id, text, before }) => {
    const undo = () => {
      const isTakenOut = desk.isListed(id) && !before.some((item) => item.id === id);
      desk.changeItems(before, isTakenOut ? { id, text: describeTakenOut(nameOf(desk.article(id))) } : null);
      refresh();
      (find(`[data-id="${CSS.escape(id)}"] .button`) || find('.row.is-out .button'))?.focus({ preventScroll: true });
    };
    return make('div', { className: 'row-note', role: 'status' }, make('span', {}, text), button('Undo', undo));
  };

  const createRow = ({ id, inside, article }, i, all) => {
    const name = nameOf(article);
    const isHeading = isOnlyTitle(article) && !inside && all[i + 1]?.inside;
    const change = desk.lastChange();
    const action = (text, view) => make('a', { href: desk.path(view, id), className: 'button', 'aria-label': `${text} ${quote(name)}` }, text);
    return make('li', { className: `row${inside ? ' is-inside' : ''}`, 'data-id': id },
      make('div', { className: 'row-name' }, strong(name), make('span', { className: 'hint' }, describePiece(article) || (isHeading && 'A heading'))),
      row(action('Edit', 'edit'), action('Move', 'place')),
      change?.id === id && createNote(change));
  };

  const drawOutline = () => {
    const change = desk.lastChange();
    const rows = desk.pieces().map(createRow);
    if (!rows.length && !change) return paragraph('There is nothing in this newsletter yet.');
    if (!change || desk.isListed(change.id)) return make('ol', { className: 'outline' }, rows);
    const gap = make('li', { className: 'row is-out' }, createNote(change));
    return make('ol', { className: 'outline' }, rows.slice(0, change.at), gap, rows.slice(change.at));
  };

  const createNewCard = (article) =>
    make('li', { className: 'card' },
      make('div', {},
        strong(nameOf({ ...article, body: article.opening })),
        make('p', { className: 'status' }, `From ${writerOf(article)}, sent ${formatMoment(article.sentAt)}`)),
      link('Read it', desk.path('read', article.id), 'primary'));

  const drawAdding = () => {
    const outside = desk.others();
    const waiting = outside.filter(isNew).sort((a, b) => a.sentAt - b.sentAt);
    const others = outside.length - waiting.length;
    const hasDates = desk.pieces().some(({ article }) => article.kind === 'dates');
    return part(1, 'Add articles',
      waiting.length ? make('ul', { className: 'cards' }, waiting.map(createNewCard)) : paragraph('Nothing new has been sent to you.'),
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
    const { id, text, isChange } = problem;
    return make('li', { className: 'card', 'data-problem': keyOf(problem) },
      make('div', {}, id && strong(nameOf(desk.article(id))), paragraph(text)),
      row(
        id && link(isChange ? 'See the change' : 'Show me', desk.path(isChange ? 'changes' : 'edit', id)),
        !isChange && button('It is fine', setAccepted(problem, true))));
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

  const drawCopied = () => {
    const isOutdated = copiedHTML && copiedHTML !== desk.toHTML();
    const text = isOutdated ? 'The newsletter has changed since you copied it. Copy it again.' : 'The newsletter is copied. Now go to Luminate and paste it there.';
    return make('p', { className: 'message', role: 'status' }, copiedHTML ? text : '');
  };

  const copy = async () => {
    const html = desk.toHTML();
    const isCopied = await navigator.clipboard.writeText(html).then(() => true, () => false);
    if (!isCopied) return setText(parts.copied, 'It was not copied. Press the button once more.');
    copiedHTML = html;
    refresh();
  };

  const markSent = async (sent) => {
    await desk.save();
    desk.accept(await call('PATCH', `/api/issues/${desk.issue().id}`, { sent }));
    refresh();
  };

  const drawSending = () => {
    const { sentAt } = desk.issue();
    return sentAt
      ? make('div', { className: 'panel' },
        paragraph(`You said on ${formatDay(sentAt)} that this newsletter has gone out. Its articles can no longer be changed by the people who wrote them.`),
        row(link('Start the next newsletter', '#start', 'primary'), button('It has not gone out yet', () => markSent(false))))
      : make('div', { className: 'panel' },
        paragraph('When the newsletter has gone out to everyone, press this button.'),
        row(button('It has gone out', () => markSent(true))));
  };

  const remove = async () => {
    await desk.save();
    const { id, title } = desk.issue();
    const setRemoved = (removed) => call('PATCH', `/api/issues/${id}`, { removed });
    await setRemoved(true);
    desk.goTo('#all', {
      notice: [
        paragraph(`${title.trim() ? quote(title.trim()) : 'The newsletter'} has been removed.`),
        row(button('Put it back', () => setRemoved(false).then(() => { location.hash = id; }))),
      ],
    });
  };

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

  const title = make('input', { id: 'newsletter-title', value: desk.issue().title, autocomplete: 'off' });

  function refresh() {
    if (document.activeElement !== title) title.value = desk.issue().title;
    redraw(Object.keys(drawing));
    desk.showNewsletter();
  }

  const redrawForTitle = afterPause(() => {
    redraw(['title', 'copied']);
    desk.showNewsletter();
  });
  title.addEventListener('input', () => {
    desk.setTitle(title.value);
    redrawForTitle();
  });

  desk.setBar(link('All newsletters', '#all'), link('Settings', '#settings'));
  desk.setSide(
    parts.title,
    parts.adding,
    part(2, 'Put them in order',
      make('div', { className: 'field' },
        make('label', { className: 'label', htmlFor: 'newsletter-title' }, 'Name at the top of the newsletter'), title),
      parts.outline),
    part(3, 'Check', parts.checks),
    part(4, 'Copy and send', row(button('Copy the newsletter', copy, 'primary large')), parts.copied, parts.sending),
    make('section', { className: 'others' },
      make('h2', {}, 'Other things you can do'),
      row(button('Print the newsletter', () => printHTML(desk.toHTML())), button('Remove this newsletter', remove)))
  );
  desk.showNewsletter();

  const used = lastUsed && find(`[data-id="${CSS.escape(lastUsed)}"], .row.is-out`);
  if (used) {
    used.scrollIntoView({ block: 'center' });
    used.querySelector('.button').focus({ preventScroll: true });
    desk.scrollPreviewTo(lastUsed);
  }

  return { refresh };
}
