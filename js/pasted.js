import { renameElement } from './dom.js';
import { parse } from './text.js';

const BLOCKS = 'div, p, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, hr';

const styleOf = (el) => el.getAttribute('style') || '';

const levelOf = (line) => Number(styleOf(line).match(/mso-list:\s*l\d+\s+level(\d+)/i)?.[1] || 0);

const isMarker = (el) => /mso-list:\s*ignore/i.test(styleOf(el));

// Word gives list items as ordinary paragraphs with the bullet or number typed in, and only their style tells them apart.
function buildWordLists(body) {
  let open = []; // The lists being filled, outermost first.
  body.querySelectorAll('p').forEach((line) => {
    if (!levelOf(line)) return;
    if (open[0]?.nextElementSibling !== line) open = [];
    const depth = Math.min(levelOf(line), open.length + 1);
    const marker = [...line.querySelectorAll('span')].find(isMarker);
    const typed = (marker?.textContent || '').trim();
    marker?.remove();
    const tagName = /^\(?(\d+|[a-z]{1,4})[.)]/i.test(typed) ? 'ol' : 'ul';
    const number = parseInt(typed.replace('(', ''), 10);
    const current = open[depth - 1];
    const continues = current?.localName === tagName && !(number === 1 && current.children.length);
    const list = continues ? current : body.ownerDocument.createElement(tagName);
    if (!continues) {
      if (tagName === 'ol' && number > 1) list.start = number;
      const outerItem = open[depth - 2]?.lastElementChild;
      if (outerItem) outerItem.append(list);
      else line.before(list);
    }
    open = [...open.slice(0, depth - 1), list];
    const item = body.ownerDocument.createElement('li');
    item.append(...line.childNodes);
    list.append(item);
    line.remove();
  });
}

const isList = (el) => el?.localName === 'ul' || el?.localName === 'ol';

// Word on the web gives every item a list of its own, and Google Docs puts an inner list beside its item.
function joinLists(body) {
  body.querySelectorAll('ul, ol').forEach((list) => {
    let home = list.previousElementSibling;
    if (!isList(home) || isList(list.parentElement)) return;
    if (list.previousSibling !== home && list.previousSibling.textContent.trim()) return;
    const depth = Number(list.querySelector('li')?.dataset.ariaLevel) || 1;
    for (let level = 1; level < depth; level += 1) {
      const item = home.lastElementChild;
      const inner = [...item.children].filter(isList).pop();
      if (!inner) return void item.append(list);
      home = inner;
    }
    if (home.localName !== list.localName || (list.localName === 'ol' && list.start === 1)) return;
    home.append(...list.children);
    list.remove();
  });
  body.querySelectorAll('ul > ul, ul > ol, ol > ul, ol > ol').forEach((list) => list.previousElementSibling?.append(list));
  body.querySelectorAll('li > p:only-of-type').forEach((line) => line.replaceWith(...line.childNodes));
}

// The newsletter has no tables, so each row becomes a line. A cell holding several paragraphs is there for the layout.
function rowsToLines(body) {
  body.querySelectorAll('tr').forEach((row) => {
    const cells = [...row.children].filter((cell) => cell.textContent.trim());
    if (cells.length < 2 || cells.some((cell) => cell.querySelectorAll(BLOCKS).length > 1)) return;
    const line = body.ownerDocument.createElement('p');
    cells.forEach((cell, i) => line.append(...(i ? [', '] : []), ...(cell.querySelector(BLOCKS) || cell).childNodes));
    const cell = body.ownerDocument.createElement('td');
    cell.append(line);
    row.replaceChildren(cell);
  });
}

// Email programs use a div for each line, and the cleaner drops div tags, which would join the lines.
function divsToParagraphs(body) {
  [...body.querySelectorAll('div')]
    .filter((div) => !div.querySelector(BLOCKS) && !div.closest('p, li, h1, h2, h3'))
    .forEach((div) => {
      const style = styleOf(div);
      renameElement(div, 'p').setAttribute('style', style);
    });
}

const LONGEST_VERSE = 60;

const isEmptyLine = (el) => el.localName === 'p' && !el.textContent.trim() && !el.querySelector('img');

const isVerse = (el) => el.localName === 'p' && !isEmptyLine(el) && !el.querySelector('br, img') && el.textContent.trim().length <= LONGEST_VERSE;

// In a poem every line is a paragraph, and an empty one separates the verses. Without the empty ones all lines would look alike,
// so the lines of a verse become one paragraph. Paragraphs that are known to be whole stay as they are, and empty ones among them separate nothing.
export function joinVerses(container, whole = []) {
  const isGap = (el) => isEmptyLine(el) && !whole.includes(el);
  const groups = [...container.children]
    .reduce(([group, ...earlier], el) => (isGap(el) ? [[], group, ...earlier] : [[...group, el], ...earlier]), [[]])
    .filter((group) => group.length);
  if (groups.length < 2) return;
  groups
    .filter((group) => group.length > 1 && group.every((el) => isVerse(el) && !whole.includes(el)))
    .forEach(([first, ...others]) => others.forEach((el) => {
      first.append(el.ownerDocument.createElement('br'), ...el.childNodes);
      el.remove();
    }));
}

// Every program puts its own kind of markup on the clipboard. This turns it into headings, paragraphs and lists, still to be cleaned.
export function tidyPasted(html) {
  const body = parse(html);
  body.querySelectorAll('p[role="heading"]').forEach((line) => renameElement(line, `h${Math.min(Number(line.getAttribute('aria-level')) || 3, 3)}`));
  buildWordLists(body);
  joinLists(body);
  rowsToLines(body);
  divsToParagraphs(body);
  new Set([...body.querySelectorAll('p')].map((line) => line.parentElement)).forEach((parent) => joinVerses(parent));
  return body.innerHTML;
}

// Tracking dots in emails are pictures one dot wide.
const findPictures = (html) =>
  [...parse(html).querySelectorAll('img')].filter((img) => !['0', '1'].includes(img.getAttribute('width'))).map((img) => img.getAttribute('src') || '');

export const countPictures = (html) => findPictures(html).length;

const toFile = async (address, i) => new File([await (await fetch(address)).blob()], `Picture ${i + 1}`);

// Most programs only say where a picture is on the writer's own computer, which a web page cannot open.
export async function getPastedPictures({ html, files, hasWords }) {
  // Word also attaches a picture of the copied words, so an attached file only counts when there are no words.
  if (!hasWords) return { files: [...files].filter(({ type }) => type.startsWith('image/')), missing: 0 };
  const pictures = findPictures(html);
  const attempts = await Promise.allSettled(pictures.filter((address) => /^(data:image\/|blob:)/i.test(address)).map(toFile));
  const taken = attempts.filter(({ status }) => status === 'fulfilled').map(({ value }) => value);
  return { files: taken, missing: pictures.length - taken.length };
}
