import { call } from './api.js';
import { approvedStore } from './autosave.js';
import { nameOf, writerOf } from './checks.js';
import { compareVersions, createLegend } from './comparison.js';
import { button, formatMoment, heading, link, paragraph, row } from './parts.js';
import { quote } from './text.js';

// What a writer has changed since the article was approved, for the editor to accept or not.
export async function showChanges(desk, id) {
  const { article } = await call('GET', `/api/articles/${id}`);
  if (desk.isListed(id)) desk.setArticle(article);
  if (!article.hasPendingChanges) return desk.go('', '', { replaces: true });
  const writer = writerOf(article);
  const approved = approvedStore.view(article);
  const differences = compareVersions(approved, article);

  const decide = (choice, text) => async () => {
    try {
      const { article: decided } = await call('POST', `/api/articles/${id}/${choice}`, { look: article.look });
      desk.setArticle(decided);
      desk.go('', '', { replaces: true, notice: [paragraph(text)] });
    } catch (error) {
      if (error.reason !== 'changed-elsewhere') throw error;
      desk.go('changes', id, { replaces: true, notice: [paragraph(`${writer} has changed it again just now. This is the latest version.`)] });
    }
  };

  desk.setBar(link('Back to the newsletter', desk.path()));
  desk.setSide(
    heading(`What changed in ${quote(nameOf(approved))}`),
    paragraph(`${writer} changed this ${formatMoment(article.savedAt)}. The newsletter still has the version you approved.`),
    createLegend('New words look like this.', 'Words taken out look like this.'),
    ...differences,
    !differences.length && paragraph('Only the look of the text, a link, or the size or place of a photo is different.'),
    row(
      button('Use the new version', decide('approve', `The new version of ${quote(nameOf(article))} is in the newsletter now.`), 'primary large'),
      button('Keep the version I approved', decide('keep-approved', `The version of ${quote(nameOf(approved))} that you approved stays in the newsletter.`))));
  desk.showOne(article, 'The new version');
}
