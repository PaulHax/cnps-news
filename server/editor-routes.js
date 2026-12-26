import { hasArrived, LONGEST_SETTINGS } from '../shared/fields.js';
import { cleanLook } from '../shared/look.js';
import { pickItems } from '../shared/outline.js';
import { noteArrival } from './arrivals.js';
import { createVersionRoutes, MAX_PHOTO_BYTES } from './article-routes.js';
import {
  approve, ask, copyOf, createOwnPiece, duplicateArticle, hasPendingChanges, keepApproved, pickFields, rebuildArticle, setAside, summaryOf, takeBack, VERSIONS,
} from './articles.js';
import { idOf, isId, newId } from './ids.js';
import { changeIssue, createIssue, findNewsletter, insertItems, rebuildIssue, withoutArticles } from './issues.js';
import { readJSON, readPhoto, refuse, reply, takeFitting } from './replies.js';

const MAX_PIECES_BYTES = 4 * 1024 * 1024;
const MAX_PIECES = 100;
const BACKUP_STEP = 5;

const chosenId = ({ id }) => (isId(id) ? id : newId());

const toList = (value) => (Array.isArray(value) ? value : []);

// Each part of the settings is saved by itself, so whatever a request leaves out stays as it is.
const cleanSettings = (input) => ({
  ...Object.fromEntries(Object.entries(LONGEST_SETTINGS).filter(([name]) => name in input).map(([name, longest]) =>
    [name, String(input[name] || '').trim().slice(0, longest)])),
  ...('look' in input ? { look: cleanLook(input.look) } : {}),
});

// Everything the editor's page asks for.
export function createEditorRoutes(site) {
  const {
    records, session, limits, now, hasPassword, requireEditor, readArticle, readIssue, readIssues, readSettings, newsletterOf, requireUnpublished,
    readCopy, keepCopy, replyWithArticle, withState,
  } = site;

  // Another computer may still show a newsletter as it was before it went out. Nothing is added to it any more,
  // except for what is in it already, when a request comes once more because its first answer was lost.
  const requireOpen = async (id, added) => {
    const issue = await readIssue(id);
    const isThere = (pieceId) => issue.items.some((item) => item.id === pieceId);
    if (issue.sentAt && !added.every(isThere)) refuse(409, 'gone-out', { issue });
  };

  // Whichever version is not chosen stays among the earlier copies. The answer names it, so that the decision can be taken back.
  // In a newsletter that has gone out there is nothing left to decide. "issue" is the one that an article is approved for.
  const decide = async (request, id, decision) => {
    const { look, issue } = await readJSON(request);
    if (issue) await requireOpen(issue, [id]);
    let copyId = null;
    const article = await records.update(`articles/${id}`, async (current) => {
      await requireUnpublished(current);
      const next = decision(current, look, now());
      const { read } = VERSIONS[decision === approve ? 'approved' : 'written'];
      copyId = hasPendingChanges(current) ? await keepCopy(id, copyOf(read(current))) : null;
      return next;
    });
    return reply({ article: withState(article || refuse(404, 'not-found')), copyId });
  };

  // An article is in one newsletter only, and one that was deleted is in none.
  const withoutForeign = async (issue, before) => {
    const isBack = before.removedAt && !issue.removedAt;
    const added = isBack ? issue.items : issue.items.filter(({ id }) => !before.items.some((item) => item.id === id));
    if (!added.length) return issue;
    const [issues, keys] = await Promise.all([readIssues(), records.keys('articles/')]);
    const others = issues.filter(({ id }) => id !== issue.id);
    const isUsable = ({ id }) => keys.includes(`articles/${id}`) && !findNewsletter(others, id);
    return withoutArticles(issue, added.filter((item) => !isUsable(item)).map(({ id }) => id));
  };

  const changeAsEditor = async (id, change) =>
    replyWithArticle((await records.update(`articles/${id}`, change)) || refuse(404, 'not-found'));

  // For what the writer has to see or do something about, which is not possible once the newsletter has gone out.
  const changeInTime = (id, change) =>
    changeAsEditor(id, async (article) => {
      await requireUnpublished(article);
      return change(article);
    });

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

  // The new id comes from the old one, so a second attempt, after the first failed half way, finds the copies made by then.
  const useAgain = (issueId) => async (item) => {
    const article = await readArticle(item.id);
    const id = idOf(issueId, item.id);
    const photos = (await Promise.all(article.approved.photos.map(copyPhoto(id)))).flat();
    await records.create(`articles/${id}`, duplicateArticle(article, { id, photos, now: now() }));
    return { ...item, id, isKept: true };
  };

  // As many articles as fit into one answer, beginning with the given one.
  const readPart = async (keys, from) => {
    const collect = async (found) => {
      const step = keys.slice(from + found.length, from + found.length + BACKUP_STEP);
      const all = [...found, ...(await Promise.all(step.map(records.read)))];
      const fitting = takeFitting(all);
      return step.length < BACKUP_STEP || fitting.length < all.length ? fitting : collect(all);
    };
    const part = await collect([]);
    const next = from + part.length;
    return { articles: part.filter(Boolean), next: part.length && next < keys.length ? next : null };
  };

  const entrance = [
    ['POST', '/api/sign-in', async (request) => {
      if (!hasPassword) refuse(503, 'no-password-set');
      const { password } = await readJSON(request);
      await limits.countGuess();
      if (!session.passwordMatches(password)) refuse(403, 'wrong-password');
      await limits.forgetGuesses();
      return reply({}, { headers: { 'set-cookie': session.signIn() } });
    }],

    ['POST', '/api/sign-out', async () => reply({}, { headers: { 'set-cookie': session.signOut() } })],
  ];

  const routes = [
    ['GET', '/api/editor', async () => {
      const [issues, articles, settings] = await Promise.all([readIssues(), records.summaries('articles/', summaryOf), readSettings()]);
      return reply({ issues, waiting: articles.filter(({ id }) => !findNewsletter(issues, id)), settings });
    }],

    ['PUT', '/api/settings', async (request) => {
      const input = cleanSettings(await readJSON(request));
      const settings = await records.update('settings', (current) => ({ ...current, ...input }), {});
      return reply({ settings });
    }],

    ['POST', '/api/issues', async (request) => {
      const input = await readJSON(request);
      const id = chosenId(input);
      const found = await records.read(`issues/${id}`);
      if (found) return reply({ issue: found }, { status: 201 });
      const { title, from, keep } = input;
      const kept = from ? pickItems((await readIssue(from)).items, (item) => toList(keep).includes(item.id)) : [];
      const issue = createIssue({ id, title, items: await Promise.all(kept.map(useAgain(id))), now: now() });
      await records.create(`issues/${id}`, issue);
      return reply({ issue }, { status: 201 });
    }],

    ['GET', '/api/issues/:id', async (_, { id }) => {
      const issue = await readIssue(id);
      const articles = await records.readMany(issue.items.map((item) => `articles/${item.id}`));
      return reply({ issue, articles: articles.map(withState) });
    }],

    ['PATCH', '/api/issues/:id', async (request, { id }) => {
      const input = await readJSON(request);
      const { look } = input.sent ? await readSettings() : {};
      const issue = await records.update(`issues/${id}`, async (current) =>
        (hasArrived(current, input) ? current : noteArrival(await withoutForeign(changeIssue(current, input, look, now()), current), input)));
      return reply({ issue: issue || refuse(404, 'not-found') });
    }],

    ['POST', '/api/issues/:id/pieces', async (request, { id }) => {
      const input = await readJSON(request, MAX_PIECES_BYTES);
      const pieces = toList(input.pieces).filter(Boolean);
      if (pieces.length > MAX_PIECES) refuse(409, 'too-many-pieces');
      await requireOpen(id, pieces.map((piece) => piece.id));
      const articles = await Promise.all(pieces.map(createPiece));
      const items = articles.map(({ id: pieceId }, i) => ({ id: pieceId, inside: pieces[i].inside, pasted: pieces[i].pasted }));
      const issue = await records.update(`issues/${id}`, (current) => withoutForeign(insertItems(current, items, input.before, now()), current));
      return reply({ issue, articles: articles.map(withState) }, { status: 201 });
    }],

    ['POST', '/api/articles/:id/ask', async (request, { id }) => {
      const { question } = await readJSON(request);
      return changeInTime(id, (article) => ask(article, question, now()));
    }],

    ['POST', '/api/articles/:id/approve', (request, { id }) => decide(request, id, approve)],

    ['POST', '/api/articles/:id/keep-approved', (request, { id }) => decide(request, id, keepApproved)],

    ['POST', '/api/articles/:id/take-back', async (request, { id }) => {
      const input = await readJSON(request);
      const copy = await readCopy(id, input.copyId);
      return changeInTime(id, (article) => takeBack(article, input, copy, now()));
    }],

    ['PUT', '/api/articles/:id/aside', async (request, { id }) => {
      const { aside } = await readJSON(request);
      return changeAsEditor(id, (article) => setAside(article, Boolean(aside), now()));
    }],

    // For junk, and for anyone who wants their words or photos gone. The article goes last, so a failed attempt can be repeated.
    ['DELETE', '/api/articles/:id', async (_, { id }) => {
      if (await newsletterOf(id)) refuse(409, 'in-newsletter');
      const { storedPhotos } = await readArticle(id);
      const removed = (await readIssues()).filter(({ items }) => items.some((item) => item.id === id));
      await Promise.all(removed.map((issue) => records.update(`issues/${issue.id}`, (current) => withoutArticles(current, [id]))));
      const copies = await records.keys(`copies/${id}/`);
      await Promise.all([...copies, ...storedPhotos.map((photoId) => `photos/${photoId}`)].map(records.remove));
      await records.remove(`articles/${id}`);
      return reply({});
    }],

    ...createVersionRoutes(site, '/api/articles/:id/approved', 'approved'),

    // The page asks for one part after another, because everything together would not fit into one answer.
    ['GET', '/api/backup', async (request) => {
      const from = Number(new URL(request.url).searchParams.get('from')) || 0;
      const keys = (await records.keys('articles/')).sort();
      const [part, issues, settings] = await Promise.all([readPart(keys, from), readIssues(), readSettings()]);
      return reply({ ...part, ...(from ? {} : { savedAt: now(), issues, settings }) });
    }],

    ['POST', '/api/backup/missing', async (request) => {
      const wanted = await readJSON(request);
      const findMissing = async (kind) => {
        const stored = new Set(await records.keys(`${kind}/`));
        return [kind, toList(wanted[kind]).filter((id) => isId(id) && !stored.has(`${kind}/${id}`))];
      };
      return reply(Object.fromEntries(await Promise.all(['articles', 'issues', 'photos'].map(findMissing))));
    }],

    // Brings back what is in a saved copy and no longer here. Whatever is still here stays as it is.
    ['POST', '/api/backup', async (request) => {
      const { articles, issues, settings } = await readJSON(request, MAX_PIECES_BYTES);
      const add = (kind, rebuild) => (record) => isId(record?.id) && records.create(`${kind}/${record.id}`, rebuild(record, now()));
      await Promise.all([
        ...toList(articles).map(add('articles', rebuildArticle)),
        ...toList(issues).map(add('issues', rebuildIssue)),
        settings && records.create('settings', cleanSettings(settings)),
      ]);
      return reply({});
    }],

    ['PUT', '/api/backup/photos/:id', async (request, { id }) => {
      await records.createFile(`photos/${id}`, await readPhoto(request, MAX_PHOTO_BYTES));
      return reply({});
    }],
  ];

  const withPassword = ([method, path, answer]) => [method, path, (request, parameters) => {
    requireEditor(request);
    return answer(request, parameters);
  }];

  return [...entrance, ...routes.map(withPassword)];
}
