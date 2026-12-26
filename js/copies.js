import { call } from './api.js';
import { make, show } from './dom.js';
import { button, formatMoment, openPanel, paragraph, strong } from './parts.js';
import { plural, shorten, startWithCapital, wordsIn } from './text.js';

const momentOf = ({ savedAt }) => formatMoment(savedAt).replace(/^on /, '');

const describeCopy = ({ kind, title, when, where, photos }) =>
  [title, ...(kind === 'event' ? [when, where] : []), photos.length ? plural(photos.length, 'photo') : ''].map((text) => text.trim()).filter(Boolean).join(' · ');

const describeWords = ({ body }) => {
  const text = wordsIn(body);
  return text ? `${plural(text.split(' ').length, 'word')}: ${shorten(text, 90)}` : 'No words';
};

const createCopyList = (copies, onRestore) =>
  copies.length
    ? make('ul', { className: 'cards' }, copies.map((copy) =>
      make('li', { className: 'card' },
        make('div', {}, strong(startWithCapital(momentOf(copy))), describeCopy(copy) && paragraph(describeCopy(copy)), paragraph(describeWords(copy))),
        button('Go back to this one', (event, say) => onRestore(copy, say)))))
    : paragraph('There are none yet. One is kept every few minutes while you write.');

export async function showCopies(panel, { id }, { store, saveFirst, onRestore }) {
  const { copies } = await call('GET', `/api/articles/${id}/copies`);
  const close = button('Close', () => show(panel, false));
  const restore = async (copy, say) => {
    // The server keeps what it has, so words typed while the list was open have to get there first.
    if (!(await saveFirst(say))) return;
    await onRestore(await store.change('POST', id, '/restore', { id: copy.id }));
    panel.replaceChildren(
      paragraph(strong(`The version from ${momentOf(copy)} is back.`)),
      paragraph('The one you had before is kept here as well.'),
      close);
    openPanel(panel);
  };
  panel.replaceChildren(make('h2', {}, 'Earlier versions'), createCopyList(copies, restore), close);
  openPanel(panel);
}
