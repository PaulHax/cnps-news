import { call } from './api.js';
import { escapeHTML } from './article.js';
import { nameOf } from './checks.js';
import { formatDay } from './dates.js';
import { newsletterHTML, photoAddress, pieceHTML, printedOf } from './pieces.js';
import { parse } from './text.js';

const STYLES = 'body { max-width: 40rem; margin: 2rem auto; padding: 0 1rem; font: 1.1rem/1.5 sans-serif; } img { max-width: 100%; height: auto; }';

const readAsAddress = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const fetchPhoto = async (photo) => {
  const response = await fetch(photoAddress(photo));
  return response.ok ? readAsAddress(await response.blob()) : '';
};

const photosOf = (articles) => {
  const all = articles.flatMap(({ photos, approved }) => [...photos, ...(approved?.photos || [])]);
  return [...new Map(all.map((photo) => [photo.id, photo])).values()];
};

const describeWriter = ({ author, contact, note }) =>
  [author, contact, note].filter((text) => text.trim()).map(escapeHTML).join('<br>');

const download = (blob, name) => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
};

// The server sends everything in parts, because its answers can only be so long.
async function fetchArticles(from) {
  const { articles, next } = await call('GET', `/api/backup?from=${from}`);
  return next === null ? articles : [...articles, ...(await fetchArticles(next))];
}

// One file that opens like any web page, with the photos inside it. The same data is at its end in a form a program can read.
export async function saveEverything(say) {
  say('One moment…');
  const { next, articles: first, ...rest } = await call('GET', '/api/backup');
  const articles = next === null ? first : [...first, ...(await fetchArticles(next))];
  const data = { ...rest, articles };
  const { issues } = data;
  const photos = photosOf(articles);
  const pictures = new Map();
  // Photos are fetched one at a time, because asking for hundreds at once can make some of them fail.
  for (const [i, photo] of photos.entries()) {
    say(`Getting photo ${i + 1} of ${photos.length}…`);
    pictures.set(photoAddress(photo), await fetchPhoto(photo));
  }
  const withPictures = (html) => html.replace(/src="([^"]+)"/g, (text, address) => (pictures.get(address) ? `src="${pictures.get(address)}"` : text));
  const inNewsletters = new Set(issues.flatMap(({ items }) => items.map(({ id }) => id)));
  const parts = [
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Newsletters</title><style>${STYLES}</style></head><body>`,
    ...[...issues].sort((a, b) => b.createdAt - a.createdAt).map((issue) =>
      `<h1>${escapeHTML(issue.title || 'Newsletter')}</h1>${withPictures(parse(newsletterHTML(issue, articles)).innerHTML)}<hr>`),
    '<h1>Other articles</h1>',
    ...articles.filter(({ id }) => !inNewsletters.has(id)).map((article) =>
      `<h2>${escapeHTML(nameOf(article))}</h2><p>${describeWriter(article)}</p>${withPictures(pieceHTML({ ...printedOf(article), title: '' }))}<hr>`),
    `<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script></body></html>`,
  ];
  const missing = [...pictures.values()].filter((picture) => !picture).length;
  download(new Blob(parts, { type: 'text/html' }), `Newsletters ${new Date().toISOString().slice(0, 10)}.html`);
  say(missing
    ? `The copy is saved, but ${missing} of the ${photos.length} photos could not be included. Try once more later.`
    : `The copy was saved on ${formatDay(Date.now())}. Look for “Newsletters” in the Downloads folder of this computer. Writers’ emails and phone numbers are in it, so keep this file to yourself.`);
}
