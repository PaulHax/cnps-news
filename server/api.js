import { hasArrived } from '../shared/fields.js';
import { noteArrival } from './arrivals.js';
import { createArticleRoutes } from './article-routes.js';
import { copyOf, needsCopy, VERSIONS, withState, withStoredPhotos } from './articles.js';
import { createEditorRoutes } from './editor-routes.js';
import { isId } from './ids.js';
import { findNewsletter } from './issues.js';
import { createLimits } from './limits.js';
import { createRecords } from './records.js';
import { Refusal, refuse, reply } from './replies.js';
import { createMemory, createSession } from './session.js';

export const API_PATHS = ['/api/*', '/photos/*'];

const MAX_COPIES = 40;

const dayOf = (copyKey) => new Date(parseInt(copyKey.split('/').at(-1), 10)).toDateString();

// The newest copies are kept, and the first one of every day.
const isWorthKeeping = (key, i, keys) => i < MAX_COPIES || !keys[i + 1] || dayOf(key) !== dayOf(keys[i + 1]);

const isIdOrPhoto = (text) => isId(text.replace(/\.jpg$/, ''));

const matchPath = (pattern, pathname) => {
  const wanted = pattern.split('/');
  const given = pathname.split('/');
  const fits = (part, i) => (part.startsWith(':') ? isIdOrPhoto(given[i]) : part === given[i]);
  if (wanted.length !== given.length || !wanted.every(fits)) return null;
  return Object.fromEntries(wanted.flatMap((part, i) => (part.startsWith(':') ? [[part.slice(1), given[i]]] : [])));
};

// What the routes share: the store, who is asking, and the ways to read and change an article.
function createSite({ store, editorPassword, isSecure, address, now }) {
  const records = createRecords(store);
  const session = createSession({ password: editorPassword, isSecure, now });

  const readArticle = async (id) => (await records.read(`articles/${id}`)) || refuse(404, 'not-found');
  const readIssue = async (id) => (await records.read(`issues/${id}`)) || refuse(404, 'not-found');
  const readIssues = () => records.summaries('issues/', (issue) => issue);
  const readSettings = async () => (await records.read('settings')) || {};

  const newsletterOf = async (id) => findNewsletter(await readIssues(), id);

  const readCopy = async (id, copyId) => (await records.read(`copies/${id}/${String(copyId).replace(/[^\w-]/g, '')}`)) || refuse(404, 'not-found');

  const keepCopy = async (id, copy) => {
    await records.write(`copies/${id}/${copy.id}`, copy);
    const keys = (await records.keys(`copies/${id}/`)).sort().reverse();
    await Promise.all(keys.filter((...entry) => !isWorthKeeping(...entry)).map(records.remove));
  };

  // Writers can keep changing an article, and the newsletter keeps the approved version, until it has gone out.
  const requireUnpublished = async (article) => {
    const newsletter = article.approved && (await newsletterOf(article.id));
    if (newsletter?.sentAt) refuse(409, 'published', { article: withState(article), newsletter });
  };

  // "from" holds the page and the number of what it sent, where the page has given them.
  const changeVersion = async (id, name, toChanges, { keepsCopy = false, from = {} } = {}) => {
    const { read, change, noteCopy } = VERSIONS[name];
    const saved = await records.update(`articles/${id}`, async (article) => {
      if (name === 'written') await requireUnpublished(article);
      if (hasArrived(article, from)) return article;
      const changed = change(article, toChanges, now());
      if (changed === article) return article;
      const next = noteArrival(withStoredPhotos(changed), from);
      if (!keepsCopy && !needsCopy(read(article), read(next), now())) return next;
      await keepCopy(id, copyOf(read(article)));
      return noteCopy(next, now());
    });
    return saved || refuse(404, 'not-found');
  };

  return {
    records,
    session,
    memory: createMemory({ isSecure }),
    limits: createLimits({ records, address, now }),
    now,
    hasPassword: Boolean(editorPassword),
    requireEditor(request) {
      if (!editorPassword) refuse(503, 'no-password-set');
      if (!session.isEditor(request)) refuse(401, 'sign-in');
    },
    readArticle,
    readIssue,
    readIssues,
    readSettings,
    newsletterOf,
    requireUnpublished,
    changeVersion,
    readCopy,
    keepCopy,
    withState,
    replyWithArticle: (article, { newsletter, ...options } = {}) =>
      reply({ article: withState(article), ...(newsletter === undefined ? {} : { newsletter }) }, options),
  };
}

// Another website could otherwise have a visitor's own browser send requests here.
const isFromElsewhere = (request) => request.method !== 'GET' && request.headers.get('sec-fetch-site') === 'cross-site';

export function createApi({ store, editorPassword, isSecure = true, address = '', now = Date.now }) {
  const site = createSite({ store, editorPassword, isSecure, address, now });
  const routes = [...createArticleRoutes(site), ...createEditorRoutes(site)];

  return async (request) => {
    const { pathname } = new URL(request.url);
    try {
      if (isFromElsewhere(request)) refuse(403, 'not-from-here');
      const found = routes
        .map(([method, pattern, handle]) => ({ method, handle, parameters: matchPath(pattern, pathname) }))
        .filter(({ parameters }) => parameters);
      const route = found.find(({ method }) => method === request.method);
      if (!route) refuse(found.length ? 405 : 404, 'not-found');
      return await route.handle(request, route.parameters);
    } catch (error) {
      if (error instanceof Refusal) return reply({ reason: error.message, ...error.details }, { status: error.status });
      console.error(error);
      return reply({ reason: 'broken' }, { status: 500 });
    }
  };
}
