import { make } from './dom.js';

const PAPER_CSS = `
.photo { break-inside: avoid; }
h2, h3 { break-after: avoid; }
.divider { print-color-adjust: exact; -webkit-print-color-adjust: exact; }`;

let sheet = null;
let getPaper = null;

const clear = () => {
  sheet?.remove();
  sheet = null;
};

// Browsers on tablets print the whole page even when asked for a frame, so what goes on paper is put in the page itself.
const lay = (html) => {
  clear();
  const { head, body } = new DOMParser().parseFromString(html, 'text/html');
  sheet = make('div', { className: 'print-sheet' });
  sheet.attachShadow({ mode: 'open' }).append(...head.querySelectorAll('style'), make('style', {}, PAPER_CSS), ...body.children);
  document.body.append(sheet);
  // Some tablets say that printing has ended while they still prepare it, so the copy stays until the page is used again.
  ['pointerdown', 'keydown'].forEach((type) => window.addEventListener(type, clear, { once: true }));
};

export async function printHTML(html) {
  lay(html);
  await Promise.all([...sheet.shadowRoot.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
  window.print();
}

// The browser's own Print gives the article or the newsletter as well, instead of the boxes and buttons around it.
export const setPaper = (getHTML = null) => {
  getPaper = getHTML;
};

window.addEventListener('beforeprint', () => {
  if (!sheet && getPaper) lay(getPaper());
});
