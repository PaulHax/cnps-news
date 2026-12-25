import { cleanArticleBody, normalizeUrl } from './article.js';
import { describeWrongWeekday, findDates, findImpossibleDates, formatDay, hasWrongWeekday } from './dates.js';
import { arrange, dayOf, eventOf, isOnlyTitle, isPast } from './pieces.js';
import { parse, quote, shorten, tidy, wordsIn } from './text.js';

export const writerOf = ({ author }) => author.trim() || 'The writer';

const PARAGRAPH_LENGTH = 80;
const PHONE = /\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}\b/;
const EMAIL = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/;
const ACTIONS = 'click|press|tap|sign ?up|register|rsvp|read more|learn more|more information|more info|more details|donate|join|order|buy|download|see more';
const SAYS_HERE = new RegExp(`\\b(?:${ACTIONS}) here\\b`, 'i');
const IS_ONLY_LINK = /^(?:read more|learn more|sign ?up|register|rsvp|click here|more information|more info|details)[\s.:!…»>→]*$/i;
// Services that count clicks in emails. Their addresses usually stop working after a while.
const EMAIL_LINKS = /(?:list-manage\.com|rs6\.net|constantcontact\.com|sendgrid\.net|mailchi\.mp\/track|hubspotlinks\.com|convio\.net\/site\/R\?|\/track\/click|\/ls\/click)/i;

// Gmail shows about 100 KB of an email, and Luminate adds some lines of its own.
const LONGEST_EMAIL_BYTES = 90_000;

export const isTooLong = (html) => new Blob([html]).size > LONGEST_EMAIL_BYTES;

const unique = (list) => [...new Set(list)];

// Each paragraph, list item and typed line on a line of its own, as a reader sees them.
function linesOf(html) {
  const body = parse(html);
  body.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  body.querySelectorAll('p, h1, h2, h3, li').forEach((block) => {
    block.prepend('\n');
    block.append('\n');
  });
  return body.textContent.split('\n').map(tidy).filter(Boolean);
}

// Contributors give an email address, a phone number or both, and sometimes something else.
export function describeContact(contact) {
  const email = contact.match(EMAIL)?.[0] || '';
  const phone = contact.replace(email, '').match(PHONE)?.[0].trim() || '';
  return { email, phone, other: email || phone ? '' : contact.trim() };
}

export const nameOf = ({ title, kind, body }) =>
  title.trim() ||
  (kind === 'dates' && 'List of upcoming events') ||
  shorten(wordsIn(cleanArticleBody(body)), 40) ||
  'Untitled piece';

const checkEvent = (article, event, today) => {
  if (article.kind !== 'event') return [];
  if (event && isPast(event, today)) return [`The date, ${formatDay(new Date(Math.max(...event.dates)))}, has already passed.`];
  if (findDates(article.when, today).length || findImpossibleDates(article.when, today).length) return [];
  return [article.when.trim() ? 'The date does not say which day of the month.' : 'No date has been given.'];
};

const checkDates = ({ article }, today) => {
  const text = [article.title, article.subtitle, article.when, ...linesOf(article.body)].join('\n');
  return [
    ...unique(findDates(text, today).filter(hasWrongWeekday).map(describeWrongWeekday)),
    ...unique(findImpossibleDates(text, today)).map((name) => `There is no ${name}.`),
    ...checkEvent(article, eventOf(article, today), today),
  ];
};

// Only words that send the reader somewhere need a link, and not when the way there is given beside them.
const findMissingLink = (line) => {
  if (PHONE.test(line) || EMAIL.test(line)) return '';
  return line.match(SAYS_HERE)?.[0] || (IS_ONLY_LINK.test(line) ? line : '');
};

const checkLinks = ({ article }) => {
  const body = parse(article.body);
  const hasOwnLinks = article.kind === 'event' && (article.readMore.trim() || article.signUp.trim());
  const missing = hasOwnLinks
    ? []
    : [...body.children].filter((block) => !block.querySelector('a[href]')).flatMap((block) => linesOf(block.outerHTML)).map(findMissingLink);
  const copied = [...body.querySelectorAll('a[href]')]
    .filter((a) => EMAIL_LINKS.test(a.getAttribute('href')))
    .map((a) => tidy(a.textContent));
  const unusable = article.kind === 'event' && article.readMore.trim() && !normalizeUrl(article.readMore);
  return [
    ...unique(missing.filter(Boolean)).map((words) => `It says ${quote(words)}, but there is no link.`),
    ...copied.map((words) => `The link on ${quote(shorten(words, 40))} was copied from an email and may stop working.`),
    ...(unusable ? ['The “Read more” address does not look right, so it has been left out.'] : []),
  ];
};

const checkPhotos = ({ article }) => (article.photos.some(({ caption }) => !caption.trim()) ? ['A photo has no caption.'] : []);

const checkWriter = ({ article }) => [
  ...(article.question && article.status === 'writing' ? [`${writerOf(article)} has not answered your question yet.`] : []),
  ...(article.approvedAt && article.question && article.status === 'sent' && article.answer.trim() ? [`${writerOf(article)} has answered your question: ${quote(shorten(tidy(article.answer), 80))}`] : []),
  ...(article.removedAt ? [`${writerOf(article)} has taken this article back. Ask whether it may still be used.`] : []),
];

const paragraphsOf = ({ article }) => linesOf(article.body).filter((line) => line.length >= PARAGRAPH_LENGTH);

const checkOwnRepeats = (piece) => {
  const paragraphs = paragraphsOf(piece);
  const repeated = paragraphs.find((text, i) => paragraphs.indexOf(text) !== i);
  return repeated ? [`This is in it twice: ${quote(shorten(repeated, 40))}`] : [];
};

// A change made by the writer has to be decided on before anything else about the article is looked at.
const checkPiece = (piece, today, hasPiecesInside) =>
  piece.article.hasPendingChanges
    ? [{ id: piece.id, text: `${writerOf(piece.article)} has changed this since you approved it.`, isChange: true }]
    : [
      ...(isOnlyTitle(piece.article) && !hasPiecesInside ? [{ id: piece.id, text: 'There is nothing under this title.', isEmpty: true }] : []),
      ...[...checkWriter(piece), ...checkDates(piece, today), ...checkLinks(piece), ...checkPhotos(piece), ...checkOwnRepeats(piece)]
        .map((text) => ({ id: piece.id, text })),
    ];

const lengthOf = (lines) => lines.reduce((sum, line) => sum + line.length, 0);

const outline = (today) => ({ id, article }) => ({
  id,
  article,
  title: tidy(article.title).toLowerCase(),
  days: (eventOf(article, today)?.dates || []).map((date) => date.toDateString()).join(),
  lines: linesOf(article.body),
});

// The same article sometimes arrives twice, such as once by email and once from its writer.
// Two walks on different days are different walks, however much of their text is the same.
const isRepeat = (a, b) => {
  if (a.days && b.days && a.days !== b.days) return false;
  if (a.title && a.title === b.title && a.days && b.days) return true;
  const shared = a.lines.filter((line) => b.lines.includes(line));
  const shorter = Math.min(lengthOf(a.lines), lengthOf(b.lines));
  return shorter >= PARAGRAPH_LENGTH && lengthOf(shared) > shorter / 2;
};

const checkRepeats = (pieces, today) =>
  pieces.filter(({ article }) => article.kind !== 'dates').map(outline(today)).flatMap((piece, i, all) => {
    const earlier = all.slice(0, i).find((other) => isRepeat(other, piece));
    return earlier ? [{ id: piece.id, text: `This seems to be in the newsletter twice. Compare it with ${quote(nameOf(earlier.article))}.` }] : [];
  });

export function findProblems(issue, articles) {
  const today = dayOf(issue);
  const groups = arrange(issue, articles);
  const pieces = groups.flat();
  const own = groups.flatMap((group) => group.flatMap((piece, i) => checkPiece(piece, today, i === 0 && group.length > 1)));
  const order = new Map(pieces.map(({ id }, i) => [id, i]));
  return [...own, ...checkRepeats(pieces, today)].sort((a, b) => order.get(a.id) - order.get(b.id));
}
