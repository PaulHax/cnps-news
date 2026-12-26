import { renameElement } from './dom.js';
import { cleanHTML } from './html-cleaner.js';
import { tidyPasted } from './pasted.js';
import { parse } from './text.js';

const BLOCK_TAGS = ['P', 'H1', 'H2', 'H3', 'UL', 'OL', 'BLOCKQUOTE', 'HR'];

export const escapeHTML = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const textToHTML = (text) =>
  text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .filter((paragraph) => paragraph.trim())
    .map((paragraph) => `<p>${escapeHTML(paragraph.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('');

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

// Outlook, Google and Facebook replace links with their own tracking address, which carries the real one inside.
const REDIRECTS = [
  { host: /(^|\.)safelinks\.protection\.outlook\.com$/, parameters: ['url'] },
  { host: /(^|\.)google\.[a-z.]+$/, path: '/url', parameters: ['q', 'url'] },
  { host: /^lm?\.facebook\.com$/, parameters: ['u'] },
];

function toURL(address) {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

function unwrapLink(href) {
  const proofpoint = href.match(/^https:\/\/urldefense\.com\/v3\/__(.+?)__;/)?.[1];
  const url = toURL(href);
  const redirect = url && REDIRECTS.find(({ host, path }) => host.test(url.hostname) && (!path || url.pathname === path));
  const target = proofpoint || redirect?.parameters.map((name) => url.searchParams.get(name)).find(Boolean);
  return /^https?:\/\//i.test(target || '') ? target : href;
}

const unwrapAddresses = (body) =>
  body.querySelectorAll('a[href]').forEach((a) => a.setAttribute('href', unwrapLink(a.getAttribute('href'))));

export function unwrapLinks(html) {
  const body = parse(html);
  unwrapAddresses(body);
  return body.innerHTML;
}

const ADDRESS = /(?:https?:\/\/|www\.)[^\s<>"]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;

// Punctuation after an address belongs to the sentence, unless it closes a bracket inside the address.
function trimAddress(text) {
  const trimmed = text.replace(/[.,;:!?'"\u2019\u201d]+$/, '');
  const hasExtraBracket = trimmed.endsWith(')') && trimmed.split(')').length > trimmed.split('(').length;
  return hasExtraBracket ? trimAddress(trimmed.slice(0, -1)) : trimmed;
}

function linkAddressesInText(node) {
  const { ownerDocument, data } = node;
  let end = 0;
  const pieces = [...data.matchAll(ADDRESS)].flatMap(({ 0: match, index }) => {
    const address = trimAddress(match);
    const href = normalizeUrl(address);
    if (!href) return [];
    const anchor = ownerDocument.createElement('a');
    Object.entries({ href, target: '_blank', rel: 'noopener' }).forEach(([name, value]) => anchor.setAttribute(name, value));
    anchor.textContent = address;
    const before = data.slice(end, index);
    end = index + address.length;
    return [before, anchor];
  });
  if (pieces.length) node.replaceWith(...pieces, data.slice(end));
}

// A web or email address typed as ordinary text becomes a link.
export function linkAddresses(html) {
  const body = parse(html);
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  texts.filter((node) => !node.parentElement.closest('a')).forEach(linkAddressesInText);
  return body.innerHTML;
}

// H1 and H2 start a new article in the newsletter, so headings inside an article are H3.
export function cleanArticleBody(html) {
  const body = parse(cleanHTML(html, { ALLOWED_ATTR: ['href', 'target', 'rel', 'start'], ALLOW_ARIA_ATTR: false }));
  body.querySelectorAll('h1, h2').forEach((heading) => renameElement(heading, 'h3'));
  // Paragraphs that were pasted into a heading would all be printed as one.
  body.querySelectorAll('h3').forEach((heading) => { if (heading.querySelector(BLOCK_TAGS.join())) heading.replaceWith(...heading.childNodes); });
  // Word marks places in a text with links that lead nowhere.
  body.querySelectorAll('a:not([href])').forEach((mark) => mark.replaceWith(...mark.childNodes));
  body.querySelectorAll('li').forEach((item) => { if (!item.textContent.trim()) item.remove(); });
  unwrapAddresses(body);
  wrapLooseText(body);
  [...body.children].filter((el) => el.tagName !== 'HR' && !el.textContent.trim()).forEach((el) => el.remove());
  return body.innerHTML;
}

// For text from another program.
export const cleanPastedBody = (html) => cleanArticleBody(tidyPasted(html));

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
  if (/^[^\s:/]+\.[a-z][^\s:/]*(\/\S*)?$/i.test(url)) return `https://${url}`;
  return '';
}
