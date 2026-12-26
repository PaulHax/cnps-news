import { fingerprint } from '../shared/fields.js';
import { cleanArticleBody, cleanPastedBody, escapeHTML, linkAddresses, normalizeUrl, textToHTML } from './article.js';
import { findWords, make, setText, show, textNodesIn } from './dom.js';
import { getPastedPictures, joinVerses } from './pasted.js';
import { countWords, isNewerVersion, isSimilar } from './repeats.js';
import { tidy } from './text.js';

// Without a paragraph to begin with, some browsers leave the first line outside of any.
const EMPTY = '<p><br></p>';
// Fewer words than this are soon typed again.
const MANY_WORDS = 20;
const DEEPEST_LIST = 5;
// More steps than anybody takes before pressing Undo.
const MOST_STEPS = 200;

let nextId = 0;

const select = (range) => {
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
};

const rangeOf = (el) => {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range;
};

// Inside the last paragraph, because some browsers put words that are typed behind it outside of any.
const rangeAtEnd = (body) => {
  const range = rangeOf([...body.querySelectorAll('p, li, h3, blockquote')].at(-1) || body);
  range.collapse(false);
  return range;
};

const rangeBehind = (body, count) => {
  const nodes = textNodesIn(body);
  const startOf = (node) => nodes.slice(0, nodes.indexOf(node)).reduce((sum, { length }) => sum + length, 0);
  const node = nodes.find((one) => startOf(one) + one.length >= count);
  if (!node) return rangeAtEnd(body);
  const range = rangeOf(node);
  range.setStart(node, count - startOf(node));
  range.collapse(true);
  return range;
};

const withPlainSpaces = (text) => text.replace(/\u00a0/g, ' ');

const wordsAround = (body, cursor) => {
  const [before, after] = [rangeOf(body), rangeOf(body)];
  before.setEnd(cursor.startContainer, cursor.startOffset);
  after.setStart(cursor.endContainer, cursor.endOffset);
  return [before, after].map((range) => withPlainSpaces(range.toString()));
};

// Where the cursor belongs once other words have taken the place of those it was in: at the end if it was there,
// or else behind the same words as before, or in front of the same.
const findCursor = (body, [before, after]) => {
  const text = withPlainSpaces(body.textContent);
  if (!after.trim()) return rangeAtEnd(body);
  return rangeBehind(body, !text.startsWith(before) && text.endsWith(after) ? text.length - after.length : before.length);
};

const elementAt = ({ startContainer }) =>
  startContainer.nodeType === Node.ELEMENT_NODE ? startContainer : startContainer.parentElement;

// A phrase copied from a page arrives as a whole paragraph, but belongs inside the sentence it is pasted into.
// The cleaning drops the spaces around it, and the plain version of the same words still has them.
const unwrapPhrase = (html, plain) => {
  const holder = document.createElement('template');
  holder.innerHTML = html;
  const [first, ...rest] = holder.content.children;
  if (!first?.matches('p') || rest.length) return html;
  return `${/^[ \u00a0]/.test(plain) ? ' ' : ''}${first.innerHTML}${/[ \u00a0]$/.test(plain) ? ' ' : ''}`;
};

const setPressed = (el, isPressed) => {
  if (el.getAttribute('aria-pressed') !== String(isPressed)) el.setAttribute('aria-pressed', isPressed);
};

// Changes go through execCommand because it is the only way to edit rich text that the browser's Undo can reverse.
const run = (command, value) => document.execCommand(command, false, value);

const isUndoKey = ({ key, ctrlKey, metaKey, shiftKey, altKey }) => key.toLowerCase() === 'z' && (ctrlKey || metaKey) && !shiftKey && !altKey;

export function createWritingBox({ label, hint, start, onChange, onPictures }) {
  const id = `writing-box-${(nextId += 1)}`;
  // What a link will cover, and what was chosen, or where the cursor was, when the link was asked for.
  let linkRange = null;
  let chosenRange = null;
  // Paragraphs that came with the article are whole paragraphs, however short they are. So are those that were emptied at once.
  let whole = new WeakSet();
  // Whether everything that is chosen is about to be deleted, rather than a letter.
  let isEmptying = false;
  let before = { html: '', count: 0 };
  // The changes made with several commands: the text before each, and marks of all the texts that were in the box since then.
  let changes = [];
  let isChanging = false;
  let isStillAsked = () => false;

  const body = make('div', {
    className: 'writing-box-body',
    contentEditable: 'true',
    role: 'textbox',
    'aria-multiline': 'true',
    'aria-labelledby': `${id}-label`,
    'aria-describedby': hint ? `${id}-hint` : null,
  });
  const message = make('p', { className: 'message', role: 'status' });

  const tool = (text, onclick, className = '') => make('button', { type: 'button', className, onclick }, text);
  const boldButton = tool('Bold', () => run('bold'), 'tool-bold');
  const italicButton = tool('Italic', () => run('italic'), 'tool-italic');
  const linkButton = tool('Add a link', () => openLinkForm(), 'tool-link');
  const undoButton = tool('Undo', () => undo());
  undoButton.dataset.repeats = '';
  const tools = make('div', { className: 'writing-box-tools', role: 'toolbar', 'aria-label': 'Formatting' },
    boldButton, italicButton, linkButton, undoButton);

  const linkWords = make('input', { autocomplete: 'off' });
  const linkAddress = make('input', { inputMode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const linkMessage = make('p', { className: 'message error', role: 'alert' });
  const removeLink = make('button', { type: 'button', className: 'button', onclick: () => unlink() }, 'Take the link out');
  const linkForm = make('div', { className: 'link-form', role: 'group', 'aria-label': 'Link', hidden: true },
    make('label', { className: 'field' }, 'Words that people will press', linkWords),
    make('label', { className: 'field' }, 'Web or email address', make('span', { className: 'hint' }, 'For example, www.cnps.org'), linkAddress),
    linkMessage,
    make('div', { className: 'buttons' },
      make('button', { type: 'button', className: 'button primary', onclick: () => applyLink() }, 'Add the link'),
      make('button', { type: 'button', className: 'button', onclick: () => closeLinkForm(chosenRange) }, 'Cancel'),
      removeLink));

  const question = make('div', { className: 'writing-box-question', role: 'alert', hidden: true });

  const element = make('div', { className: 'field' },
    make('span', { id: `${id}-label`, className: 'label' }, label),
    hint && make('span', { id: `${id}-hint`, className: 'hint' }, hint),
    start,
    make('div', { className: 'writing-box' },
      make('div', { className: 'writing-box-head' }, tools, question, linkForm),
      body),
    message);

  const remember = () => { before = { html: body.innerHTML, count: countWords(body.textContent) }; };

  const getHTML = () => {
    const copy = body.cloneNode(true);
    const isWhole = [...body.children].map((el) => whole.has(el));
    joinVerses(copy, [...copy.children].filter((el, i) => isWhole[i]));
    return linkAddresses(cleanArticleBody(copy.innerHTML));
  };

  const setHTML = (html) => {
    const around = document.activeElement === body && currentRange() && wordsAround(body, currentRange());
    body.innerHTML = cleanArticleBody(html || '') || EMPTY;
    // Words typed after a divider at the very end would otherwise land above it.
    if (body.lastElementChild?.matches('hr')) body.append(make('p', {}, make('br')));
    whole = new WeakSet([...body.children].filter((el) => el.textContent.trim()));
    changes = [];
    remember();
    show(question, false);
    if (around) select(findCursor(body, around));
  };

  // Two buttons that stay in view above the text until one of them is pressed, or the question no longer holds.
  const ask = (text, stillHolds, ...answers) => {
    isStillAsked = stillHolds;
    const createAnswer = ([words, action], i) =>
      make('button', {
        type: 'button',
        className: `button${i ? '' : ' primary'}`,
        onclick({ detail }) {
          show(question, false);
          action?.();
          // A press by key, which counts no clicks, needs a place for the keyboard to go on from.
          if (!detail) body.focus({ preventScroll: true });
        },
      }, words);
    question.replaceChildren(make('p', {}, text), make('div', { className: 'buttons' }, answers.map(createAnswer)));
    show(question, true);
  };

  const currentRange = () => {
    const selection = getSelection();
    const range = selection.rangeCount ? selection.getRangeAt(0) : null;
    return range && body.contains(range.commonAncestorContainer) ? range : null;
  };

  const isIn = (selector) => Boolean(currentRange() && elementAt(currentRange()).closest(selector));

  const markOfText = () => fingerprint(body.innerHTML);

  const noteChange = (origin) => { changes = [...changes, { origin, since: [markOfText()] }]; };

  const change = (...steps) => {
    const origin = body.innerHTML;
    isChanging = true;
    steps.forEach((step) => step());
    isChanging = false;
    noteChange(origin);
  };

  const undoWhile = (isWanted) => {
    for (let i = 0; i < MOST_STEPS && isWanted() && document.queryCommandEnabled('undo'); i += 1) run('undo');
  };

  // Whoever undoes a change of several commands never sees the texts between them.
  const passOver = () => {
    const last = changes.at(-1);
    if (!last) return;
    const at = last.since.lastIndexOf(markOfText());
    last.since = last.since.slice(0, at + 1);
    if (at >= 0) return;
    undoWhile(() => body.innerHTML !== last.origin);
    changes = changes.slice(0, -1);
  };

  // The browser remembers the changes in all boxes of the page as one row. Those made in other boxes since then stay as they are.
  function undo() {
    const start = body.innerHTML;
    const others = [...document.querySelectorAll('input, textarea')].map((el) => ({ el, value: el.value }));
    undoWhile(() => body.innerHTML === start);
    passOver();
    others.filter(({ el, value }) => el.value !== value).forEach(({ el, value }) => {
      el.value = value;
      el.dispatchEvent(new Event('input'));
    });
    body.focus({ preventScroll: true });
  }

  // Makes the paragraph with the cursor an ordinary one, outside of any list or quotation.
  const makePlain = () => {
    for (let i = 0; i < DEEPEST_LIST && isIn('ul, ol, blockquote'); i += 1) run('outdent');
    run('formatBlock', 'p');
  };

  // Words that take the place of a whole text become part of the heading or the list that it begins with.
  const isPlainNeeded = () => {
    const range = currentRange();
    return Boolean(range) && !range.collapsed && range.toString().trim() === body.textContent.trim() && !body.firstElementChild?.matches('p');
  };

  // Three clicks choose a paragraph up to the start of the next one, which would then be joined to whatever takes its place.
  // Answers whether the choice had to be made shorter.
  const leaveNext = () => {
    const range = currentRange();
    if (!range?.toString().trim()) return false;
    const last = textNodesIn(body).filter((node) => range.intersectsNode(node) && (node !== range.endContainer || range.endOffset > 0)).at(-1);
    if (last === range.endContainer) return false;
    const rest = range.cloneRange();
    rest.setStart(last, last.length);
    if (rest.cloneContents().querySelector('hr')) return false;
    range.setEnd(last, last.length);
    select(range);
    return true;
  };

  // Puts something where the cursor is, or in place of what is chosen.
  const put = (command, words) => {
    leaveNext();
    if (isPlainNeeded()) change(() => run('delete'), makePlain, () => run(command, words));
    else run(command, words);
  };

  const replaceAll = (html) => {
    before = { html: '', count: 0 };
    body.focus({ preventScroll: true });
    select(rangeOf(body));
    put('insertHTML', html);
  };

  const askIfTwice = (html) => {
    const isTwice = () => isNewerVersion(html, body.innerHTML);
    if (isTwice()) ask('The article is in the box twice now.', isTwice, ['Keep only the new one', () => replaceAll(html)], ['Keep both']);
  };

  const insert = (html) => {
    put('insertHTML', html);
    askIfTwice(html);
  };

  // Goes in as if it had been pasted at the end, so Undo takes it out again.
  const append = (html) => {
    const added = cleanArticleBody(html);
    body.focus({ preventScroll: true });
    select(rangeAtEnd(body));
    if (!body.textContent.trim()) return insert(added);
    change(() => run('insertParagraph'), makePlain, () => run('insertHTML', added));
    return askIfTwice(added);
  };

  const askAboutLostWords = ({ html, count }) => {
    const putBack = () => replaceAll(isSimilar(html, body.innerHTML) ? html : html + body.innerHTML);
    ask('Most of the words were just taken out.', () => countWords(body.textContent) < count / 2, ['Put them back', putBack], ['Leave them out']);
  };

  // What is left of a deleted text can be an empty heading or list, and whatever comes next would become part of it.
  const isEmptyShell = () => body.children.length < 2 && !body.firstElementChild?.matches('p, hr') && !body.textContent.trim();

  const noticeEmptied = () => {
    const line = currentRange() && elementAt(currentRange()).closest('p');
    if (line && !line.textContent.trim()) whole.add(line);
  };

  const noticeChange = ({ inputType = '' }) => {
    const earlier = before;
    const isHistory = inputType.startsWith('history');
    remember();
    if (isEmptying) noticeEmptied();
    isEmptying = false;
    if (!isHistory && !isChanging) {
      changes.at(-1)?.since.push(markOfText());
      if (isEmptyShell()) {
        makePlain();
        noteChange(earlier.html);
      }
    }
    if (!question.hidden && !isStillAsked()) show(question, false);
    if (!isHistory && earlier.count >= MANY_WORDS && before.count < earlier.count / 2) askAboutLostWords(earlier);
  };

  const linkAt = (range) => (range ? elementAt(range).closest('a[href]') : null);

  function openLinkForm() {
    const isOpen = !linkForm.hidden;
    // Whoever presses the same button again after filling in the form wants to have the link.
    if (isOpen && !currentRange()) return applyLink();
    chosenRange = (currentRange() || rangeAtEnd(body)).cloneRange();
    linkRange = chosenRange.cloneRange();
    const link = linkAt(chosenRange);
    if (link) linkRange.selectNode(link);
    linkWords.value = linkRange.toString().trim();
    linkAddress.value = link?.getAttribute('href').replace(/^mailto:/, '') || (isOpen ? linkAddress.value : '');
    linkMessage.textContent = '';
    show(removeLink, Boolean(link));
    show(linkForm, true);
    return (linkWords.value ? linkAddress : linkWords).focus({ preventScroll: true });
  }

  function closeLinkForm(range) {
    show(linkForm, false);
    body.focus({ preventScroll: true });
    select(range);
  }

  // Words that stay chosen would be replaced by whatever is typed next.
  const changeLink = (command, address) => {
    closeLinkForm(linkRange);
    run(command, address);
    getSelection().collapseToEnd();
  };

  function applyLink() {
    const address = normalizeUrl(linkAddress.value);
    if (!address) {
      linkMessage.textContent = 'We could not use that address. Copy it from the top of the web page, or type it like this: www.cnps.org';
      return linkAddress.focus();
    }
    const words = linkWords.value.trim() || linkAddress.value.trim();
    if (linkRange.toString().trim() === words) return changeLink('createLink', address);
    closeLinkForm(linkRange);
    return put('insertHTML', `<a href="${escapeHTML(address)}">${escapeHTML(words)}</a>&nbsp;`);
  }

  const unlink = () => changeLink('unlink');

  const paste = (event) => {
    event.preventDefault();
    const { clipboardData } = event;
    const html = clipboardData.getData('text/html');
    const plain = clipboardData.getData('text/plain');
    const cleaned = html ? cleanPastedBody(html) : cleanArticleBody(textToHTML(plain));
    if (cleaned) insert(unwrapPhrase(cleaned, plain));
    getPastedPictures({ html, files: clipboardData.files, hasWords: Boolean(cleaned) }).then(onPictures);
  };

  const showState = () => {
    if (!currentRange()) return;
    setPressed(boldButton, document.queryCommandState('bold'));
    setPressed(italicButton, document.queryCommandState('italic'));
    setText(linkButton, linkAt(currentRange()) ? 'Change the link' : 'Add a link');
  };

  // Keeping focus in the text preserves the chosen words while a button is pressed.
  [tools, question].forEach((el) => el.addEventListener('mousedown', (event) => event.preventDefault()));
  body.addEventListener('focus', () => run('defaultParagraphSeparator', 'p'), { once: true });
  body.addEventListener('paste', paste);
  body.addEventListener('drop', (event) => event.preventDefault());
  body.addEventListener('beforeinput', (event) => {
    const { inputType, data, cancelable } = event;
    const isTyped = inputType === 'insertText' && data;
    const isDeleted = inputType.startsWith('delete');
    isEmptying = isDeleted && currentRange()?.collapsed === false;
    if (isChanging || !cancelable || !(isTyped || isDeleted)) return;
    const isShorter = leaveNext();
    if (!isShorter && !(isTyped && isPlainNeeded())) return;
    event.preventDefault();
    if (isTyped) put('insertText', data);
    else run('delete');
  });
  body.addEventListener('input', (event) => {
    noticeChange(event);
    onChange?.();
  });
  body.addEventListener('keydown', (event) => {
    if (!isUndoKey(event)) return;
    event.preventDefault();
    undo();
  });
  body.addEventListener('focus', () => document.addEventListener('selectionchange', showState));
  body.addEventListener('blur', () => document.removeEventListener('selectionchange', showState));
  linkForm.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeLinkForm(chosenRange);
    if (event.key === 'Enter' && event.target.matches('input')) {
      event.preventDefault();
      applyLink();
    }
  });

  setHTML('');

  return {
    element,
    getHTML,
    setHTML,
    append,
    focus: (options) => body.focus(options),
    // Puts the cursor at the start of the paragraph with these words, and answers whether there is one.
    focusOn(words) {
      const blocks = [...body.querySelectorAll('p, li, h3')].map((el) => [el, tidy(el.textContent)]).filter(([, text]) => text);
      const [found] = blocks.find(([, text]) => text === words) || blocks.find(([, text]) => words.includes(text)) || [];
      if (!found) return false;
      found.scrollIntoView({ block: 'center' });
      body.focus({ preventScroll: true });
      const range = rangeOf(found);
      range.collapse(true);
      select(range);
      return true;
    },
    // Chooses words in the text, so that they can be typed over or linked, and answers whether they are there.
    choose(words, line) {
      const range = findWords(textNodesIn(body), words, line);
      if (!range) return false;
      elementAt(range).scrollIntoView({ block: 'center' });
      body.focus({ preventScroll: true });
      select(range);
      return true;
    },
    say(text, isProblem = false) {
      setText(message, text);
      message.classList.toggle('error', isProblem);
      body.setAttribute('aria-invalid', String(isProblem));
    },
  };
}
