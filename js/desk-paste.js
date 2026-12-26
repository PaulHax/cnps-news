import { createId } from './api.js';
import { nameOf, writerOf } from './checks.js';
import { compareVersions, createLegend } from './comparison.js';
import { addPieces, backToNewsletter, describeKept, place, unlessGoneOut } from './desk-add.js';
import { make } from './dom.js';
import { createFilePicker } from './file-picker.js';
import { pickItems, without } from '../shared/outline.js';
import { button, heading, link, paragraph, row } from './parts.js';
import { findMissing, isSameOrder, markOf, matchPieces, mergeItems } from './paste-again.js';
import { countPictures } from './pasted.js';
import { splitPaste } from './split-paste.js';
import { listNames, plural, quote } from './text.js';
import { readWordHTML } from './word-file.js';

const WORDS = ['title', 'body'];
const LONGEST_LIST = 4;

const wordsOf = (source) => Object.fromEntries(WORDS.map((name) => [name, source[name]]));

const toRequest = ({ id, inside, mark, ...words }) => ({ id, fields: wordsOf(words), inside, pasted: mark });

const were = (count) => `${plural(count, 'article')} ${count === 1 ? 'was' : 'were'}`;

const nameOfPasted = (piece) => nameOf({ ...piece, kind: 'article' });

// Words that the editor or a writer has changed since are not replaced unless the editor asks for it.
const describeDifferent = ({ article, pasted }) => {
  if (!article.isOwn) return { isTicked: false, note: `This one is from ${writerOf(article)}. Tick it to use the pasted words instead.` };
  if (!pasted) return { isTicked: false, note: 'You wrote this one here. Tick it to use the pasted words instead.' };
  if (pasted !== markOf(article)) return { isTicked: false, note: 'You have changed this one here since you pasted it. Tick it to use the pasted words instead.' };
  return { isTicked: true, note: 'Different from the one in the newsletter, and will take its place.' };
};

// Opens in place of the button that asks for it.
const createDifference = ({ piece, item: { article } }) => {
  const open = () => {
    const differences = compareVersions(article, { ...article, ...wordsOf(piece) }, WORDS);
    const panel = make('div', { className: 'others', tabIndex: -1 },
      createLegend('Pasted words look like this.', 'Words they would replace look like this.'),
      ...(differences.length ? differences : [paragraph('Only the look of the text or a link is different.')]));
    el.replaceWith(panel);
    panel.focus({ preventScroll: true });
  };
  const el = button('See what is different', open);
  el.setAttribute('aria-label', `See what is different in ${quote(nameOfPasted(piece))}`);
  return el;
};

const createChoice = (match, { isTicked, note }) => {
  const { piece, item } = match;
  const tick = make('input', { type: 'checkbox', checked: isTicked });
  const element = make('li', { className: piece.inside ? 'is-inside' : '' },
    make('label', { className: 'choice' }, tick, make('span', {}, nameOfPasted(piece), note && make('span', { className: 'hint' }, note))),
    item && createDifference(match));
  return { ...match, element, isTicked: () => tick.checked };
};

const describeFound = (added, different, same) => {
  const are = (count, one, many = one) => count > 0 && `${count} ${count === 1 ? `is ${one}` : `are ${many}`}`;
  return `${listNames([
    are(added, 'new'),
    are(different, 'different from the one in the newsletter', 'different from the ones in the newsletter'),
    are(same, 'the same as before'),
  ].filter(Boolean))}.`;
};

const describeMissing = (missing) => {
  if (!missing.length) return '';
  const names = missing.length > LONGEST_LIST ? `${missing.length} articles in the newsletter` : listNames(missing.map(({ article }) => quote(nameOf(article))));
  return missing.length === 1
    ? `${names} is not in what you pasted this time. It stays in the newsletter.`
    : `${names} are not in what you pasted this time. They stay in the newsletter.`;
};

const describeDone = (added, replaced, kept) =>
  [
    added + replaced > 0 && `${[added && `${were(added)} added`, replaced && `${were(replaced)} replaced`].filter(Boolean).join(', and ')}.`,
    kept.length > 0 && describeKept(kept),
  ].filter(Boolean).join(' ');

const describePictures = (count) =>
  count > 0 && paragraph(`${count === 1 ? 'A picture was' : `${count} pictures were`} left out. Add photos to an article afterwards, with “Add a photo”.`);

// Adds what is new beside the articles it follows, and gives the others their new words. Undo takes all of it back.
const merge = async (desk, matches, chosen, title) => {
  const isWanted = (match) => chosen.some(({ piece }) => piece === match.piece);
  const added = matches.filter((match) => !match.item && isWanted(match));
  const replaced = matches.filter((match) => match.item && isWanted(match));
  if (title && !desk.issue().title.trim()) desk.setTitle(title);
  if (added.length) await addPieces(desk, added.map(({ piece }) => toRequest(piece)), null);
  const words = await desk.replaceWords(replaced.map(({ piece, item }) => ({ id: item.id, before: wordsOf(item.article), after: wordsOf(piece) })));
  const isReplaced = ({ item }) => words.some(({ id }) => id === item.id);
  const kept = replaced.filter((match) => !isReplaced(match)).map(({ item }) => nameOf(item.article));
  const marks = new Map(replaced.filter(isReplaced).map(({ piece, item }) => [item.id, piece.mark]));
  const { items } = desk.issue();
  const before = without(items, items.filter(({ id }) => added.some(({ piece }) => piece.id === id)));
  const pasted = matches.map((match) => ({
    id: (match.item || match.piece).id, inside: match.piece.inside, isKept: false, pasted: match.piece.mark, isWanted: isWanted(match),
  }));
  const after = mergeItems(before, pasted).map((item) => (marks.has(item.id) ? { ...item, pasted: marks.get(item.id) } : item));
  const [{ piece, item }] = chosen;
  desk.changeItems(after, { id: (item || piece).id, text: describeDone(added.length, words.length, kept), before, words });
  matches.filter(isWanted).forEach((match) => desk.openSectionOf((match.item || match.piece).id));
  desk.go('', '', { replaces: true });
};

export function showPasting(desk) {
  const result = make('div', { className: 'others' });
  const found = make('p', { className: 'visually-hidden', role: 'status' });
  const box = make('div', {
    className: 'paste-box', contentEditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': 'paste-label',
  });

  const createButton = (text, choices, action) => {
    const message = make('p', { className: 'message error', role: 'alert' });
    const add = async () => {
      const chosen = choices.filter(({ isTicked }) => isTicked());
      message.textContent = chosen.length ? '' : 'Please tick at least one article.';
      if (chosen.length) await action(chosen);
    };
    return [row(button(text, add, 'primary large')), message];
  };

  const createList = (choices) => make('ul', { className: 'tick-list' }, choices.map(({ element }) => element));

  const showNew = (matches, title) => {
    const choices = matches.map((match) => createChoice(match, { isTicked: true }));
    const add = (chosen) => {
      const isOne = chosen.length === 1;
      return place(desk, 'pasted', {
        name: isOne ? 'the article' : `these ${chosen.length} articles`,
        text: isOne ? 'This has been added.' : `These ${chosen.length} articles have been added.`,
        title,
        pieces: pickItems(matches.map(({ piece }) => piece), ({ id }) => chosen.some(({ piece }) => piece.id === id)).map(toRequest),
      });
    };
    return [paragraph('Take away the tick from any that you do not want.'), createList(choices), ...createButton('Add these articles', choices, add)];
  };

  // Only what is new or different needs a decision.
  const showAgain = (matches, title, items) => {
    const isSame = ({ piece, item }) => item && [item.pasted, markOf(item.article)].includes(piece.mark);
    const open = matches.filter((match) => !isSame(match));
    const choices = open.map((match) => createChoice(match, match.item ? describeDifferent(match.item) : { isTicked: true, note: 'New' }));
    const missing = describeMissing(findMissing(matches, items));
    const added = open.filter(({ item }) => !item).length;
    const isMoved = !isSameOrder(matches, items);
    return [
      paragraph(open.length ? describeFound(added, open.length - added, matches.length - open.length) : 'All of it is in the newsletter already.'),
      choices.length > 0 && createList(choices),
      missing && paragraph(missing),
      isMoved && paragraph('The order in the newsletter stays as it is. To change it, press “Move” beside an article.'),
      ...(choices.length
        ? createButton('Put these in the newsletter', choices, unlessGoneOut(desk, (chosen) => merge(desk, matches, chosen, title)))
        : [row(link('Back to the newsletter', desk.path(), 'primary large'))]),
    ];
  };

  const showResult = (html) => {
    const { name, pieces } = splitPaste(html);
    if (!pieces.length) {
      found.textContent = 'There were no words in what you pasted.';
      return result.replaceChildren(paragraph(found.textContent, ' Copy it again, then paste it here.'));
    }
    // The list of upcoming events makes itself, so no pasted words can take its place.
    const items = desk.pieces().filter(({ article }) => article.kind !== 'dates');
    const matches = matchPieces(pieces.map(({ title, body, inside }) => ({ id: createId(), title, body, inside })), items);
    const isAgain = matches.some(({ item }) => item);
    found.textContent = `This has ${plural(pieces.length, 'article')} in it`;
    result.replaceChildren(...[
      make('h2', {}, found.textContent),
      pieces.length === 1 && !isAgain && paragraph('If there should be more, make the title of each article bold. Then copy and paste it again.'),
      describePictures(countPictures(html)),
      ...(isAgain ? showAgain(matches, name, items) : showNew(matches, name)),
    ].filter(Boolean));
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
      box,
      found),
    result);
  desk.showNewsletter();
}
