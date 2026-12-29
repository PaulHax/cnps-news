import { cleanArticleBody, normalizeUrl } from './article.js';
import { findDates, findWrongDates, formatDay } from './dates.js';
import { arrange, dayOf, eventOf, isOnlyTitle, isPast } from './pieces.js';
import { parse, quote, shorten, tidy, wordsIn } from './text.js';

export const writerOf = ({ author }) => author.trim() || 'The writer';

const PARAGRAPH_LENGTH = 80;
const PHONE = /\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}\b/;
const EMAIL = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/;
const CONTACT = new RegExp(`(${EMAIL.source}|${PHONE.source})`);
const ACTIONS = 'click|press|tap|sign ?up|register|rsvp|read more|learn more|more information|more info|more details|donate|join|order|buy|download|see more';
const SAYS_HERE = new RegExp(`\\b(?:${ACTIONS}) here\\b`, 'i');
const IS_ONLY_LINK = /^(?:read more|learn more|sign ?up|register|rsvp|click here|more information|more info|details)[\s.:!…»>→]*$/i;
// Services that count clicks in emails. Their addresses usually stop working after a while.
const EMAIL_LINKS = /(?:list-manage\.com|rs6\.net|constantcontact\.com|sendgrid\.net|mailchi\.mp\/track|hubspotlinks\.com|convio\.net\/site\/R\?|\/track\/click|\/ls\/click)/i;

// Gmail shows about 100 KB of an email, and Luminate adds some lines of its own.
const LONGEST_EMAIL_BYTES = 90_000;

export const isTooLong = (html) => new Blob([html]).size > LONGEST_EMAIL_BYTES;

// Every problem says what it is about: a field, a photo, or words in a line of the text. One about the whole article says nothing.
const aboutField = (field) => (text) => ({ text, at: { field } });
const aboutWords = (text, words, line = words) => ({ text, at: { words, line } });

// The same mistake is reported once, however often it is made.
const unique = (problems) => problems.filter(({ text }, i) => problems.findIndex((other) => other.text === text) === i);

// The fields that are printed and can give a date.
const DATED = { article: ['title', 'subtitle'], event: ['title', 'when'], dates: ['title'] };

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

// Writers give an email address, a phone number or both, and sometimes more than that.
export function describeContact(contact) {
  const email = contact.match(EMAIL)?.[0] || '';
  const phone = contact.replace(email, '').match(PHONE)?.[0].trim() || '';
  return { email, phone };
}

// All that a writer has given, in pieces: other words, an email address or a phone number, other words and so on.
export const splitContact = (contact) => contact.trim().split(CONTACT);

export const nameOf = ({ title, kind, body }) =>
  title.trim() ||
  (kind === 'dates' && 'List of upcoming events') ||
  shorten(wordsIn(cleanArticleBody(body)), 40) ||
  'Untitled piece';

const checkEvent = (article, event, today) => {
  if (article.kind !== 'event') return [];
  if (event && isPast(event, today)) return [`The date, ${formatDay(new Date(Math.max(...event.dates)))}, has already passed.`];
  if (findDates(article.when, today).length || findWrongDates(article.when, today).length) return [];
  return [article.when.trim() ? 'The date does not say which day of the month.' : 'No date has been given.'];
};

const checkPlace = ({ article }) => (article.kind === 'event' && !article.where.trim() ? [aboutField('where')('No place has been given.')] : []);

const checkDates = ({ article }, today) => [
  ...DATED[article.kind].flatMap((field) => findWrongDates(article[field], today).map(({ text }) => aboutField(field)(text))),
  ...linesOf(article.body).flatMap((line) => findWrongDates(line, today).map(({ text, words }) => aboutWords(text, words, line))),
  ...checkEvent(article, eventOf(article, today), today).map(aboutField('when')),
];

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
    : [...body.children].filter((block) => !block.querySelector('a[href]')).flatMap((block) => linesOf(block.outerHTML))
      .map((line) => ({ line, words: findMissingLink(line) }));
  const copied = [...body.querySelectorAll('a[href]')]
    .filter((a) => EMAIL_LINKS.test(a.getAttribute('href')))
    .map((a) => ({ words: tidy(a.textContent), line: tidy(a.parentElement.textContent) }));
  const unusable = article.kind === 'event' && article.readMore.trim() && !normalizeUrl(article.readMore);
  return [
    ...missing.filter(({ words }) => words).map(({ words, line }) => aboutWords(`It says ${quote(words)}, but there is no link.`, words, line)),
    ...copied.map(({ words, line }) => aboutWords(`The link on ${quote(shorten(words, 40))} was copied from an email and may stop working.`, words, line)),
    ...(unusable ? ['The “Read more” address does not look right, so it has been left out.'].map(aboutField('readMore')) : []),
  ];
};

const checkPhotos = ({ article }) =>
  article.photos.filter(({ caption }) => !wordsIn(caption)).map(({ id }) => ({ text: 'A photo has no caption.', at: { photo: id } }));

const checkWriter = ({ article }) => [
  ...(article.question && article.status === 'writing' ? [`${writerOf(article)} has not answered your question yet.`] : []),
  ...(article.approvedAt && article.question && article.status === 'sent' && article.answer.trim() ? [`${writerOf(article)} has answered your question: ${quote(shorten(tidy(article.answer), 80))}`] : []),
  ...(article.removedAt ? [`${writerOf(article)} has taken this article back. Ask whether it may still be used.`] : []),
].map((text) => ({ text }));

const paragraphsOf = ({ article }) => linesOf(article.body).filter((line) => line.length >= PARAGRAPH_LENGTH);

const checkOwnRepeats = (piece) => {
  const paragraphs = paragraphsOf(piece);
  const repeated = paragraphs.find((text, i) => paragraphs.indexOf(text) !== i);
  return repeated ? [aboutWords(`This is in it twice: ${quote(shorten(repeated, 40))}`, repeated)] : [];
};

// A change made by the writer has to be decided on before anything else about the article is looked at.
// Once the newsletter has gone out there is nothing to decide, but it may still be good to know of.
const checkPiece = (piece, { today, hasPiecesInside, isSent }) => {
  const { id, article } = piece;
  const { hasPendingChanges } = article;
  if (hasPendingChanges && !isSent) return [{ id, text: `${writerOf(article)} has changed this since you added it.`, isChange: true }];
  return [
    ...(hasPendingChanges ? [{ id, text: `${writerOf(article)} changed this too late for this newsletter.`, isChange: true, isLate: true }] : []),
    ...(isOnlyTitle(article) && !hasPiecesInside ? [{ id, text: 'There is nothing under this title.', at: { field: 'body' }, isEmpty: true }] : []),
    ...unique([
      ...checkWriter(piece), ...checkDates(piece, today), ...checkPlace(piece), ...checkLinks(piece), ...checkPhotos(piece), ...checkOwnRepeats(piece),
    ]).map((problem) => ({ id, ...problem })),
  ];
};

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
  const isSent = Boolean(issue.sentAt);
  const own = groups.flatMap((group) => group.flatMap((piece, i) => checkPiece(piece, { today, hasPiecesInside: i === 0 && group.length > 1, isSent })));
  const order = new Map(pieces.map(({ id }, i) => [id, i]));
  return [...own, ...checkRepeats(pieces, today)].sort((a, b) => order.get(a.id) - order.get(b.id));
}
