import { renameElement, wrapBetween } from './dom.js';
import { parse, tidy } from './text.js';

const LINES = 'div, p, h1, h2, h3, h4, h5, h6';
const BLOCKS = `${LINES}, ul, ol, table, blockquote, hr`;
// Whatever stands in one of these belongs to it, however many lines it takes up.
const HOMES = 'p, li, h1, h2, h3';
// Web pages have many names for something that begins on a line of its own, and can give the same look to others.
const LIKE_DIV = 'address, article, aside, center, dd, dl, dt, figcaption, figure, footer, header, main, nav, section, summary';
const INLINE = 'a, b, em, i, label, small, span, strong, time';
const LOOKS_LIKE_DIV = /^(?:block|flex|grid|list-item|table)$/;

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

// The newsletter has no tables, so each row becomes a line. A cell with more than one line in it is there for the layout.
function rowsToLines(body) {
  const create = (tagName) => body.ownerDocument.createElement(tagName);
  const lineOf = (cell) =>
    [...cell.querySelectorAll(LINES)].find((block) => !block.querySelector(BLOCKS) && tidy(block.textContent) === tidy(cell.textContent));
  // Tables inside of others come first.
  [...body.querySelectorAll('tr')].reverse().forEach((row) => {
    const cells = [...row.children].filter((cell) => cell.textContent.trim());
    cells.forEach((cell) => wrapBetween(cell, BLOCKS, () => create('p')));
    if (cells.length < 2 || !cells.every(lineOf)) return;
    const [cell, pictures, line] = ['td', 'p', 'p'].map(create);
    cells.forEach((other, i) => line.append(...(i ? [', '] : []), ...lineOf(other).childNodes));
    // Those that had a cell to themselves.
    pictures.append(...row.querySelectorAll('img'));
    cell.append(...(pictures.children.length ? [pictures] : []), line);
    row.replaceChildren(cell);
  });
}

function namesToDivs(body) {
  body.querySelectorAll(LIKE_DIV).forEach((el) => renameElement(el, 'div'));
  [...body.querySelectorAll(INLINE)].filter((el) => LOOKS_LIKE_DIV.test(el.style.display)).forEach((el) => {
    const div = body.ownerDocument.createElement('div');
    el.before(div);
    div.append(el);
  });
}

// The cleaner drops div tags, which would join the lines of a list item or a heading.
function divsToLines(body) {
  const create = (tagName) => body.ownerDocument.createElement(tagName);
  const homeOf = (el) => el.parentElement.closest(HOMES);
  const findInner = () => [...body.querySelectorAll('div')].filter(homeOf);
  // Words beside a div are a line as well.
  new Set(findInner().map((div) => div.parentElement)).forEach((parent) => wrapBetween(parent, BLOCKS, () => create('div')));
  new Set(findInner().map(homeOf)).forEach((home) => {
    const isLine = (el) => el?.localName === 'div';
    const blocks = [...home.querySelectorAll(BLOCKS)]
      .filter((el) => homeOf(el) === home && (!isLine(el) || (!el.querySelector(BLOCKS) && el.textContent.trim())));
    blocks.forEach((el, i) => {
      if (isLine(el) && isLine(blocks[i - 1]) && blocks[i - 1].lastChild.nodeName !== 'BR') el.before(create('br'));
    });
  });
}

// Email programs use a div for each line, and the cleaner drops div tags, which would join the lines.
function divsToParagraphs(body) {
  [...body.querySelectorAll('div')]
    .filter((div) => !div.querySelector(BLOCKS) && !div.closest(HOMES))
    .forEach((div) => {
      const style = styleOf(div);
      renameElement(div, 'p').setAttribute('style', style);
    });
}

const LONGEST_LINE = 60;

const isLine = (el) => el.localName === 'p' && !el.querySelector('img');

const isEmptyLine = (el) => isLine(el) && !el.textContent.trim();

const linesOf = (el) => {
  const copy = el.cloneNode(true);
  copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return copy.textContent.trim().split('\n');
};

const isVerse = (el) => isLine(el) && !isEmptyLine(el) && linesOf(el).every((line) => line.trim().length <= LONGEST_LINE);

const isOneLine = (el) => isVerse(el) && !el.querySelector('br');

const addLine = (verse, el) => {
  verse.append(el.ownerDocument.createElement('br'), ...el.childNodes);
  el.remove();
  return verse;
};

export const splitAt = (items, isBorder) =>
  items
    .reduce(([group, ...earlier], item) => (isBorder(item) ? [[], group, ...earlier] : [[...group, item], ...earlier]), [[]])
    .filter((group) => group.length)
    .reverse();

// Whether a pasted text shows which of its lines belong together: some have an empty one between them, or are several in one paragraph.
export const isDivided = (html) => {
  const groups = splitAt([...parse(html).querySelectorAll('p')], isEmptyLine);
  return groups.length > 1 || !groups.flat().every(isOneLine);
};

// In a poem every line is a paragraph, and an empty one separates the verses. Without the empty ones all lines would look alike,
// so the lines of a verse become one paragraph. Paragraphs that are known to be whole, because they came with the article
// or were divided before they were pasted, stay as they are. But a poem goes on growing: when all that came with the article
// are verses, a new line belongs to the one right above it. "standsApart" tells which lines are titles.
export function joinVerses(container, { whole = [], pasted = [], standsApart = () => false } = {}) {
  const isWhole = (el) => whole.includes(el) || pasted.includes(el);
  const left = whole.filter((el) => !isEmptyLine(el));
  const isPoem = left.every(isVerse) && left.some((el) => !isOneLine(el));
  // Outside of a poem, a whole paragraph without any words left is not there to separate anything.
  const parts = splitAt([...container.children], (el) => isEmptyLine(el) && (isPoem || !isWhole(el)));
  if (!isPoem && parts.length < 2) return;
  const isJoined = isPoem ? (group) => group.every(isVerse) : (group) => group.every((el) => isOneLine(el) && !isWhole(el));
  parts
    .flatMap((part) => splitAt(part, (el) => !isLine(el) || (isOneLine(el) && standsApart(el))))
    .filter(isJoined)
    .forEach((group) => group.reduce((verse, el) => (isWhole(el) || !isOneLine(el) ? el : addLine(verse, el))));
}

const endsWithBreak = (el) => {
  const last = [...el.childNodes].filter((node) => node.nodeName === 'BR' || node.textContent.trim()).at(-1);
  return last?.nodeName === 'BR' || (last?.nodeType === Node.ELEMENT_NODE && endsWithBreak(last));
};

// When several lines are pasted behind a word, browsers leave all but the first outside of the paragraph, right below it.
// When they are pasted in front of a word, all but the last are right above it, and end with a line break.
export function joinLooseLines(loose) {
  const isFilled = (el) => el && isLine(el) && !isEmptyLine(el);
  loose.filter((el) => el.parentElement && isFilled(el)).forEach((el) => {
    const [above, below] = [el.previousElementSibling, el.nextElementSibling];
    if (!endsWithBreak(el)) {
      if (isFilled(above)) addLine(above, el);
    } else if (isFilled(below)) {
      below.prepend(...el.childNodes);
      el.remove();
    }
  });
}

// Every program puts its own kind of markup on the clipboard. This turns it into headings, paragraphs and lists, still to be cleaned.
export function tidyPasted(html, standsApart) {
  const body = parse(html);
  body.querySelectorAll('style, script, title').forEach((el) => el.remove());
  body.querySelectorAll('p.MsoTitle').forEach((line) => renameElement(line, 'h1'));
  // This only says that the words come from an earlier email.
  body.querySelectorAll('blockquote[type="cite"], blockquote.gmail_quote').forEach((quote) => renameElement(quote, 'div'));
  body.querySelectorAll('p[role="heading"]').forEach((line) => renameElement(line, `h${Math.min(Number(line.getAttribute('aria-level')) || 3, 3)}`));
  namesToDivs(body);
  buildWordLists(body);
  joinLists(body);
  rowsToLines(body);
  divsToLines(body);
  divsToParagraphs(body);
  new Set([...body.querySelectorAll('p')].map((line) => line.parentElement)).forEach((parent) => {
    // Words beside paragraphs are a line as well.
    if (!parent.matches('li')) wrapBetween(parent, BLOCKS, () => body.ownerDocument.createElement('p'));
    joinVerses(parent, { standsApart });
  });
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
