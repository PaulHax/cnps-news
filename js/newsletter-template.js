export const FONT_FAMILY = "'Nunito Sans', arial, helvetica, sans-serif";
const GREEN = '#9bba77';

const escapeText = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const DEFAULT_CSS = `body { margin: 0; padding: 0; background-color: #f4f4f4; }
.newsletter { margin: 0 auto; background-color: #ffffff; }
.newsletter-title { padding: 12px 20px 10px; font-family: ${FONT_FAMILY}; font-size: 22pt; font-weight: bold; color: #333; margin: 0; word-break: break-word; }
.article { padding: 15px 20px; word-break: break-word; font-family: ${FONT_FAMILY}; }
.article h2 { font-family: ${FONT_FAMILY}; color: #333; margin: 0 0 5px 0; font-size: 20pt; }
.article-body { font-family: ${FONT_FAMILY}; color: #333; }
.article-body h3 { font-family: ${FONT_FAMILY}; color: #333; margin: 0 0 5px 0; font-size: 18pt; }
.article-body p { font-size: 140%; line-height: 1.5; }
.article-body > ul, .article-body > ol { font-size: 140%; line-height: 1.5; }
.article-body li p { font-size: 100%; }
.article-body hr { border: 0; border-top: 2px solid ${GREEN}; margin: 24px 0; }
.divider { background-color: ${GREEN}; height: 20px; padding: 0; font-size: 0; line-height: 0; }
`;

function dividerHTML(css) {
  return restyledRowHTML(`<tr><td class="divider" style="background-color:${GREEN};height:20px;padding:0;font-size:0;line-height:0;">&nbsp;</td></tr>`, css);
}

function articleHTML(article) {
  const heading = article.title ? `<h2>${article.title}</h2>` : '';
  return `<tr><td class="article">
  ${heading}
  <div class="article-body">${article.body || ''}</div>
  <div style="clear:both;"></div>
</td></tr>`;
}

function titleHTML(title, css) {
  if (!title) return '';
  const row = `<tr><td class="newsletter-title" style="padding:12px 20px 10px;font-family:${FONT_FAMILY};font-size:22pt;font-weight:bold;color:#333;word-break:break-word;">${title}</td></tr>`;
  return `${restyledRowHTML(row, css)}
${dividerHTML(css)}`;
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

// Each H3 starts a subsection, with a rule separating it from whatever precedes it in the article.
function separateSubsections(container) {
  container.querySelectorAll('h3').forEach((heading) => {
    if (isBlank(heading)) {
      heading.remove();
      return;
    }
    while (heading.previousSibling && heading.previousSibling.nodeName !== 'HR' && isBlank(heading.previousSibling)) {
      heading.previousSibling.remove();
    }
    if (heading.previousSibling && !['H2', 'HR'].includes(heading.previousSibling.nodeName)) {
      heading.before(document.createElement('hr'));
    }
  });
}

// A line holding only repeated asterisks, dashes, underscores or equals signs stands for a rule.
function normalizeRules(container) {
  container.querySelectorAll('p, div').forEach((el) => {
    if (/^([*_=\-\u2013\u2014])(\s*\1){2,}$/.test(el.textContent.trim())) {
      el.replaceWith(document.createElement('hr'));
    }
  });
  container.querySelectorAll('hr').forEach((rule) => {
    while (rule.previousSibling && isBlank(rule.previousSibling)) rule.previousSibling.remove();
    while (rule.nextSibling && isBlank(rule.nextSibling)) rule.nextSibling.remove();
  });
}

// Headings are already bold, and a nested strong element would render even heavier.
function unwrapBoldInHeadings(container) {
  container.querySelectorAll(':is(h1, h2, h3) :is(strong, b)').forEach((el) => el.replaceWith(...el.childNodes));
}

export function parseBodyIntoArticles(bodyHTML) {
  if (!bodyHTML || !bodyHTML.trim()) return [];

  const temp = document.createElement('div');
  temp.innerHTML = bodyHTML;
  unwrapBoldInHeadings(temp);
  normalizeRules(temp);
  separateSubsections(temp);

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
      currentTitle = node.innerHTML;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      currentBody += node.outerHTML;
    } else if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
      currentBody += escapeText(node.textContent);
    }
  }

  flushArticle();
  return articles;
}

// Email tools can drop or override the stylesheet, so its rules are also written on each element.
function inlineStyles(root, css) {
  const style = document.implementation.createHTMLDocument('').head.appendChild(document.createElement('style'));
  style.textContent = css;
  const matching = new Map();
  for (const { selectorText, style: { cssText } = {} } of style.sheet.cssRules) {
    if (!selectorText) continue;
    root.querySelectorAll(selectorText).forEach((el) => matching.set(el, [...(matching.get(el) || []), cssText]));
  }
  matching.forEach((texts, el) => {
    el.style.cssText = [...texts, el.style.cssText].join(' ');
  });
}

// The title and the bars bring styles of their own, for a stylesheet that has none for them. Its rules come after those and win.
function restyledRowHTML(html, css) {
  const table = document.createElement('table');
  table.innerHTML = html;
  const cell = table.rows[0].cells[0];
  const own = cell.style.cssText;
  cell.removeAttribute('style');
  inlineStyles(table, css);
  cell.style.cssText = `${own} ${cell.style.cssText}`;
  return table.rows[0].outerHTML;
}

function styledArticleHTML(article, css) {
  const table = document.createElement('table');
  table.innerHTML = articleHTML(article);
  inlineStyles(table, css);
  return table.rows[0].outerHTML;
}

export function findEmptyArticles(body) {
  return parseBodyIntoArticles(body)
    .filter((article) => article.title && !article.body)
    .map((article) => {
      const heading = document.createElement('div');
      heading.innerHTML = article.title;
      return heading.textContent.trim();
    });
}

function articlesWithDividersHTML(articles, css) {
  const divider = dividerHTML(css);
  return articles.map((article, i) => {
    const row = styledArticleHTML(article, css);
    return i < articles.length - 1 ? row + '\n' + divider : row;
  }).join('\n');
}

export function generateArticlesHTML({ css, body }) {
  const articles = parseBodyIntoArticles(body);
  return articlesWithDividersHTML(articles, css || DEFAULT_CSS);
}

// Desktop Outlook ignores max-width, so the [if mso] table fixes the width there.
export function generateNewsletterHTML({ title, css, articles }) {
  const styles = css || DEFAULT_CSS;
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
${titleHTML(title, styles)}
${articlesWithDividersHTML(articles, styles)}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</body>
</html>`;
}

export function generateFullHTML({ title, css, body }) {
  return generateNewsletterHTML({ title, css, articles: parseBodyIntoArticles(body) });
}

export function generatePreviewHTML(newsletter) {
  return generateFullHTML(newsletter);
}
