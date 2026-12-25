import { createVersionRoutes } from './article-routes.js';
import { approve, ask, copyOf, createOwnPiece, duplicateArticle, hasPendingChanges, keepApproved, pickFields, setAside, summaryOf, VERSIONS } from './articles.js';
import { idOf, isId, newId } from './ids.js';
import { changeIssue, createIssue, findNewsletter, insertItems } from './issues.js';
import { readJSON, refuse, reply } from './replies.js';

const MAX_PIECES_BYTES = 4 * 1024 * 1024;
const MAX_PIECES = 100;
const LONGEST_SETTING = { helpName: 200, helpPhone: 100, helpEmail: 200, deadline: 200 };
// Netlify's functions answer with at most 6 MB.
const MAX_BACKUP_BYTES = 2_500_000;
const BACKUP_STEP = 5;

const chosenId = ({ id }) => (isId(id) ? id : newId());

// Everything the editor's page asks for, which all needs the password.
export function createEditorRoutes(site) {
  const {
    records, session, limits, now, hasPassword, requireEditor, readArticle, readIssue, readIssues, readSettings, newsletterOf, keepCopy, replyWithArticle, withState,
  } = site;

  // Whichever version is not chosen stays among the earlier copies.
  const decide = async (request, id, decision) => {
    requireEditor(request);
    const { look } = await readJSON(request);
    const article = await records.update(`articles/${id}`, async (current) => {
      const next = decision(current, look, now());
      if (hasPendingChanges(current)) await keepCopy(id, copyOf(VERSIONS[decision === approve ? 'approved' : 'written'].read(current)));
      return next;
    });
    return replyWithArticle(article || refuse(404, 'not-found'));
  };

  const changeAsEditor = async (id, change) =>
    replyWithArticle((await records.update(`articles/${id}`, change)) || refuse(404, 'not-found'));

  // An article that exists already was made by the same request, sent again because the first answer was lost.
  const createPiece = async (piece) => {
    const article = createOwnPiece({ id: chosenId(piece), fields: pickFields(piece.fields || {}), now: now() });
    return (await records.create(`articles/${article.id}`, article)) ? article : readArticle(article.id);
  };

  // Every article has photos of its own, so deleting one never takes a photo away from another.
  const copyPhoto = (articleId) => async (photo) => {
    const bytes = await records.readFile(`photos/${photo.id}`);
    if (!bytes) return [];
    const id = idOf(articleId, bytes);
    await records.writeFile(`photos/${id}`, bytes);
    return [{ ...photo, id }];
  };

  const useAgain = async (item) => {
    const article = await readArticle(item.id);
    const id = newId();
    const photos = (await Promise.all(article.approved.photos.map(copyPhoto(id)))).flat();
    await records.create(`articles/${id}`, duplicateArticle(article, { id, photos, now: now() }));
    return { ...item, id, isKept: true };
  };

  const readPart = async (keys, from) => {
    const read = async (at, size) => {
      if (at >= keys.length || size > MAX_BACKUP_BYTES) return [];
      const found = await records.readMany(keys.slice(at, at + BACKUP_STEP));
      return [found, ...(await read(at + BACKUP_STEP, size + JSON.stringify(found).length))];
    };
    const steps = await read(from, 0);
    const next = from + steps.length * BACKUP_STEP;
    return { articles: steps.flat(), next: next < keys.length ? next : null };
  };

  return [
    ['POST', '/api/sign-in', async (request) => {
      if (!hasPassword) refuse(503, 'no-password-set');
      const { password } = await readJSON(request);
      await limits.countGuess();
      if (!session.passwordMatches(password)) refuse(403, 'wrong-password');
      await limits.forgetGuesses();
      return reply({}, { headers: { 'set-cookie': session.signIn() } });
    }],

    ['POST', '/api/sign-out', async () => reply({}, { headers: { 'set-cookie': session.signOut() } })],

    ['GET', '/api/editor', async (request) => {
      requireEditor(request);
      const [issues, articles, settings] = await Promise.all([readIssues(), records.summaries('articles/', summaryOf), readSettings()]);
      return reply({ issues, waiting: articles.filter(({ id }) => !findNewsletter(issues, id)), settings });
    }],

    ['PUT', '/api/settings', async (request) => {
      requireEditor(request);
      const input = await readJSON(request);
      const settings = Object.fromEntries(
        Object.entries(LONGEST_SETTING).map(([name, longest]) => [name, String(input[name] || '').trim().slice(0, longest)])
      );
      await records.write('settings', settings);
      return reply({ settings });
    }],

    ['POST', '/api/issues', async (request) => {
      requireEditor(request);
      const input = await readJSON(request);
      const id = chosenId(input);
      const found = await records.read(`issues/${id}`);
      if (found) return reply({ issue: found }, { status: 201 });
      const { title, from, keep = [] } = input;
      const kept = from ? (await readIssue(from)).items.filter((item) => keep.includes(item.id)) : [];
      const issue = createIssue({ id, title, items: await Promise.all(kept.map(useAgain)), now: now() });
      await records.create(`issues/${id}`, issue);
      return reply({ issue }, { status: 201 });
    }],

    ['GET', '/api/issues/:id', async (request, { id }) => {
      requireEditor(request);
      const issue = await readIssue(id);
      const articles = await records.readMany(issue.items.map((item) => `articles/${item.id}`));
      return reply({ issue, articles: articles.map(withState) });
    }],

    ['PATCH', '/api/issues/:id', async (request, { id }) => {
      requireEditor(request);
      const input = await readJSON(request);
      const issue = await records.update(`issues/${id}`, (current) => changeIssue(current, input, now()));
      return reply({ issue: issue || refuse(404, 'not-found') });
    }],

    ['POST', '/api/issues/:id/pieces', async (request, { id }) => {
      requireEditor(request);
      const input = await readJSON(request, MAX_PIECES_BYTES);
      const pieces = (Array.isArray(input.pieces) ? input.pieces : []).filter(Boolean);
      if (pieces.length > MAX_PIECES) refuse(409, 'too-many-pieces');
      await readIssue(id);
      const articles = await Promise.all(pieces.map(createPiece));
      const items = articles.map((article, i) => ({ id: article.id, inside: pieces[i].inside }));
      const issue = await records.update(`issues/${id}`, (current) => insertItems(current, items, input.before, now()));
      return reply({ issue, articles: articles.map(withState) }, { status: 201 });
    }],

    ['POST', '/api/articles/:id/ask', async (request, { id }) => {
      requireEditor(request);
      const { question } = await readJSON(request);
      return changeAsEditor(id, (article) => ask(article, question, now()));
    }],

    ['POST', '/api/articles/:id/approve', (request, { id }) => decide(request, id, approve)],

    ['POST', '/api/articles/:id/keep-approved', (request, { id }) => decide(request, id, keepApproved)],

    ['PUT', '/api/articles/:id/aside', async (request, { id }) => {
      requireEditor(request);
      const { aside } = await readJSON(request);
      return changeAsEditor(id, (article) => setAside(article, Boolean(aside), now()));
    }],

    // For junk, and for anyone who wants their words or photos gone. The article goes last, so a failed attempt can be repeated.
    ['DELETE', '/api/articles/:id', async (request, { id }) => {
      requireEditor(request);
      if (await newsletterOf(id)) refuse(409, 'in-newsletter');
      const { storedPhotos } = await readArticle(id);
      const copies = await records.keys(`copies/${id}/`);
      await Promise.all([...copies, ...storedPhotos.map((photoId) => `photos/${photoId}`)].map(records.remove));
      await records.remove(`articles/${id}`);
      return reply({});
    }],

    ...createVersionRoutes(site, '/api/articles/:id/approved', 'approved', requireEditor),

    // The page asks for one part after another, because everything together would not fit into one answer.
    ['GET', '/api/backup', async (request) => {
      requireEditor(request);
      const from = Number(new URL(request.url).searchParams.get('from')) || 0;
      const keys = (await records.keys('articles/')).sort();
      const [part, issues, settings] = await Promise.all([readPart(keys, from), readIssues(), readSettings()]);
      return reply({ ...part, ...(from ? {} : { savedAt: now(), issues, settings }) });
    }],
  ];
}
