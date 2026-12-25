import { call } from './api.js';
import { make, show } from './dom.js';
import { button, formatMoment, paragraph, strong } from './parts.js';
import { parse, plural, shorten, tidy } from './text.js';

const momentOf = ({ savedAt }) => formatMoment(savedAt).replace(/^on /, '');

const startWithCapital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

const describeCopy = ({ body }) => {
  const text = tidy(parse(body.replace(/<\/(?:p|li|h3)>/g, '$& ')).textContent);
  return text ? `${plural(text.split(' ').length, 'word')}: ${shorten(text, 90)}` : 'No words';
};

const createCopyList = (copies, onRestore) =>
  copies.length
    ? make('ul', { className: 'cards' }, copies.map((copy) =>
      make('li', { className: 'card' },
        make('div', {}, strong(startWithCapital(momentOf(copy))), paragraph(describeCopy(copy))),
        button('Go back to this one', () => onRestore(copy)))))
    : paragraph('There are none yet. One is kept every few minutes while you write.');

export async function showCopies(panel, { id }, { store, onRestore }) {
  const { copies } = await call('GET', `/api/articles/${id}/copies`);
  const close = button('Close', () => show(panel, false));
  const restore = async (copy) => {
    onRestore(await store.change('POST', id, '/restore', { id: copy.id }));
    panel.replaceChildren(
      paragraph(strong(`The version from ${momentOf(copy)} is back.`)),
      paragraph('The one you had before is kept here as well.'),
      close);
    panel.scrollIntoView({ block: 'nearest' });
  };
  panel.replaceChildren(make('h2', {}, 'Earlier versions'), createCopyList(copies, restore), close);
  show(panel, true);
  panel.scrollIntoView({ block: 'nearest' });
}
