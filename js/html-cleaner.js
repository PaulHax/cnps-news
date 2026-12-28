import DOMPurify from './vendor/dompurify.js';

const ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'p', 'a', 'strong', 'em', 'b', 'i', 'ul', 'ol', 'li', 'br', 'blockquote', 'hr',
];
const ALLOWED_ATTR = ['href', 'target', 'rel'];

const PURIFY_CONFIG = {
  ALLOWED_TAGS,
  ALLOWED_ATTR,
  KEEP_CONTENT: true,
  ALLOW_DATA_ATTR: false,
};

function normalizeDOM(container) {
  container.querySelectorAll('b').forEach((el) => {
    const strong = document.createElement('strong');
    strong.innerHTML = el.innerHTML;
    el.replaceWith(strong);
  });

  container.querySelectorAll('i').forEach((el) => {
    const em = document.createElement('em');
    em.innerHTML = el.innerHTML;
    el.replaceWith(em);
  });

  container.querySelectorAll('a').forEach((el) => {
    el.setAttribute('target', '_blank');
    el.setAttribute('rel', 'noopener');
    const href = el.getAttribute('href') || '';
    if (href && !/^(https?:|mailto:|tel:)/i.test(href)) {
      el.removeAttribute('href');
    }
  });

  collapseEmptyParagraphs(container);
  cleanExcessiveBrs(container);
  convertLineBreaksToParagraphs(container);
  removeEmptyInlines(container);
}

function collapseEmptyParagraphs(container) {
  const paragraphs = [...container.querySelectorAll('p')];
  let prevWasEmpty = false;
  for (const p of paragraphs) {
    const isEmpty = !p.textContent.trim() && !p.querySelector('img, br');
    if (isEmpty && prevWasEmpty) {
      p.remove();
    }
    prevWasEmpty = isEmpty;
  }
}

function cleanExcessiveBrs(container) {
  const brs = [...container.querySelectorAll('br')];
  let consecutive = 0;
  for (const br of brs) {
    const next = br.nextSibling;
    if (next && next.nodeName === 'BR') {
      consecutive++;
      if (consecutive >= 2) {
        br.remove();
      }
    } else {
      consecutive = 0;
    }
  }
}

const LONGEST_LIST_LINE = 80;

function splitLines(paragraph) {
  const lines = [...paragraph.querySelectorAll('br')].map((br) => {
    const range = document.createRange();
    range.setStart(paragraph, 0);
    range.setEndBefore(br);
    const line = document.createElement('p');
    line.append(range.extractContents());
    br.remove();
    return line;
  });
  const lastLine = document.createElement('p');
  lastLine.append(...paragraph.childNodes);
  return [...lines, lastLine].filter((line) => line.textContent.trim());
}

// Email and Word text often separates paragraphs with line breaks. Blocks made only of short lines,
// such as names, addresses and poems, rely on their line breaks and stay together.
function convertLineBreaksToParagraphs(container) {
  container.querySelectorAll('p').forEach((paragraph) => {
    if (!paragraph.querySelector('br')) return;
    const lines = splitLines(paragraph.cloneNode(true));
    if (lines.some((line) => line.textContent.trim().length > LONGEST_LIST_LINE)) paragraph.replaceWith(...lines);
  });
}

function removeEmptyInlines(container) {
  container.querySelectorAll('strong, em, a').forEach((el) => {
    if (!el.textContent.trim() && !el.querySelector('img')) {
      // A space or a line break between words can be bold or italic by itself, and still separates them.
      el.replaceWith(...(el.parentElement.textContent.trim() ? el.childNodes : []));
    }
  });
}

// Word draws a divider typed as *** or --- as a border on the paragraph above it.
function convertBordersToRules(container) {
  const hasBorder = (el, side) =>
    !['', 'none', 'hidden'].includes(el.style[`border${side}Style`]) && parseFloat(el.style[`border${side}Width`]) !== 0;

  container.querySelectorAll('p, div').forEach((el) => {
    if (hasBorder(el, 'Left') || hasBorder(el, 'Right')) return;
    if (hasBorder(el, 'Top')) el.before(document.createElement('hr'));
    if (hasBorder(el, 'Bottom')) el.after(document.createElement('hr'));
  });
}

// Lower heading levels and Word's Subtitle style all mark a subsection, which the newsletter writes as H3.
function convertSubheadings(container) {
  container.querySelectorAll('h4, h5, h6, p.MsoSubtitle').forEach((el) => {
    const heading = document.createElement('h3');
    heading.innerHTML = el.innerHTML;
    el.replaceWith(heading);
  });
}

function preClean(html) {
  // A parsed document is inert: event handlers in unsanitized HTML cannot run.
  const temp = new DOMParser().parseFromString(html, 'text/html').body;
  convertBordersToRules(temp);
  convertSubheadings(temp);

  // Convert styled spans to semantic tags (Google Docs uses these)
  temp.querySelectorAll('span').forEach((el) => {
    const fw = el.style.fontWeight;
    const isBold = fw === 'bold' || fw === '700' || parseInt(fw) >= 700;
    const isItalic = el.style.fontStyle === 'italic';

    if (isBold && isItalic) {
      const strong = document.createElement('strong');
      const em = document.createElement('em');
      em.innerHTML = el.innerHTML;
      strong.appendChild(em);
      el.replaceWith(strong);
    } else if (isBold) {
      const strong = document.createElement('strong');
      strong.innerHTML = el.innerHTML;
      el.replaceWith(strong);
    } else if (isItalic) {
      const em = document.createElement('em');
      em.innerHTML = el.innerHTML;
      el.replaceWith(em);
    }
  });

  // Strip fake bold/italic (tags that override themselves to normal)
  temp.querySelectorAll('b, strong').forEach((el) => {
    if (el.style.fontWeight === 'normal' || el.style.fontWeight === '400') {
      el.replaceWith(...el.childNodes);
    }
  });
  temp.querySelectorAll('i, em').forEach((el) => {
    if (el.style.fontStyle === 'normal') {
      el.replaceWith(...el.childNodes);
    }
  });

  return temp.innerHTML;
}

export function cleanHTML(dirty, settings = {}) {
  if (!dirty || !dirty.trim()) return '';

  const preCleaned = preClean(dirty);
  const sanitized = DOMPurify.sanitize(preCleaned, { ...PURIFY_CONFIG, ...settings });

  const temp = document.createElement('div');
  temp.innerHTML = sanitized;
  normalizeDOM(temp);

  return temp.innerHTML.trim();
}

// Lists the heading above each pasted picture, since pictures do not survive cleaning.
function findPictureLocations(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const isTrackingPixel = (img) => ['0', '1'].includes(img.getAttribute('width'));
  let heading = '';
  return [...doc.querySelectorAll('h1, h2, h3, img')].flatMap((el) => {
    if (el.tagName === 'IMG') return isTrackingPixel(el) ? [] : [heading];
    heading = el.textContent.replace(/\s+/g, ' ').trim() || heading;
    return [];
  });
}

export function handlePaste(event) {
  event.preventDefault();
  const html = event.clipboardData.getData('text/html');
  const text = event.clipboardData.getData('text/plain');
  const raw = html || `<p>${text.replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}</p>`;
  return { html: cleanHTML(raw), pictureLocations: findPictureLocations(html) };
}
