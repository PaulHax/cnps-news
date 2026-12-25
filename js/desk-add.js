import { call, createId } from './api.js';
import { nameOf, writerOf } from './checks.js';
import { formatDay } from './dates.js';
import { make } from './dom.js';
import { createFilePicker } from './file-picker.js';
import { findPlaces, groupOf, insertBefore, takeOut, without } from './outline.js';
import { button, heading, link, paragraph, row, strong } from './parts.js';
import { countPictures } from './pasted.js';
import { arrange, isOnlyTitle } from './pieces.js';
import { SHELVES } from './shelf.js';
import { splitPaste } from './split-paste.js';
import { plural, quote } from './text.js';
import { readWordHTML } from './word-file.js';

const NEW_PIECES = {
  new: { name: 'your article', fields: { kind: 'article' } },
  dates: { name: 'the list of upcoming events', fields: { kind: 'dates', title: 'Upcoming Events' } },
};

export const describeTakenOut = (name) => `${quote(name)} was taken out. You can find it again under “See other articles”.`;

const backToNewsletter = (desk) => link('Back to the newsletter', desk.path());

const addPieces = async (desk, pieces, before, text) => {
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
      desk.setArticle((await call('POST', `/api/articles/${id}/approve`, { look })).article);
    } catch (error) {
      if (error.reason !== 'changed-elsewhere') throw error;
      const text = `${writerOf(error.data.article)} changed this just now. Please read it once more.`;
      return desk.go('read', id, { replaces: true, notice: [paragraph(text)] });
    }
    desk.changeItems(insertBefore(desk.issue().items, [{ id, inside, isKept: false }], before, inside), { id, text: 'This has been added.' });
    return desk.go('', '', { replaces: true });
  },
});

const placeAgain = (desk, id) => {
  const { items } = desk.issue();
  const group = groupOf(items, id);
  const under = group.length - 1;
  const name = nameOf(desk.article(id));
  return {
    name: quote(name),
    items: without(items, group),
    canGoInside: !under,
    hint: under > 0 && (under === 1 ? 'The article under it moves along.' : `The ${under} articles under it move along.`),
    onPlace(before, inside) {
      const current = desk.issue().items;
      const moved = groupOf(current, id);
      desk.changeItems(insertBefore(without(current, moved), moved, before, inside), { id, text: 'This has been moved.' });
      desk.go('', '', { replaces: true });
    },
    onTakeOut() {
      desk.changeItems(takeOut(desk.issue().items, id), { id, text: describeTakenOut(name) });
      desk.go('', '', { replaces: true });
    },
  };
};

const choose = (desk, what) => {
  if (what in NEW_PIECES) return placeNew(desk, NEW_PIECES[what]);
  if (desk.toPlace.has(what)) return placeGiven(desk, what);
  if (desk.isListed(what)) return placeAgain(desk, what);
  return desk.seen.has(what) ? placeSent(desk, what) : null;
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
  const { name, items = desk.issue().items, canGoInside = true, cancelPath = desk.path(), hint, onPlace, onTakeOut } = choice;
  const pieces = new Map(arrange({ items }, desk.pieces().map(({ article }) => article)).flat().map((piece) => [piece.id, piece]));
  const nameById = (id) => quote(nameOf(pieces.get(id).article));
  const places = findPlaces(items.filter(({ id }) => pieces.has(id)), { canGoInside, isSection: (id) => isOnlyTitle(pieces.get(id).article) });

  const createPlace = ({ before, inside, section }) => {
    const text = inside ? `Put it here, under ${nameById(section)}` : 'Put it here';
    const el = button(text, () => onPlace(before, inside));
    el.setAttribute('aria-label', `${text}, ${before ? `before ${nameById(before)}` : 'at the end'}`);
    return make('li', { className: `place${inside ? ' is-inside' : ''}` }, el);
  };
  const createItem = ({ id, inside }) =>
    make('li', { className: `row${inside ? ' is-inside' : ''}` }, make('div', { className: 'row-name' }, strong(nameOf(pieces.get(id).article))));

  desk.setBar(backToNewsletter(desk));
  desk.setSide(
    heading(`Where should ${name} go?`),
    hint && paragraph(hint),
    row(
      button('Put it at the end', () => onPlace(null, false), 'primary'),
      onTakeOut && button('Take it out of the newsletter', onTakeOut),
      link('Cancel', cancelPath)),
    make('ol', { className: 'outline is-choosing' }, places.map((place) => (place.item ? createItem(place.item) : createPlace(place)))));
  return desk.showNewsletter();
}

// Goes on to the choice of a place, or puts the pieces straight into an empty newsletter.
const place = (desk, what, given) => {
  desk.toPlace.set(what, given);
  return desk.issue().items.length ? desk.go('place', what) : placeGiven(desk, what).onPlace(null, false);
};

export function showHeading(desk) {
  const [given] = desk.toPlace.get('heading')?.pieces || [];
  const words = make('input', { id: 'heading-words', maxLength: 300, autocomplete: 'off', value: given?.fields.title || '' });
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

export function showPasting(desk) {
  const result = make('div', { className: 'others' });
  const box = make('div', {
    className: 'paste-box', contentEditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': 'paste-label',
  });
  const showResult = (html) => {
    const { name, pieces } = splitPaste(html);
    const pictures = countPictures(html);
    if (!pieces.length) return result.replaceChildren(paragraph('There were no words in what you pasted. Copy it again, then paste it here.'));
    const message = make('p', { className: 'message error', role: 'alert' });
    const choices = pieces.map(({ title, body, inside }) => ({
      piece: { id: createId(), fields: { title, body }, inside },
      tick: make('input', { type: 'checkbox', checked: true }),
    }));
    const add = () => {
      const chosen = choices.filter(({ tick }) => tick.checked).map(({ piece }) => piece);
      if (!chosen.length) return void (message.textContent = 'Please tick at least one article.');
      const isOne = chosen.length === 1;
      return place(desk, 'pasted', {
        name: isOne ? 'the article' : `these ${chosen.length} articles`,
        text: isOne ? 'This has been added.' : `These ${chosen.length} articles have been added.`,
        title: name,
        pieces: chosen,
      });
    };
    result.replaceChildren(
      make('h2', {}, `This has ${plural(pieces.length, 'article')} in it`),
      paragraph('Take away the tick from any that you do not want.'),
      make('ul', { className: 'tick-list' }, choices.map(({ piece, tick }) =>
        make('li', { className: piece.inside ? 'is-inside' : '' },
          make('label', { className: 'choice' }, tick, nameOf({ ...piece.fields, kind: 'article' }))))),
      pictures > 0 && paragraph(`${pictures === 1 ? 'A picture was' : `${pictures} pictures were`} left out. Add photos to an article afterwards, with “Add a photo”.`),
      row(button('Add these articles', add, 'primary large')),
      message);
    return result.scrollIntoView({ block: 'start' });
  };
  box.addEventListener('paste', (event) => {
    event.preventDefault();
    const html = event.clipboardData.getData('text/html');
    const text = event.clipboardData.getData('text/plain');
    box.textContent = 'Pasted. Look below.';
    showResult(html || text.split(/\n\s*\n/).map((block) => make('p', {}, block).outerHTML).join(''));
  });
  desk.setBar(backToNewsletter(desk));
  desk.setSide(
    heading('Paste in several articles'),
    paragraph('Copy a whole newsletter, or a page with several articles, from Word or an email. Then press in the box and paste.'),
    createFilePicker(async (file) => {
      showResult((await readWordHTML(file)).html);
      return `${file.name} has been read. Look below.`;
    }),
    make('div', { className: 'field' },
      make('span', { className: 'label', id: 'paste-label' }, 'Paste here'),
      make('span', { className: 'hint' }, 'Each large heading starts a new article. A smaller one goes under the article above it.'),
      box),
    result);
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
