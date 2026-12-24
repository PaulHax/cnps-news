import { cleanHTML } from './html-cleaner.js';

const BLOCK_TAGS = ['P', 'H1', 'H2', 'H3', 'UL', 'OL', 'BLOCKQUOTE', 'HR'];
const BLOCK_SELECTOR = 'div, p, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, hr';

const parse = (html) => new DOMParser().parseFromString(html, 'text/html').body;

export const escapeHTML = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const textToHTML = (text) =>
  text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .filter((paragraph) => paragraph.trim())
    .map((paragraph) => `<p>${escapeHTML(paragraph.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('');

function renameElement(el, tagName) {
  const renamed = el.ownerDocument.createElement(tagName);
  renamed.append(...el.childNodes);
  el.replaceWith(renamed);
  return renamed;
}

// Email clients use a div per line, and the cleaner drops div tags, which would join the lines.
function divsToParagraphs(html) {
  const body = parse(html);
  [...body.querySelectorAll('div')]
    .filter((div) => !div.querySelector(BLOCK_SELECTOR) && !div.closest('p, li, h1, h2, h3'))
    .forEach((div) => {
      const style = div.getAttribute('style') || '';
      renameElement(div, 'p').setAttribute('style', style);
    });
  return body.innerHTML;
}

function wrapLooseText(body) {
  let paragraph = null;
  for (const node of [...body.childNodes]) {
    if (BLOCK_TAGS.includes(node.nodeName)) {
      paragraph = null;
      continue;
    }
    if (!paragraph) {
      paragraph = body.ownerDocument.createElement('p');
      node.before(paragraph);
    }
    paragraph.append(node);
  }
}

// H1 and H2 start a new article in the newsletter, so headings inside an article are H3.
export function cleanArticleBody(html) {
  const body = parse(cleanHTML(divsToParagraphs(html)));
  body.querySelectorAll('h1, h2').forEach((heading) => renameElement(heading, 'h3'));
  wrapLooseText(body);
  [...body.children].filter((el) => el.tagName !== 'HR' && !el.textContent.trim()).forEach((el) => el.remove());
  return body.innerHTML;
}

export const articleToHTML = ({ title, body }) => `<h2>${escapeHTML(title)}</h2>${body}`;

export const getLinks = (body) =>
  [...parse(body).querySelectorAll('a[href]')].map((a) => ({
    text: a.textContent.trim(),
    href: a.getAttribute('href'),
  }));

export function articleToText(body) {
  const root = parse(body);
  root.querySelectorAll('a[href]').forEach((a) => a.append(` (${a.getAttribute('href')})`));
  root.querySelectorAll('hr').forEach((hr) => hr.append('---'));
  root.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  root.querySelectorAll('li').forEach((li) => {
    li.prepend('- ');
    li.append('\n');
  });
  return [...root.children].map((el) => el.textContent.trim()).join('\n\n');
}

export function normalizeUrl(input) {
  const url = input.trim();
  if (/^(https?:\/\/|mailto:|tel:)\S+$/i.test(url)) return url;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(url)) return `mailto:${url}`;
  if (/^[^\s:/]+\.[^\s:/]+(\/\S*)?$/.test(url)) return `https://${url}`;
  return '';
}
