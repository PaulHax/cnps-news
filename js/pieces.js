import { cleanArticleBody, escapeHTML, linkAddresses, normalizeUrl } from './article.js';
import { beginsWithDate, findDates } from './dates.js';
import { DEFAULT_CSS, FONT_FAMILY, generateNewsletterHTML, parseBodyIntoArticles } from './newsletter-template.js';
import { parse, tidy } from './text.js';

const COLUMN_WIDTH = 560;
const SMALL_WIDTH = 260;
const MAX_HEIGHT = 600;
const LONGEST_DATE_LINE = 120;

const PHOTO_CSS = `.photo { margin: 16px 0; }
.photo-small { width: 46%; max-width: ${SMALL_WIDTH}px; margin: 4px 0 12px 20px; }
.photo img { display: block; max-width: 100%; height: auto; margin: 0 auto; border: 0; }
.article-body .photo p { font-family: ${FONT_FAMILY}; color: #333; font-size: 110%; font-style: italic; margin: 6px 0 0; text-align: center; }
`;

export const photoAddress = ({ id }) => new URL(`/photos/${id}.jpg`, location.origin).href;

// Email programs ignore much of CSS, so the size and side are also given as plain attributes.
function photoHTML(photo) {
  const isSmall = photo.size === 'small';
  const { width, height } = { width: photo.width || COLUMN_WIDTH, height: photo.height || 0 };
  const tallest = height ? Math.round((MAX_HEIGHT * width) / height) : COLUMN_WIDTH;
  const shownWidth = Math.min(width, tallest, isSmall ? SMALL_WIDTH : COLUMN_WIDTH);
  const shownHeight = height ? ` height="${Math.round((height * shownWidth) / width)}"` : '';
  const caption = escapeHTML(photo.caption.trim());
  const table = isSmall ? `class="photo photo-small" align="right" width="${shownWidth}"` : 'class="photo" width="100%"';
  // The caption is read aloud by itself, so the picture does not repeat it.
  return `<table ${table} role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center">
<img src="${photoAddress(photo)}" alt="${caption ? '' : 'Photo'}" width="${shownWidth}"${shownHeight} />${caption ? `<p>${caption}</p>` : ''}
</td></tr></table>`;
}

export const countBlocks = (body) => parse(body).children.length;

// A photo's place is the number of paragraphs before it, and one without a place goes last.
// A small photo stands beside the text that follows it, so it needs a paragraph after it.
export const placeOf = ({ place = Infinity, size }, count) => Math.min(place, size === 'small' ? Math.max(count - 1, 0) : count);

const linesOf = (block) => block.innerHTML.split(/<br\s*\/?>/i).map((html) => parse(html));

const lettersOf = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Pasted text often begins with the title, which is printed above it already. An empty paragraph in its place keeps the photos where they are.
function withoutTitle(blocks, title) {
  const [first, ...others] = blocks;
  if (!first?.matches('p, h3')) return blocks;
  const [line, ...lines] = linesOf(first);
  if (!lettersOf(title) || lettersOf(line.textContent) !== lettersOf(title)) return blocks;
  const rest = first.ownerDocument.createElement('p');
  rest.innerHTML = lines.map(({ innerHTML }) => innerHTML).join('<br>');
  return [rest, ...others];
}

function withPhotos({ title, photos }, body) {
  const blocks = withoutTitle([...parse(body).children], title).map((block) => (block.textContent.trim() || block.matches('hr') ? block.outerHTML : ''));
  return [...blocks, '']
    .map((block, i) => photos.filter((photo) => placeOf(photo, blocks.length) === i).map(photoHTML).join('') + block)
    .join('');
}

const linked = (text) => linkAddresses(escapeHTML(text.trim()));

function linkHTML(address, words) {
  const href = normalizeUrl(address);
  return href && `<a href="${escapeHTML(href)}" target="_blank" rel="noopener">${words}</a>`;
}

const paragraph = (lines) => (lines.some(Boolean) ? `<p>${lines.filter(Boolean).join('<br>')}</p>` : '');

const eventDetailsHTML = ({ when, leader, where }) =>
  paragraph([
    when.trim() && `<strong><em>${escapeHTML(when.trim())}</em></strong>`,
    leader.trim() && `Leader: ${linked(leader)}`,
    where.trim() && `Location: ${linked(where)}`,
  ]);

const eventLinksHTML = ({ readMore, signUp }) =>
  paragraph([
    linkHTML(readMore, 'Read more'),
    linkHTML(signUp, 'Sign up') || (signUp.trim() && `To sign up: ${linked(signUp)}`),
  ]);

// Contributors often type their own name at the top, and it should not then appear twice.
function bylineHTML({ author, subtitle }, body) {
  const name = author.trim();
  const isInText = `${subtitle} ${parse(body).textContent.slice(0, 400)}`.toLowerCase().includes(name.toLowerCase());
  return name && !isInText ? `<p><em>By ${escapeHTML(name)}</em></p>` : '';
}

const subtitleHTML = ({ subtitle }) => (subtitle.trim() ? `<p><em>${escapeHTML(subtitle.trim())}</em></p>` : '');

const boldStart = (line) => {
  const nodes = [...line.childNodes];
  const end = nodes.findIndex((node) => node.textContent.trim() && !['STRONG', 'EM'].includes(node.nodeName));
  return nodes.slice(0, end < 0 ? nodes.length : end).map((node) => node.textContent).join('');
};

// A bare "1/2" in ordinary text is more often a half than a day in January.
const isDate = ({ isBare, weekday }) => !isBare || weekday >= 0;

// Pasted events have no separate date field, but give the date in bold, or at the start of a line near the top.
function findPastedDate(body, today) {
  const lines = [...parse(body).children].slice(0, 3).flatMap(linesOf);
  return lines
    .flatMap((line) => {
      const text = tidy(line.textContent);
      return [tidy(boldStart(line)), beginsWithDate(text, today) ? text : ''];
    })
    .find((text) => text.length <= LONGEST_DATE_LINE && findDates(text, today).some(isDate)) || '';
}

const findPastedLink = (body) => {
  const links = [...parse(body).querySelectorAll('a[href]')];
  const wanted = [/read more/i, /meetup|sign ?up|register/i];
  return wanted.map((words) => links.find((a) => words.test(a.textContent))).find(Boolean)?.getAttribute('href') || '';
};

export function eventOf(article, today = new Date()) {
  if (article.kind === 'dates') return null;
  const when = article.kind === 'event' ? article.when.trim() : findPastedDate(article.body, today);
  const dates = findDates(when, today);
  if (!dates.length || !article.title.trim()) return null;
  const address = article.readMore || normalizeUrl(article.signUp) || findPastedLink(article.body);
  return { id: article.id, title: article.title.trim(), when, dates: dates.map(({ date }) => date), address };
}

const lastDay = ({ dates }) => Math.max(...dates);

const startOf = (day) => new Date(day.getFullYear(), day.getMonth(), day.getDate());

export const isPast = (event, today) => lastDay(event) < startOf(today);

export const eventsOf = (articles, today = new Date()) =>
  articles
    .map((article) => eventOf(article, today))
    .filter((event) => event && !isPast(event, today))
    .sort((a, b) => Math.min(...a.dates) - Math.min(...b.dates));

// Once a newsletter has gone out, its dates are those of its own time.
export const dayOf = ({ sentAt }) => (sentAt ? new Date(sentAt) : new Date());

export const eventListHTML = (events) =>
  events
    .map(({ title, when, address }) => {
      const words = escapeHTML(title);
      return paragraph([`<strong>${escapeHTML(when)}</strong>`, linkHTML(address, words) || words]);
    })
    .join('');

function contentHTML(article, events) {
  if (article.kind === 'dates') return eventListHTML(events) || '<p>No events yet.</p>';
  const body = cleanArticleBody(article.body);
  const content = withPhotos(article, body);
  return article.kind === 'event'
    ? eventDetailsHTML(article) + content + eventLinksHTML(article)
    : subtitleHTML(article) + bylineHTML(article, body) + content;
}

// Inside another piece the title is the subheading, so subheadings in the text become bold lines.
const lowerHeadings = (html) => html.replace(/<h3>/g, '<p><strong>').replace(/<\/h3>/g, '</strong></p>');

// The preview uses the mark to find a piece, and it is left out of the copied newsletter.
function mark(html, id) {
  const body = parse(html);
  const first = body.firstElementChild;
  if (!first) return html;
  if (first.matches('h2, h3, p')) {
    const span = body.ownerDocument.createElement('span');
    span.dataset.piece = id;
    span.append(...first.childNodes);
    first.append(span);
  } else {
    first.dataset.piece = id;
  }
  return body.innerHTML;
}

export function pieceHTML(article, { isInside = false, events = [], isMarked = false } = {}) {
  const tagName = isInside ? 'h3' : 'h2';
  const heading = article.title.trim() ? `<${tagName}>${escapeHTML(article.title.trim())}</${tagName}>` : '';
  const content = contentHTML(article, events);
  const html = heading + (isInside ? lowerHeadings(content) : content);
  return isMarked ? mark(html, article.id) : html;
}

// Whether readers would see nothing of an article but its title.
export const isOnlyTitle = ({ kind, body, when = '', photos }) =>
  kind !== 'dates' && !when.trim() && !photos.length && !parse(body).textContent.trim();

export const isBlank = (article) => isOnlyTitle(article) && !article.title.trim();

// The newsletter prints what the editor approved, whatever a contributor has changed since.
export const printedOf = ({ approved, ...article }) => ({ ...article, ...approved });

// Pairs each item with its article, and groups the pieces that sit inside another under it.
export function arrange({ items }, articles) {
  const byId = new Map(articles.map((article) => [article.id, article]));
  return items
    .filter(({ id }) => byId.has(id))
    .reduce((groups, item) => {
      const piece = { ...item, article: printedOf(byId.get(item.id)) };
      const last = groups.at(-1);
      return item.inside && last ? [...groups.slice(0, -1), [...last, piece]] : [...groups, [piece]];
    }, []);
}

// Text would run on beside a small photo into whatever comes after the dividing line.
const endSmallPhotos = ({ title, body }) =>
  ({ title, body: body.includes('photo-small') ? body.replace(/<hr/g, '<br clear="all" style="font-size: 0; line-height: 0;"><hr') : body });

// Luminate reads two square brackets as an instruction of its own, such as "put the reader's name here".
const withoutCodes = (html) => html.replace(/\[{2,}/g, '[');

const toNewsletter = (title, sections) =>
  withoutCodes(generateNewsletterHTML({
    title: escapeHTML(title.trim()),
    css: DEFAULT_CSS + PHOTO_CSS,
    articles: sections.flatMap(parseBodyIntoArticles).map(endSmallPhotos),
  }));

export function newsletterHTML(issue, articles, { isMarked = false } = {}) {
  const groups = arrange(issue, articles);
  const events = eventsOf(groups.flat().map(({ article }) => article), dayOf(issue));
  return toNewsletter(issue.title, groups.map((group) =>
    group.map(({ article }, i) => pieceHTML(article, { isInside: i > 0, events, isMarked })).join('')));
}

export const articleHTML = (article, events) => toNewsletter('', [pieceHTML(article, { events })]);
