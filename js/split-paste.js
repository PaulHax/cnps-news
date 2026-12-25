import { linkAddresses, unwrapLinks } from './article.js';
import { cleanHTML } from './html-cleaner.js';
import { tidyPasted } from './pasted.js';
import { parse, tidy } from './text.js';

const MONTH_AND_YEAR = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*,?\s+(?:19|20)\d\d\b/i;

const OUR_NAME = /\b(?:cnps|marin|chapter|california|native|plant|society|news|the|of)\b/gi;

const HEADINGS = ['H1', 'H2', 'H3'];

const isBlank = (node) => node.nodeName !== 'HR' && !node.textContent.trim();

// Any other heading at the top without text belongs to the first section.
const namesNewsletter = (title) =>
  /newsletter/i.test(title) || (MONTH_AND_YEAR.test(title) && !/[a-z]/i.test(title.replace(MONTH_AND_YEAR, '').replace(OUR_NAME, '')));

const htmlOf = (node) => {
  const holder = document.createElement('div');
  holder.append(node.cloneNode(true));
  return holder.innerHTML;
};

// Turns a pasted newsletter into pieces: a Heading 1 or 2 starts one, and a Heading 3 starts one inside it.
export function splitPaste(html) {
  const body = parse(linkAddresses(unwrapLinks(cleanHTML(tidyPasted(html)))));
  const pieces = [...body.childNodes].filter((node) => !isBlank(node)).reduce((found, node) => {
    if (HEADINGS.includes(node.nodeName)) {
      return [...found, { title: tidy(node.textContent), body: '', inside: node.nodeName === 'H3' && found.length > 0 }];
    }
    const last = found.at(-1) || { title: '', body: '', inside: false };
    return [...found.slice(0, -1), { ...last, body: last.body + htmlOf(node) }];
  }, []);
  const [first, ...rest] = pieces;
  const hasName = first && !first.body && rest.length > 0 && namesNewsletter(first.title);
  return {
    name: hasName ? first.title : '',
    pieces: (hasName ? rest : pieces).map((piece, i) => ({ ...piece, inside: piece.inside && i > 0 })),
  };
}
