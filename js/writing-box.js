import { cleanArticleBody, cleanPastedBody, escapeHTML, linkAddresses, normalizeUrl, textToHTML } from './article.js';
import { make, setText, show } from './dom.js';
import { getPastedPictures, joinVerses } from './pasted.js';
import { countWords, isNewerVersion } from './repeats.js';
import { tidy } from './text.js';

// Without a paragraph to begin with, some browsers leave the first line outside of any.
const EMPTY = '<p><br></p>';
// Fewer words than this are soon typed again.
const MANY_WORDS = 20;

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

const rangeAtEnd = (el) => {
  const range = rangeOf(el);
  range.collapse(false);
  return range;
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

export function createWritingBox({ label, hint, start, onChange, onPictures }) {
  const id = `writing-box-${(nextId += 1)}`;
  let savedRange = null;
  // Paragraphs that came with the article are whole paragraphs, however short they are.
  let whole = new WeakSet();
  let before = { html: '', count: 0 };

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
  const undoButton = tool('Undo', () => run('undo'));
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
      make('button', { type: 'button', className: 'button', onclick: () => closeLinkForm() }, 'Cancel'),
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
    body.innerHTML = cleanArticleBody(html || '') || EMPTY;
    // Words typed after a divider at the very end would otherwise land above it.
    if (body.lastElementChild?.matches('hr')) body.append(make('p', {}, make('br')));
    whole = new WeakSet([...body.children].filter((el) => el.textContent.trim()));
    remember();
  };

  // Two buttons that stay in view above the text until one of them is pressed.
  const ask = (text, ...answers) => {
    const createAnswer = ([words, action], i) =>
      make('button', {
        type: 'button',
        className: `button${i ? '' : ' primary'}`,
        onclick() {
          show(question, false);
          action?.();
        },
      }, words);
    question.replaceChildren(make('p', {}, text), make('div', { className: 'buttons' }, answers.map(createAnswer)));
    show(question, true);
  };

  // One step for Undo, however much of the text it replaces.
  const replaceAll = (html) => {
    before = { html: '', count: 0 };
    body.focus({ preventScroll: true });
    select(rangeOf(body));
    run('insertHTML', html);
  };

  const insert = (html) => {
    run('insertHTML', html);
    if (!isNewerVersion(html, body.innerHTML)) return;
    ask('The article is in the box twice now.', ['Keep only the new one', () => replaceAll(html)], ['Keep both']);
  };

  // Goes in as if it had been pasted at the end, so Undo takes it out again.
  const append = (html) => {
    body.focus({ preventScroll: true });
    select(rangeAtEnd(body));
    if (body.textContent.trim()) run('insertParagraph');
    insert(cleanArticleBody(html));
  };

  const offerLostWords = (lost) => {
    const putBack = () => replaceAll(lost + (countWords(body.textContent) < MANY_WORDS ? '' : body.innerHTML));
    ask('Most of the words were just taken out.', ['Put them back', putBack], ['Leave them out']);
  };

  const noticeLostWords = ({ inputType = '' }) => {
    const { html, count } = before;
    remember();
    if (inputType.startsWith('history')) show(question, false);
    else if (count >= MANY_WORDS && before.count < count / 2) offerLostWords(html);
  };

  const currentRange = () => {
    const selection = getSelection();
    const range = selection.rangeCount ? selection.getRangeAt(0) : null;
    return range && body.contains(range.commonAncestorContainer) ? range : null;
  };

  const linkAt = (range) => (range ? elementAt(range).closest('a') : null);

  function openLinkForm() {
    const range = currentRange() || rangeAtEnd(body);
    const link = linkAt(range);
    if (link) range.selectNode(link);
    savedRange = range.cloneRange();
    linkWords.value = range.toString().trim();
    linkAddress.value = link?.getAttribute('href').replace(/^mailto:/, '') || '';
    linkMessage.textContent = '';
    show(removeLink, Boolean(link));
    show(linkForm, true);
    (linkWords.value ? linkAddress : linkWords).focus({ preventScroll: true });
  }

  function closeLinkForm() {
    show(linkForm, false);
    body.focus({ preventScroll: true });
    if (savedRange) select(savedRange);
    savedRange = null;
  }

  function applyLink() {
    const address = normalizeUrl(linkAddress.value);
    if (!address) {
      linkMessage.textContent = 'We could not use that address. Copy it from the top of the web page, or type it like this: www.cnps.org';
      linkAddress.focus();
      return;
    }
    const words = linkWords.value.trim() || linkAddress.value.trim();
    const keepsWords = savedRange && savedRange.toString().trim() === words;
    closeLinkForm();
    if (keepsWords) run('createLink', address);
    else run('insertHTML', `<a href="${escapeHTML(address)}">${escapeHTML(words)}</a>&nbsp;`);
  }

  function unlink() {
    closeLinkForm();
    run('unlink');
  }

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
  body.addEventListener('focus', () => run('defaultParagraphSeparator', 'p'));
  body.addEventListener('paste', paste);
  body.addEventListener('drop', (event) => event.preventDefault());
  body.addEventListener('input', (event) => {
    noticeLostWords(event);
    onChange?.();
  });
  document.addEventListener('selectionchange', showState);
  linkForm.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeLinkForm();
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
    say(text, isProblem = false) {
      message.textContent = text;
      message.classList.toggle('error', isProblem);
      body.setAttribute('aria-invalid', String(isProblem));
    },
  };
}
