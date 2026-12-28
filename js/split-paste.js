import { cleanArticleBody, cleanWithNumbers, linkAddresses, separateBlocks, unwrapLinks } from './article.js';
import { beginsWithDate } from './dates.js';
import { renameElement, wrapBetween } from './dom.js';
import { splitAt, tidyPasted } from './pasted.js';
import { parse, tidy, wordsIn } from './text.js';

const MONTH_AND_YEAR = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*,?\s+(?:19|20)\d\d\b/i;

const OUR_NAME = /\b(?:cnps|marin|chapter|california|native|plant|society|news|the|of)\b/gi;

const HEADINGS = ['H1', 'H2', 'H3'];

const LONGEST_TITLE = 100;
const LONGEST_HEADING = 200;

const isBlank = (node) => node.nodeName !== 'HR' && !node.textContent.trim();

// Any other heading at the top without text belongs to the first section.
const namesNewsletter = (title) =>
  /newsletter/i.test(title) || (MONTH_AND_YEAR.test(title) && !/[a-z]/i.test(title.replace(MONTH_AND_YEAR, '').replace(OUR_NAME, '')));

const htmlOf = (node) => {
  const holder = document.createElement('div');
  holder.append(node.cloneNode(true));
  return holder.innerHTML;
};

// Whoever makes a line bold often includes the line break behind it. Afterwards it stands between two bold parts.
const freeLineBreaks = (paragraph) =>
  [...paragraph.querySelectorAll('strong, em, a')].filter((el) => el.querySelector('br')).reverse().forEach((el) => {
    wrapBetween(el, 'br', () => el.cloneNode(false));
    el.replaceWith(...el.childNodes);
  });

// In the text of many emails, two line breaks stand between two paragraphs.
function splitAtGaps(paragraph) {
  // By turns those with words, and those with nothing but line breaks and spaces.
  const runs = [...paragraph.childNodes]
    .reduce(([run, ...earlier], node) => (run && isBlank(run[0]) === isBlank(node) ? [[...run, node], ...earlier] : [[node], run, ...earlier].filter(Boolean)), [])
    .reverse();
  const isGap = (run, i) => isBlank(run[0]) && (i === 0 || i === runs.length - 1 || run.filter(({ nodeName }) => nodeName === 'BR').length > 1);
  const parts = splitAt(runs, (run) => isGap(run, runs.indexOf(run)));
  paragraph.replaceWith(...parts.map((part) => {
    const el = paragraph.cloneNode(false);
    el.append(...part.flat());
    return el;
  }));
}

// A whole paragraph is sometimes given the look of a heading. It is text all the same.
const lowerLongHeadings = (body) =>
  [...body.querySelectorAll(HEADINGS.join())]
    .filter((heading) => tidy(heading.textContent).length > LONGEST_HEADING)
    .forEach((heading) => renameElement(heading, 'p'));

const isBoldTitle = (nodes) => {
  const text = tidy(nodes.map(({ textContent }) => textContent).join(''));
  return text.length > 0 && text.length <= LONGEST_TITLE && !beginsWithDate(text)
    && nodes.every((node) => isBlank(node) || node.nodeName === 'STRONG');
};

const isTitleLine = (line) => isBoldTitle([...parse(cleanWithNumbers(line.outerHTML)).firstElementChild.childNodes]);

const titleOf = (heading) => wordsIn(heading.innerHTML);

// In most emails, and in many documents, a title is no more than a line in bold.
function raiseBoldTitles(body) {
  body.querySelectorAll(':scope > p').forEach((paragraph) => {
    const nodes = [...paragraph.childNodes];
    const end = nodes.findIndex(({ nodeName }) => nodeName === 'BR');
    const line = end < 0 ? nodes : nodes.slice(0, end);
    if (!isBoldTitle(line)) return;
    const title = document.createElement('h2');
    title.append(...line);
    paragraph.before(title);
    if (end >= 0) paragraph.firstChild.remove();
    if (isBlank(paragraph)) paragraph.remove();
  });
}

// Turns a pasted newsletter into pieces: a Heading 1 or 2 starts one, and a Heading 3 starts one inside it.
// A single Heading 1 is often the name of the newsletter. Where there are more of them, a Heading 2 also starts one inside.
export function splitPaste(html) {
  const body = parse(linkAddresses(unwrapLinks(cleanWithNumbers(tidyPasted(html, isTitleLine)))));
  separateBlocks(body);
  body.querySelectorAll(':scope > p').forEach(freeLineBreaks);
  body.querySelectorAll(':scope > p').forEach(splitAtGaps);
  lowerLongHeadings(body);
  const headings = [...body.querySelectorAll(HEADINGS.join())];
  if (headings.every((heading) => namesNewsletter(titleOf(heading)))) raiseBoldTitles(body);
  const largest = [...body.children].filter((node) => node.nodeName === 'H1' && !namesNewsletter(titleOf(node)));
  const smaller = largest.length > 1 ? ['H2', 'H3'] : ['H3'];
  const pieces = [...body.children].reduce((found, node) => {
    if (HEADINGS.includes(node.nodeName)) {
      return [...found, { title: titleOf(node), body: '', inside: smaller.includes(node.nodeName) && found.length > 0 }];
    }
    const last = found.at(-1) || { title: '', body: '', inside: false };
    return [...found.slice(0, -1), { ...last, body: last.body + htmlOf(node) }];
  }, []);
  const [first, ...rest] = pieces;
  const hasName = first && !first.body && rest.length > 0 && namesNewsletter(first.title);
  return {
    name: hasName ? first.title : '',
    pieces: (hasName ? rest : pieces).map((piece, i) => ({ ...piece, body: cleanArticleBody(piece.body), inside: piece.inside && i > 0 })),
  };
}
