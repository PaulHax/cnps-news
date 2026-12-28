import { lookOf } from '../shared/look.js';
import { call } from './api.js';
import { escapeHTML } from './article.js';
import { nameOf } from './checks.js';
import { formatDay } from './dates.js';
import { newsletterHTML, photoAddress, pieceHTML, printedOf } from './pieces.js';
import { parse } from './text.js';

const STYLES = 'body { max-width: 40rem; margin: 2rem auto; padding: 0 1rem; font: 1.1rem/1.5 sans-serif; } img { max-width: 100%; height: auto; }';
// The file is opened outside of this site, where the site's own policy does not protect anybody from what is in it.
const POLICY = `default-src 'none'; img-src data: ${location.origin}; style-src 'unsafe-inline'`;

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

// One file that opens like any web page, with the photos inside it. The same data is at its end in a form this site can read,
// and every photo tells which one it is, so that whatever gets lost can be brought back from the file.
export async function saveEverything(say) {
  say('One moment…');
  const { next, articles: first, ...rest } = await call('GET', '/api/backup');
  const articles = next === null ? first : [...first, ...(await fetchArticles(next))];
  const data = { ...rest, articles };
  const { issues, settings } = data;
  const photos = photosOf(articles);
  const pictures = new Map();
  // Photos are fetched one at a time, because asking for hundreds at once can make some of them fail.
  for (const [i, photo] of photos.entries()) {
    say(`Getting photo ${i + 1} of ${photos.length}…`);
    pictures.set(photoAddress(photo), { id: photo.id, content: await fetchPhoto(photo) });
  }
  const shown = new Set();
  const withPictures = (html) => html.replace(/src="([^"]+)"/g, (text, address) => {
    const { id, content } = pictures.get(address) || {};
    if (!content) return text;
    shown.add(id);
    return `src="${content}" data-photo="${id}"`;
  });
  const inNewsletters = new Set(issues.flatMap(({ items }) => items.map(({ id }) => id)));
  const parts = [
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><title>Newsletters</title><style>${STYLES}</style></head><body>`,
    ...[...issues].sort((a, b) => b.createdAt - a.createdAt).map((issue) =>
      `<h1>${escapeHTML(issue.title || 'Newsletter')}</h1>${withPictures(parse(newsletterHTML(issue, articles, { look: lookOf(issue, settings) })).innerHTML)}<hr>`),
    '<h1>Other articles</h1>',
    ...articles.filter(({ id }) => !inNewsletters.has(id)).map((article) =>
      `<h2>${escapeHTML(nameOf(article))}</h2><p>${describeWriter(article)}</p>${withPictures(pieceHTML({ ...printedOf(article), title: '' }))}<hr>`),
  ];
  const others = photos.filter(({ id }) => !shown.has(id)).map((photo) => withPictures(`<p><img src="${photoAddress(photo)}" alt=""></p>`));
  const end = [
    ...(others.length ? ['<h1>Photos that have not been approved yet</h1>', ...others] : []),
    `<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script></body></html>`,
  ];
  const missing = [...pictures.values()].filter(({ content }) => !content).length;
  download(new Blob([...parts, ...end], { type: 'text/html' }), `Newsletters ${new Date().toLocaleDateString('sv')}.html`);
  say(missing
    ? `The copy is saved, but ${missing} of the ${photos.length} photos could not be included. Try once more later.`
    : `The copy was saved on ${formatDay(Date.now())}. Look for “Newsletters” in the Downloads folder of this computer. Writers’ emails and phone numbers are in it, so keep this file to yourself.`);
}
