import { call, createId } from './api.js';
import { nameOf, writerOf } from './checks.js';
import { formatDay } from './dates.js';
import { make } from './dom.js';
import { LONGEST } from '../shared/fields.js';
import { findPlaces, groupOf, insertBefore, sectionOf, takeOut, without } from '../shared/outline.js';
import { button, heading, link, paragraph, row, strong } from './parts.js';
import { arrange, isOnlyTitle } from './pieces.js';
import { SHELVES } from './shelf.js';
import { listNames, quote } from './text.js';

const NEW_PIECES = {
  new: { name: 'your article', fields: { kind: 'article' } },
  dates: { name: 'the list of upcoming events', fields: { kind: 'dates', title: 'Upcoming Events' } },
};

export const describeTakenOut = (names) =>
  names.length === 1
    ? `${quote(names[0])} was taken out. You can find it again under “See other articles”.`
    : `${names.length} articles were taken out. You can find them again under “See other articles”.`;

// For words that somebody has changed since they were read or replaced.
export const describeKept = (names) =>
  names.length === 1
    ? `${quote(names[0])} has been changed since, so its words stay as they are.`
    : `${listNames(names.map(quote))} have been changed since, so their words stay as they are.`;

export const describeAbsent = (name) => `${quote(name)} is not in this newsletter. It was taken out in another place, or it is in another newsletter by now.`;

export const backToNewsletter = (desk) => link('Back to the newsletter', desk.path());

export const addPieces = async (desk, pieces, before, text) => {
  await desk.save();
  desk.accept(await call('POST', `/api/issues/${desk.issue().id}/pieces`, { pieces, before }), text);
};

// The id is chosen here, so that a second press, after the first answer was lost, does not add another one.
const placeNew = (desk, { name, fields }) => {
  const id = createId();
  return {
    name,
    async onPlace(before, inside) {
      await addPieces(desk, [{ id, fields, inside }], before);
      desk.go('edit', id, { replaces: true });
    },
  };
};

// What was typed or pasted on the screen before.
const placeGiven = (desk, what) => {
  const { name, title, pieces, text } = desk.toPlace.get(what);
  return {
    name,
    async onPlace(before, inside) {
      if (title && !desk.issue().title.trim()) desk.setTitle(title);
      await addPieces(desk, pieces.map((piece) => ({ ...piece, inside: inside || piece.inside })), before, text);
      desk.toPlace.delete(what);
      desk.go('', '', { replaces: true });
    },
  };
};

const placeSent = (desk, id) => ({
  name: quote(nameOf(desk.seen.get(id))),
  cancelPath: desk.path('read', id),
  async onPlace(before, inside) {
    const { look } = desk.seen.get(id);
    try {
      desk.setArticle((await call('POST', `/api/articles/${id}/approve`, { look, issue: desk.issue().id })).article);
    } catch (error) {
      if (error.reason !== 'changed-elsewhere') throw error;
      const text = `${writerOf(error.data.article)} changed this just now. Please read it once more.`;
      return desk.go('read', id, { replaces: true, notice: [paragraph(text)] });
    }
    await addPieces(desk, [{ id, inside }], before, 'This has been added.');
    return desk.go('', '', { replaces: true, notice: desk.isListed(id) ? [] : [paragraph(describeAbsent(nameOf(desk.seen.get(id))))] });
  },
});

const placeAgain = (desk, id) => {
  const { items } = desk.issue();
  const group = groupOf(items, id);
  const under = group.length - 1;
  const name = nameOf(desk.article(id));
  const next = items[items.indexOf(group.at(-1)) + 1];
  return {
    name: quote(name),
    items: without(items, group),
    here: { before: next?.id || null, inside: group[0].inside, section: sectionOf(items, id)?.id || null },
    canGoInside: !under,
    hint: under > 0 && (under === 1 ? 'The article under it moves along.' : `The ${under} articles under it move along.`),
    onPlace(before, inside) {
      const current = desk.issue().items;
      const moved = groupOf(current, id);
      const items = insertBefore(without(current, moved), moved, before, inside);
      desk.changeItems(items, { id, text: 'This has been moved.', moved: moved.map((item) => item.id) });
      desk.go('', '', { replaces: true });
    },
    onTakeOut() {
      desk.changeItems(takeOut(desk.issue().items, id), { id, text: describeTakenOut([name]) });
      desk.go('', '', { replaces: true });
    },
  };
};

const findChoice = (desk, what) => {
  if (what in NEW_PIECES) return placeNew(desk, NEW_PIECES[what]);
  if (desk.toPlace.has(what)) return placeGiven(desk, what);
  if (desk.isListed(what)) return placeAgain(desk, what);
  return desk.seen.has(what) ? placeSent(desk, what) : null;
};

// Another computer can have said in the meantime that the newsletter has gone out. Then it is shown as it is.
export const unlessGoneOut = (desk, add) => async (...values) => {
  try {
    await add(...values);
  } catch (error) {
    if (error.reason !== 'gone-out') throw error;
    desk.accept(error.data);
    desk.go('', '', { replaces: true, notice: [paragraph('This newsletter has gone out in the meantime, so nothing was added to it.')] });
  }
};

const choose = (desk, what) => {
  const choice = findChoice(desk, what);
  return choice && { ...choice, onPlace: unlessGoneOut(desk, choice.onPlace) };
};

// Leads to the choice of a place. In an empty newsletter there is nothing to choose.
export function placeLink(desk, what, text, className) {
  if (desk.issue().items.length) return link(text, desk.path('place', what), className);
  const { onPlace } = choose(desk, what);
  return button(text, () => onPlace(null, false), className);
}

// Shows the newsletter's list with a button at every place where the article could go, so nothing has to be dragged.
export function showPlaces(desk, what) {
  const choice = choose(desk, what);
  // After the page is opened again there is nothing left to place, or the article has to be read first.
  if (!choice) {
    const start = { pasted: ['paste'], heading: ['heading'] }[what] || ['read', what];
    return desk.go(start[0], start[1], { replaces: true });
  }
  const { name, items = desk.issue().items, here = null, canGoInside = true, cancelPath = desk.path(), hint, onPlace, onTakeOut } = choice;
  const pieces = new Map(arrange({ items }, desk.pieces().map(({ article }) => article)).flat().map((piece) => [piece.id, piece]));
  const nameById = (id) => quote(nameOf(pieces.get(id).article));
  const places = findPlaces(items.filter(({ id }) => pieces.has(id)), {
    canGoInside,
    // Where the article is now has to be among the places, even when nothing else is under the one above it.
    isSection: (id) => id === here?.section || isOnlyTitle(pieces.get(id).article),
  });
  const isHere = (place) => here && place.before === here.before && place.inside === here.inside;

  const createPlace = ({ before, inside, section }) => {
    const text = inside ? `Put it here, under ${nameById(section)}` : 'Put it here';
    const el = button(text, () => onPlace(before, inside));
    el.setAttribute('aria-label', `${text}, ${before ? `before ${nameById(before)}` : 'at the end'}`);
    return make('li', { className: `place${inside ? ' is-inside' : ''}` }, el);
  };
  const createRow = (name, inside, ...content) =>
    make('li', { className: `row${inside ? ' is-inside' : ''}` }, make('div', { className: 'row-name' }, strong(name)), ...content);
  const createItem = ({ id, inside }) => createRow(nameOf(pieces.get(id).article), inside);
  const present = here && createRow(`${name} is here now`, here.inside, row(button('Take it out of the newsletter', onTakeOut)));
  present?.classList.add('is-here');
  const draw = (place) => {
    if (place.item) return createItem(place.item);
    return isHere(place) ? present : createPlace(place);
  };

  desk.setBar(backToNewsletter(desk));
  desk.setSide(
    heading(`Where should ${name} go?`),
    hint && paragraph(hint),
    row(
      !(here && isHere(places.at(-1))) && button('Put it at the end', () => onPlace(null, false), here ? '' : 'primary'),
      link('Cancel', cancelPath)),
    make('ol', { className: 'outline is-choosing' }, places.map(draw)));
  desk.showNewsletter();
  if (!here) return;
  desk.scrollPreviewTo(what);
  if (present.getBoundingClientRect().bottom > window.innerHeight) present.scrollIntoView({ block: 'center' });
}

// Goes on to the choice of a place, or puts the pieces straight into an empty newsletter.
export const place = (desk, what, given) => {
  desk.toPlace.set(what, given);
  return desk.issue().items.length ? desk.go('place', what) : choose(desk, what).onPlace(null, false);
};

export function showHeading(desk) {
  const [given] = desk.toPlace.get('heading')?.pieces || [];
  const words = make('input', { id: 'heading-words', maxLength: LONGEST.title, autocomplete: 'off', value: given?.fields.title || '' });
  const message = make('p', { className: 'message error', role: 'alert' });
  const next = async (event) => {
    event.preventDefault();
    const title = words.value.trim();
    if (!title) {
      message.textContent = 'Please type the heading first.';
      return words.focus();
    }
    const id = given?.id || createId();
    return place(desk, 'heading', { name: `the heading ${quote(title)}`, text: 'This has been added.', pieces: [{ id, fields: { title }, inside: false }] });
  };
  const add = button('Add this heading', next, 'primary large');
  desk.setBar(backToNewsletter(desk));
  desk.setSide(
    heading('What should the heading say?'),
    paragraph('A heading stands above several articles, for example “Field Trips”. To put an article under it, press “Move” beside the article.'),
    make('div', { className: 'field narrow' },
      make('label', { className: 'label', htmlFor: 'heading-words' }, 'Heading'), words, message),
    row(add, link('Cancel', desk.path())));
  words.addEventListener('keydown', (event) => { if (event.key === 'Enter') add.click(); });
  desk.showNewsletter();
}

export function showOthers(desk) {
  const createCard = (article) =>
    make('li', { className: 'card' },
      make('div', {},
        strong(nameOf({ ...article, body: article.opening })),
        make('p', { className: 'status' }, `${article.isOwn ? 'Yours' : `From ${writerOf(article)}`}, last changed on ${formatDay(article.savedAt)}`)),
      link('Read it', desk.path('read', article.id)));
  const others = desk.others();
  const shelves = SHELVES
    .map(({ name, fits }) => ({ name, articles: others.filter(fits).sort((a, b) => b.savedAt - a.savedAt) }))
    .filter(({ articles }) => articles.length);
  desk.setBar(backToNewsletter(desk));
  desk.setSide(
    heading('Other articles'),
    !shelves.length && paragraph('There are no other articles.'),
    ...shelves.map(({ name, articles }) =>
      make('section', { className: 'others' }, make('h2', {}, name), make('ul', { className: 'cards' }, articles.map(createCard)))));
  desk.showNewsletter();
}
