import {
  addPhoto, copyOf, createArticle, createPhoto, hasPendingChanges, pickFields, putPhotoBack, removePhoto, restoreCopy, saveFields,
  send, setRemoved, summaryOf, VERSIONS,
} from './articles.js';
import { withFields } from '../shared/fields.js';
import { idOf, isId, newId } from './ids.js';
import { findNewsletter } from './issues.js';
import { readJSON, readPhoto, refuse, reply, replyWithPhoto, takeFitting } from './replies.js';

// The pages make photos smaller than this before sending them.
export const MAX_PHOTO_BYTES = 500 * 1024;

// The same requests exist for both versions of an article. The path says which, and "allow" who may use them.
export const createVersionRoutes = ({ records, limits, now, readArticle, changeVersion, keepCopy, requireUnpublished, replyWithArticle }, path, name, allow = () => {}) => [
  ['PATCH', path, async (request, { id }) => {
    allow(request);
    const input = await readJSON(request);
    return replyWithArticle(await changeVersion(id, name, saveFields(input), { keepsCopy: Boolean(input.keepsCopy) }));
  }],

  // Words that were typed on a page but not chosen there are kept as well, in case the choice was a mistake.
  ['POST', `${path}/copies`, async (request, { id }) => {
    allow(request);
    const { fields = {} } = await readJSON(request);
    const version = VERSIONS[name].read(await readArticle(id));
    await keepCopy(id, copyOf(withFields(version, pickFields(fields)), now()));
    return reply({}, { status: 201 });
  }],

  ['POST', `${path}/restore`, async (request, { id }) => {
    allow(request);
    const input = await readJSON(request);
    const copy = (await records.read(`copies/${id}/${String(input.id).replace(/[^\w-]/g, '')}`)) || refuse(404, 'not-found');
    return replyWithArticle(await changeVersion(id, name, restoreCopy(copy), { keepsCopy: true }));
  }],

  ['POST', `${path}/photos`, async (request, { id }) => {
    allow(request);
    const { searchParams } = new URL(request.url);
    const bytes = await readPhoto(request, MAX_PHOTO_BYTES);
    // The id comes from the picture itself, so one that is sent again, because the first answer was lost, is added only once.
    const add = addPhoto(createPhoto(idOf(id, bytes), Object.fromEntries(searchParams)));
    const article = await readArticle(id);
    if (name === 'written') await requireUnpublished(article);
    // Photos that will be refused are not stored first.
    const [photo] = add(VERSIONS[name].read(article), article).photos?.slice(-1) || [];
    if (photo && name === 'written') await limits.countForToday('photos');
    if (photo) await records.writeFile(`photos/${photo.id}`, bytes);
    return replyWithArticle(await changeVersion(id, name, add), { status: 201 });
  }],

  // The picture itself stays stored, so a photo taken out by mistake can be put back.
  ['DELETE', `${path}/photos/:photoId`, async (request, { id, photoId }) => {
    allow(request);
    return replyWithArticle(await changeVersion(id, name, removePhoto(photoId)));
  }],

  ['PUT', `${path}/photos/:photoId`, async (request, { id, photoId }) => {
    allow(request);
    return replyWithArticle(await changeVersion(id, name, putPhotoBack(photoId, await readJSON(request))));
  }],
];

// Everything the writers' page asks for. An article's address cannot be guessed, and whoever has it can change the article.
export function createArticleRoutes(site) {
  const { records, memory, limits, now, readArticle, readIssues, readSettings, newsletterOf, changeVersion, replyWithArticle } = site;

  const describeMine = (issues) => (article) =>
    ({ ...summaryOf(article), hasPendingChanges: hasPendingChanges(article), newsletter: findNewsletter(issues, article.id) });

  return [
    ['GET', '/api/mine', async (request) => {
      const wanted = memory.read(request).map((id) => `articles/${id}`);
      const [articles, issues, settings] = await Promise.all([records.readMany(wanted), readIssues(), readSettings()]);
      return reply({ articles: articles.map(describeMine(issues)), settings });
    }],

    ['DELETE', '/api/mine', async () => reply({}, { headers: { 'set-cookie': memory.clear() } })],

    ['PUT', '/api/mine/:id', async (request, { id }) => {
      const article = await readArticle(id);
      return replyWithArticle(article, { newsletter: await newsletterOf(id), headers: { 'set-cookie': memory.add(request, id) } });
    }],

    // The page chooses the id, so an article that is sent again, because the first answer was lost, is not made twice.
    ['POST', '/api/articles', async (request) => {
      const input = await readJSON(request);
      const id = isId(input.id) ? input.id : newId();
      const isRepeated = Boolean(await records.read(`articles/${id}`));
      if (!isRepeated) await limits.countForToday('articles');
      const fields = pickFields(input.fields || {});
      const article = createArticle({ id, fields, now: now() });
      const isNew = !isRepeated && (await records.create(`articles/${id}`, article));
      const saved = isNew ? article : await changeVersion(id, 'written', saveFields({ fields }, { isCertain: true }));
      return replyWithArticle(saved, { status: 201, headers: { 'set-cookie': memory.add(request, id) } });
    }],

    ['GET', '/api/articles/:id', async (request, { id }) => replyWithArticle(await readArticle(id), { newsletter: await newsletterOf(id) })],

    ['POST', '/api/articles/:id/send', async (request, { id }) => replyWithArticle(await changeVersion(id, 'written', send(now())))],

    ['PUT', '/api/articles/:id/removed', async (request, { id }) => {
      const { removed } = await readJSON(request);
      return replyWithArticle(await changeVersion(id, 'written', setRemoved(Boolean(removed), now())));
    }],

    ['GET', '/api/articles/:id/copies', async (request, { id }) => {
      const keys = await records.keys(`copies/${id}/`);
      return reply({ copies: takeFitting(await records.readMany(keys.sort().reverse())) });
    }],

    ['GET', '/photos/:file', async (request, { file }) => {
      const bytes = await records.readFile(`photos/${file.replace(/\.jpg$/, '')}`);
      return replyWithPhoto(bytes || refuse(404, 'not-found'));
    }],

    ...createVersionRoutes(site, '/api/articles/:id', 'written'),
  ];
}
