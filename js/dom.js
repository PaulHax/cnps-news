export const byId = (id) => document.getElementById(id);

const setProperty = (el, [name, value]) => {
  if (value === undefined || value === null || value === false) return;
  if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
  else if (name in el && !name.includes('-')) el[name] = value;
  else el.setAttribute(name, value === true ? '' : value);
};

// Text is always added as text, so names and titles typed by other people cannot become markup.
export function make(tagName, properties = {}, ...children) {
  const el = document.createElement(tagName);
  Object.entries(properties).forEach((property) => setProperty(el, property));
  el.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return el;
}

export function renameElement(el, tagName) {
  const renamed = el.ownerDocument.createElement(tagName);
  renamed.append(...el.childNodes);
  el.replaceWith(renamed);
  return renamed;
}

// Puts whatever stands beside or between the given kind of elements into elements of its own. A line break there counts as well, as an empty line.
export function wrapBetween(parent, selector, create) {
  const isOne = (node) => node.nodeType === Node.ELEMENT_NODE && (node.matches(selector) || Boolean(node.querySelector(selector)));
  const hasContent = (node) =>
    node.nodeType !== Node.COMMENT_NODE && (Boolean(node.textContent.trim()) || node.nodeName === 'BR' || Boolean(node.querySelector?.('br, img')));
  [...parent.childNodes]
    .reduce(([run, ...earlier], node) => (isOne(node) ? [[], run, ...earlier] : [[...run, node], ...earlier]), [[]])
    .filter((run) => run.some(hasContent))
    .forEach((run) => {
      const el = create();
      run[0].before(el);
      el.append(...run);
    });
}

export const show = (el, isVisible) => {
  el.hidden = !isVisible;
};

export const textNodesIn = (el) => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
};

const withoutSpaces = (text) => text.replace(/\s/g, '');

// Finds words in a text, however it is divided into lines and tags, and answers with the range they take up.
// "line" is the whole paragraph they are in. Where that is in the text more than once, the last one counts.
export function findWords(nodes, words, line = words) {
  const letters = nodes.flatMap((node) => [...Array(node.data.length).keys()].filter((i) => /\S/.test(node.data[i])).map((i) => ({ node, i })));
  const text = letters.map(({ node, i }) => node.data[i]).join('');
  const [wanted, around] = [words, line].map(withoutSpaces);
  const start = text.lastIndexOf(around);
  const at = start < 0 || !wanted ? -1 : text.indexOf(wanted, start);
  if (at < 0) return null;
  const range = nodes[0].ownerDocument.createRange();
  const [first, last] = [letters[at], letters[at + wanted.length - 1]];
  range.setStart(first.node, first.i);
  range.setEnd(last.node, last.i + 1);
  return range;
}

// Whoever is in a box, with the keyboard perhaps on the screen, should stay there.
export const isTyping = () => Boolean(document.activeElement?.matches('input:not([type=file]):not([type=radio]):not([type=checkbox]), textarea, [contenteditable=true]'));

// Some browsers end a step of Undo whenever a piece of the page is replaced, so the words change inside the piece that is there.
export const setText = (el, text) => {
  const [first, ...others] = el.childNodes;
  if (el.textContent === text) return;
  if (first?.nodeType === Node.TEXT_NODE && !others.length) first.data = text;
  else el.textContent = text;
};
