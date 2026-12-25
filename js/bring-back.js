import { call } from './api.js';
import { parse, plural } from './text.js';

const LARGEST_PART = 2_000_000;
const MOST_IN_PART = 40;
// The server lets one visitor ask for only so much in a minute.
const PHOTO_GAP_MS = 250;

const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });

const toBytes = (address) => Uint8Array.from(atob(address.split(',')[1]), (letter) => letter.charCodeAt(0));

const readData = (page) => {
  try {
    return JSON.parse(page.querySelector('#data').textContent);
  } catch {
    return null;
  }
};

// Reads a file made by "Save a copy of everything", and answers with nothing for any other file.
export async function readCopy(file) {
  const page = parse(await file.text());
  const data = readData(page);
  if (!Array.isArray(data?.articles) || !Array.isArray(data.issues)) return null;
  const pictures = new Map([...page.querySelectorAll('img[data-photo]')].map((img) => [img.dataset.photo, img.getAttribute('src')]));
  return { ...data, pictures };
}

export async function findMissing({ articles, issues, pictures }) {
  const idsOf = (records) => records.map(({ id }) => id);
  const missing = await call('POST', '/api/backup/missing', { articles: idsOf(articles), issues: idsOf(issues), photos: [...pictures.keys()] });
  const isMissing = (kind) => ({ id }) => missing[kind].includes(id);
  return { articles: articles.filter(isMissing('articles')), issues: issues.filter(isMissing('issues')), photos: missing.photos };
}

const inParts = (records) =>
  records.reduce((parts, record) => {
    const size = JSON.stringify(record).length;
    const last = parts.at(-1);
    const fits = last && last.records.length < MOST_IN_PART && last.size + size < LARGEST_PART;
    return fits
      ? [...parts.slice(0, -1), { size: last.size + size, records: [...last.records, record] }]
      : [...parts, { size, records: [record] }];
  }, []).map(({ records }) => records);

// Everything here only adds what is missing, so after an interruption the same request goes on where the last one ended.
export async function bringBack({ articles, issues, photos }, { settings, pictures }, say) {
  for (const [i, id] of photos.entries()) {
    say(`Bringing back photo ${i + 1} of ${photos.length}…`);
    await Promise.all([call('PUT', `/api/backup/photos/${id}`, new Blob([toBytes(pictures.get(id))], { type: 'image/jpeg' })), pause(PHOTO_GAP_MS)]);
  }
  say('Bringing back the articles…');
  for (const part of inParts(articles)) await call('POST', '/api/backup', { articles: part });
  await call('POST', '/api/backup', { issues, settings });
}

export const describeAmount = ({ articles, issues, photos }) =>
  [[issues, 'newsletter'], [articles, 'article'], [photos, 'photo']].filter(([list]) => list.length).map(([list, word]) => plural(list.length, word));
