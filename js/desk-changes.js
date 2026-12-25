import { call } from './api.js';
import { approvedStore } from './autosave.js';
import { nameOf, writerOf } from './checks.js';
import { compareVersions, createLegend } from './comparison.js';
import { backToNewsletter } from './desk-add.js';
import { createNote, createQuestion } from './desk-writer.js';
import { button, formatMoment, heading, link, paragraph, row } from './parts.js';
import { quote } from './text.js';

// What a writer has changed since the article was added, for the editor to accept or not.
export async function showChanges(desk, id) {
  const { article } = await call('GET', `/api/articles/${id}`);
  if (desk.isListed(id)) desk.setArticle(article);
  const writer = writerOf(article);
  const approved = approvedStore.view(article);
  if (!article.hasPendingChanges) {
    return desk.go('', '', { replaces: true, notice: [paragraph(`There is nothing new in ${quote(nameOf(approved))} any more.`)] });
  }
  const differences = compareVersions(approved, article);

  // The changes then wait for a decision again, unless something else has happened to the article since.
  const takeBack = (choice, { look }, copyId) => async () => {
    try {
      const answer = await call('POST', `/api/articles/${id}/take-back`, { choice, look, copyId });
      desk.setArticle(answer.article);
      return `This is as it was before. What ${writer} changed is waiting for you again.`;
    } catch (error) {
      if (error.reason !== 'changed-elsewhere') throw error;
      desk.setArticle(error.data.article);
      return 'This has been changed since, so it stays as it is now.';
    }
  };

  const decide = (choice, text) => async () => {
    try {
      const { article: decided, copyId } = await call('POST', `/api/articles/${id}/${choice}`, { look: article.look });
      desk.setArticle(decided);
      desk.noteChange({ id, text, takeBack: copyId && takeBack(choice, decided, copyId) });
      return desk.go('', '', { replaces: true });
    } catch (error) {
      if (error.reason !== 'changed-elsewhere') throw error;
      return desk.go('changes', id, { replaces: true, notice: [paragraph(`${writer} has changed it again just now. This is the latest version.`)] });
    }
  };

  desk.setBar(backToNewsletter(desk));
  desk.setSide(
    heading(`What changed in ${quote(nameOf(approved))}`),
    paragraph(`${writer} has changed this since you added it, last ${formatMoment(article.savedAt)}. The newsletter still has the earlier version.`),
    createNote(article),
    createQuestion(article),
    createLegend('New words look like this.', 'Words taken out look like this.'),
    ...differences,
    !differences.length && paragraph('Only the look of the text, a link, or the size or place of a photo is different.'),
    row(
      button('Use the new version', decide('approve', 'The new version is in the newsletter now.'), 'primary large'),
      button('Keep the one in the newsletter', decide('keep-approved', 'This stays as it was.')),
      link('Ask the writer a question', desk.path('ask', id))));
  return desk.showOne(article, 'The new version');
}
