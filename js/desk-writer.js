import { nameOf, splitContact, writerOf } from './checks.js';
import { make } from './dom.js';
import { createMailPanel, linkTo } from './mail.js';
import { paragraph, phoneLink, strong } from './parts.js';

// What the editor sees of a writer: who it is, and what the two have told each other about an article.

const contactLink = (text) => (text.includes('@') ? make('a', { href: `mailto:${text}` }, text) : phoneLink(text));

export const describeWriter = (article) => [
  strong(writerOf(article)),
  ...(article.contact.trim() ? [', ', ...splitContact(article.contact).map((text, i) => (i % 2 ? contactLink(text) : text))] : []),
];

const quoted = (text) => make('p', { className: 'quoted' }, text.trim());

export const createNote = (article) =>
  article.note.trim() && make('div', { className: 'panel' }, paragraph(strong(`${writerOf(article)} wrote you a note:`)), quoted(article.note));

// The last question stands below the earlier ones, as in a conversation.
export const createQuestion = (article) => {
  const describeExchange = ({ question, answer }) => [
    paragraph(strong('You asked:')),
    quoted(question),
    paragraph(strong(`${writerOf(article)} ${answer.trim() ? 'answered:' : 'has not answered here yet.'}`)),
    answer.trim() && quoted(answer),
  ];
  return article.question && make('div', { className: 'panel' }, ...[...article.answered, article].flatMap(describeExchange));
};

export const createLinkMail = (article) =>
  createMailPanel({
    contact: article.contact,
    subject: `Your newsletter article: ${nameOf(article)}`,
    words: `Here is your article for the newsletter. Open this link to read or change it:\n\n${linkTo(article)}\n\nAnyone who has this link can change the article, so keep it to yourself.`,
  });
