const FONT_FAMILY = "'Nunito Sans', arial, helvetica, sans-serif";
const GREEN = '#9bba77';

export const DEFAULT_CSS = `body { margin: 0; padding: 0; background-color: #f4f4f4; }
.newsletter { margin: 0 auto; background-color: #ffffff; }
.newsletter-title { padding: 12px 20px 10px; font-family: ${FONT_FAMILY}; font-size: 22pt; font-weight: bold; color: #333; margin: 0; word-break: break-word; }
.article { padding: 15px 20px; word-break: break-word; font-family: ${FONT_FAMILY}; }
.article h2 { font-family: ${FONT_FAMILY}; color: #333; margin: 0 0 5px 0; font-size: 20pt; }
.article-body { font-family: ${FONT_FAMILY}; color: #333; }
.article-body p { font-size: 140%; line-height: 1.5; }
.article-body > ul, .article-body > ol { font-size: 140%; line-height: 1.5; }
.article-body li p { font-size: 100%; }
.divider { background-color: ${GREEN}; height: 20px; padding: 0; font-size: 0; line-height: 0; }
`;

function dividerHTML() {
  return `<tr><td class="divider" style="background-color:${GREEN};height:20px;padding:0;font-size:0;line-height:0;">&nbsp;</td></tr>`;
}

function articleHTML(article) {
  return `<tr><td class="article">
  <h2>${article.title || 'Untitled'}</h2>
  <div class="article-body">${article.body || ''}</div>
  <div style="clear:both;"></div>
</td></tr>`;
}

function titleHTML(title) {
  if (!title) return '';
  return `<tr><td class="newsletter-title" style="padding:12px 20px 10px;font-family:${FONT_FAMILY};font-size:22pt;font-weight:bold;color:#333;word-break:break-word;">${title}</td></tr>
${dividerHTML()}`;
}

function isBlank(node) {
  if (node.textContent.trim()) return false;
  return node.nodeType !== Node.ELEMENT_NODE || !(node.matches('img') || node.querySelector('img'));
}

// Margins are zeroed inline because "Copy Articles HTML" does not include the stylesheet.
function trimTrailingSpace(container) {
  while (container.lastChild && isBlank(container.lastChild)) {
    container.lastChild.remove();
  }
  const last = container.lastElementChild;
  if (!last || last !== container.lastChild) return;
  if (last.matches('p, ul, ol, blockquote, h1, h3')) {
    last.style.marginBottom = '0';
  }
  trimTrailingSpace(last);
}

function trimArticleBody(bodyHTML) {
  const wrap = document.createElement('div');
  wrap.innerHTML = bodyHTML;
  trimTrailingSpace(wrap);
  return wrap.innerHTML.trim();
}

export function parseBodyIntoArticles(bodyHTML) {
  if (!bodyHTML || !bodyHTML.trim()) return [];

  const temp = document.createElement('div');
  temp.innerHTML = bodyHTML;

  const articles = [];
  let currentTitle = '';
  let currentBody = '';

  const flushArticle = () => {
    const cleaned = trimArticleBody(currentBody);
    if (currentTitle || cleaned) {
      articles.push({ title: currentTitle, body: cleaned });
    }
    currentTitle = '';
    currentBody = '';
  };

  for (const node of [...temp.childNodes]) {
    if (node.nodeName === 'H2' && isBlank(node)) continue;
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'H2') {
      flushArticle();
      currentTitle = node.textContent;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      currentBody += node.outerHTML;
    } else if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
      currentBody += node.textContent;
    }
  }

  flushArticle();
  return articles;
}

// Email tools can drop or override the stylesheet, so its rules are also written on each element.
function inlineStyles(root, css) {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  const matches = [...sheet.cssRules]
    .filter((rule) => rule.selectorText)
    .flatMap((rule) => [...root.querySelectorAll(rule.selectorText)].map((el) => [el, rule.style.cssText]));
  const ownStyles = new Map(matches.map(([el]) => [el, el.style.cssText]));
  ownStyles.forEach((own, el) => {
    const inherited = matches.filter(([match]) => match === el).map(([, text]) => text);
    el.style.cssText = [...inherited, own].join(' ');
  });
}

function styledArticleHTML(article, css) {
  const table = document.createElement('table');
  table.innerHTML = articleHTML(article);
  inlineStyles(table, css);
  return table.rows[0].outerHTML;
}

function articlesWithDividersHTML(articles, css) {
  return articles.map((article, i) => {
    const row = styledArticleHTML(article, css);
    return i < articles.length - 1 ? row + '\n' + dividerHTML() : row;
  }).join('\n');
}

export function generateArticlesHTML({ css, body }) {
  const articles = parseBodyIntoArticles(body);
  return articlesWithDividersHTML(articles, css || DEFAULT_CSS);
}

// Desktop Outlook ignores max-width, so the [if mso] table fixes the width there.
export function generateFullHTML(newsletter) {
  const { title, css, body } = newsletter;
  const styles = css || DEFAULT_CSS;
  const articles = parseBodyIntoArticles(body);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
${styles}
</style>
</head>
<body>
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table class="newsletter" role="presentation" width="100%" align="center" cellpadding="0" cellspacing="0" style="max-width:600px;">
${titleHTML(title)}
${articlesWithDividersHTML(articles, styles)}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</body>
</html>`;
}

export function generatePreviewHTML(newsletter) {
  return generateFullHTML(newsletter);
}
