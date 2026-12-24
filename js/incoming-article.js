import { hasArticle, readArticle } from './article-link.js';
import { articleToHTML, cleanArticleBody } from './article.js';

export function initIncomingArticle({ banner, getNewsletterName, onAdd, onError }) {
  const message = banner.querySelector('.incoming-message');
  let article = null;

  const close = () => {
    article = null;
    banner.hidden = true;
    history.replaceState(null, '', location.pathname + location.search);
  };

  // Links can come from anyone, so the body is cleaned again and nothing is added without a click.
  const open = async () => {
    if (!hasArticle(location.hash)) return;
    try {
      const { title, author, body } = await readArticle(location.hash);
      article = { title, body: cleanArticleBody(body) };
      message.textContent = `“${title}” by ${author} is ready to add to ${getNewsletterName()}.`;
      banner.hidden = false;
    } catch {
      close();
      onError('That article link is incomplete. Copy the whole link from the email.');
    }
  };

  banner.querySelector('.incoming-add').addEventListener('click', () => {
    onAdd(articleToHTML(article));
    close();
  });
  banner.querySelector('.incoming-dismiss').addEventListener('click', close);
  window.addEventListener('hashchange', open);

  return { open };
}
