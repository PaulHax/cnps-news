import { fingerprint } from '../shared/fields.js';
import { cleanArticleBody, cleanCaption, escapeHTML, linkAddresses, normalizeUrl, textToHTML } from './article.js';
import { findWords, make, setText, show, textNodesIn, wrapBetween } from './dom.js';
import { getPastedPictures, isDivided, joinLooseLines, joinVerses, tidyPasted } from './pasted.js';
import { countWords, isNewerVersion, isSimilar } from './repeats.js';
import { tidy } from './text.js';

// Without a paragraph to begin with, some browsers leave the first line outside of any.
const EMPTY = '<p><br></p>';
// Fewer words than this are soon typed again.
const MANY_WORDS = 20;
const DEEPEST_LIST = 5;
// More steps than anybody takes before pressing Undo.
const MOST_STEPS = 200;
const BLOCKS = 'p, h1, h2, h3, ul, ol, blockquote, hr';
// Whatever has a line of its own. In a quotation with paragraphs, those have.
const LINES = 'p, h3, li, blockquote:not(:has(p)), hr';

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

const startOf = (el) => {
  const range = rangeOf(el);
  range.collapse(true);
  return range;
};

// Inside the last paragraph, because some browsers put words that are typed behind it outside of any.
const rangeAtEnd = (body) => {
  const end = [...body.childNodes].filter((node) => node.nodeType === Node.ELEMENT_NODE || node.data.trim()).at(-1);
  const last = end?.matches?.('p, h3, ul, ol, blockquote') && [...body.querySelectorAll('p, li, h3, blockquote')].at(-1);
  const range = rangeOf(last || body);
  range.collapse(false);
  return range;
};

// Between two paragraphs, "isAtStart" tells the start of the second from the end of the first.
const rangeBehind = (body, count, isAtStart) => {
  const nodes = textNodesIn(body);
  const countAbove = (node) => nodes.slice(0, nodes.indexOf(node)).reduce((sum, { length }) => sum + length, 0);
  const node = nodes.find((one) => countAbove(one) + one.length >= count + Number(isAtStart));
  if (!node) return rangeAtEnd(body);
  const range = rangeOf(node);
  range.setStart(node, count - countAbove(node));
  range.collapse(true);
  return range;
};

const withPlainSpaces = (text) => text.replace(/\u00a0/g, ' ');

const wordsAround = (el, range) => {
  const [before, after] = [rangeOf(el), rangeOf(el)];
  before.setEnd(range.startContainer, range.startOffset);
  after.setStart(range.endContainer, range.endOffset);
  return [before, after].map((side) => withPlainSpaces(side.toString()));
};

const elementAt = ({ startContainer }) =>
  startContainer.nodeType === Node.ELEMENT_NODE ? startContainer : startContainer.parentElement;

const isEmptyLine = (el) => !el.matches('hr') && !el.textContent.trim() && el.querySelectorAll('br').length < 2;

const wordsAroundInParagraph = (body, range) => wordsAround(elementAt(range).closest('p, li, h3') || body, range);

const describeCursor = (body, range) => {
  const [before, after] = wordsAround(body, range);
  const [left, right] = wordsAroundInParagraph(body, range);
  return { before, after, isAtStart: !left && Boolean(right) };
};

// Where the cursor belongs once other words have taken the place of those it was in: at the end if it was there,
// or else behind the same words as before, or in front of the same.
const findCursor = (body, { before, after, isAtStart }) => {
  const text = withPlainSpaces(body.textContent);
  if (!after.trim()) return rangeAtEnd(body);
  return rangeBehind(body, !text.startsWith(before) && text.endsWith(after) ? text.length - after.length : before.length, isAtStart);
};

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

// "onReplaced" gets the earlier version of a text, once a newer one has been chosen that stood beside it.
export function createWritingBox({ label, hint, start, isInline = false, onChange, onPictures, onReplaced }) {
  const id = `writing-box-${(nextId += 1)}`;
  // What a link will cover, and what was chosen, or where the cursor was, when the link was asked for.
  let linkRange = null;
  let chosenRange = null;
  // Paragraphs that came with the article are whole paragraphs, however short they are, and so are those that were divided before they came.
  let whole = new WeakSet();
  let pasted = new WeakSet();
  // While whole paragraphs are being put in, this tells them from those that were there before.
  let noteArrived = null;
  // What is left of a line that was deleted at once. As long as it is empty, it separates nothing.
  let emptied = new WeakSet();
  // Whether everything that is chosen is about to be deleted, rather than a letter.
  let isEmptying = false;
  let before = { html: '', count: 0 };
  // The changes made with several commands: the text before each, and marks of all the texts that were in the box since then.
  // The first entry holds those since the present text arrived, and has no text before it.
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
  const boldButton = tool('Bold', () => toggleBold(), 'tool-bold');
  const italicButton = tool('Italic', () => toggleItalic(), 'tool-italic');
  const linkButton = tool('Add a link', () => openLinkForm());
  const undoButton = tool('Undo', () => undo());
  undoButton.dataset.repeats = '';
  const tools = make('div', { className: 'writing-box-tools', role: 'toolbar', 'aria-label': isInline ? 'Caption formatting' : 'Formatting' },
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

  const labelEl = make('span', { id: `${id}-label`, className: 'label', onclick: () => body.focus() }, label);
  const element = make('div', { className: 'field' },
    labelEl,
    hint && make('span', { id: `${id}-hint`, className: 'hint' }, hint),
    start,
    make('div', { className: isInline ? 'writing-box writing-box-inline' : 'writing-box' },
      make('div', { className: 'writing-box-head' }, tools, question, linkForm),
      body),
    message);

  const remember = () => { before = { html: body.innerHTML, count: countWords(body.textContent) }; };

  const getHTML = () => {
    if (isInline) return linkAddresses(cleanCaption(body.innerHTML));
    const copy = body.cloneNode(true);
    const [lines, copies] = [body, copy].map((el) => [...el.children]);
    copies.filter((el, i) => emptied.has(lines[i]) && !el.textContent.trim()).forEach((el) => el.remove());
    const [wholeCopies, pastedCopies] = [whole, pasted].map((known) => copies.filter((el, i) => known.has(lines[i])));
    wrapBetween(copy, BLOCKS, () => make('p'));
    const loose = [...copy.children].filter((el) => !copies.includes(el));
    joinVerses(copy, { whole: wholeCopies, pasted: pastedCopies });
    joinLooseLines(loose);
    return linkAddresses(cleanArticleBody(copy.innerHTML));
  };

  const findFilled = () => [...body.children].filter((el) => el.textContent.trim());

  const setHTML = (html) => {
    const cursor = document.activeElement === body && currentRange() && describeCursor(body, currentRange());
    body.innerHTML = isInline ? cleanCaption(html || '') : (cleanArticleBody(html || '') || EMPTY);
    // Words typed after a divider at the very end would otherwise land above it.
    if (!isInline && body.lastElementChild?.matches('hr')) body.append(make('p', {}, make('br')));
    whole = new WeakSet(findFilled());
    pasted = new WeakSet();
    emptied = new WeakSet();
    changes = [{ since: [markOfText()] }];
    remember();
    show(question, false);
    if (cursor) select(findCursor(body, cursor));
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

  const changeFrom = (origin, ...steps) => {
    isChanging = true;
    steps.forEach((step) => step());
    isChanging = false;
    changes = [...changes, { origin, since: [markOfText()] }];
  };

  const change = (...steps) => changeFrom(body.innerHTML, ...steps);

  const undoWhile = (isWanted) => {
    for (let i = 0; i < MOST_STEPS && isWanted() && document.queryCommandEnabled('undo'); i += 1) run('undo');
  };

  // Whoever undoes a change of several commands never sees the texts between them.
  const passOver = () => {
    const last = changes.at(-1);
    const at = last.since.lastIndexOf(markOfText());
    last.since = last.since.slice(0, at + 1);
    if (at >= 0 || last.origin === undefined) return;
    undoWhile(() => body.innerHTML !== last.origin);
    changes = changes.slice(0, -1);
  };

  // What was done before the present text arrived belongs to words that are gone, and the browser would bring them back beside the others.
  const isAsItArrived = () => changes.flatMap(({ since }) => since).join() === markOfText();

  // The browser remembers the changes in all boxes of the page as one row. Those made in other boxes since then stay as they are.
  function undo() {
    if (isAsItArrived()) return;
    const start = body.innerHTML;
    const others = [...document.querySelectorAll('input, textarea')].map((el) => ({ el, value: el.value }));
    const otherBoxes = [...document.querySelectorAll('[contenteditable="true"]')].filter((el) => el !== body).map((el) => ({ el, html: el.innerHTML }));
    undoWhile(() => body.innerHTML === start);
    passOver();
    others.filter(({ el, value }) => el.value !== value).forEach(({ el, value }) => {
      el.value = value;
      el.dispatchEvent(new Event('input'));
    });
    otherBoxes.filter(({ el, html }) => el.innerHTML !== html).forEach(({ el, html }) => { el.innerHTML = html; });
    body.focus({ preventScroll: true });
  }

  const isInHeading = () => isIn('h3') && elementAt(currentRange()).closest('h3').contains(currentRange().endContainer);

  // A heading is bold by itself, so without that it is an ordinary paragraph.
  const toggleBold = () => {
    leaveNext();
    if (isInHeading()) run('formatBlock', 'p');
    else run('bold');
    showState();
  };

  // Without chosen words no selection changes, and nothing else would tell the button.
  const toggleItalic = () => {
    run('italic');
    showState();
  };

  // Makes the empty line with the cursor an ordinary paragraph, outside of any list or quotation.
  const makePlain = () => {
    run('formatBlock', 'p');
    if (!isIn('ul, ol, blockquote')) return;
    // Only with a letter in it does it stay apart from what is around it on the way out.
    run('insertText', 'x');
    const letter = currentRange().startContainer;
    for (let i = 0; i < DEEPEST_LIST && isIn('ul, ol, blockquote'); i += 1) run('outdent');
    run('formatBlock', 'p');
    if (letter.isConnected) select(rangeOf(letter));
    run('delete');
  };

  // Words that take the place of a whole text become part of the heading or the list that it begins with.
  const isPlainNeeded = () => {
    if (isInline) return false;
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

  const replaceAll = (html, isWhole = false) => {
    before = { html: '', count: 0 };
    body.focus({ preventScroll: true });
    select(rangeOf(body));
    insert(html, isWhole);
  };

  const askIfTwice = (html, isWhole, earlier) => {
    const isTwice = () => isNewerVersion(html, body.innerHTML);
    const keepNew = () => {
      replaceAll(html, isWhole);
      onReplaced(earlier);
    };
    if (isTwice()) ask('The article is in the box twice now.', isTwice, ['Keep only the new one', keepNew], ['Keep both']);
  };

  // Puts in whole paragraphs, and adds them to those that are known to be.
  const bring = (known, putIn) => {
    const range = currentRange();
    const staying = [...body.children].filter((el) => wordsAround(el, range).join('').trim());
    noteArrived = () => findFilled().filter((el) => !staying.includes(el)).forEach((el) => known.add(el));
    putIn();
    noteArrived = null;
  };

  // "isWhole" says that none of the new paragraphs is only a line of one.
  const insert = (html, isWhole, putIn = () => put('insertHTML', html)) => (isWhole ? bring(pasted, putIn) : putIn());

  // Goes in as if it had been pasted at the end, so Undo takes it out again.
  const append = (html) => {
    const added = cleanArticleBody(html);
    const earlier = getHTML();
    body.focus({ preventScroll: true });
    select(rangeAtEnd(body));
    const isInEmptyLine = isIn('p') && !elementAt(currentRange()).textContent.trim();
    const goBelow = () => change(...(isInEmptyLine ? [] : [() => run('insertParagraph')]), makePlain, () => run('insertHTML', added));
    insert(added, true, body.textContent.trim() ? goBelow : undefined);
    askIfTwice(added, true, earlier);
  };

  const askAboutLostWords = ({ html, count }) => {
    const putBack = () => replaceAll(isSimilar(html, body.innerHTML) ? html : html + body.innerHTML);
    ask('Most of the words were just taken out.', () => countWords(body.textContent) < count / 2, ['Put them back', putBack], ['Leave them out']);
  };

  const findLines = () => [...body.querySelectorAll(LINES)];

  // The empty line that is about to be deleted from either side, and the one below it.
  const findEmptyLine = (inputType) => {
    const range = currentRange();
    const lines = findLines();
    const at = lines.indexOf(elementAt(range).closest(LINES));
    if (at < 0) return null;
    const left = rangeOf(lines[at]);
    left.setEnd(range.startContainer, range.startOffset);
    const isAtStart = !left.toString() && !left.cloneContents().querySelector('br');
    const found = { deleteContentForward: at, deleteContentBackward: isAtStart ? at - 1 : -1 }[inputType];
    const [above, line, next] = [found - 1, found, found + 1].map((i) => lines[i]);
    if (!line || !next || !isEmptyLine(line)) return null;
    const isAtTop = !above || above.matches('hr');
    const isLeftToBrowser = next.matches('hr') ? isAtTop : next.matches('li') && line.parentElement === next.parentElement;
    return isLeftToBrowser ? null : { line, next, isAtTop };
  };

  // A browser joins the two lines, which gives the one below the look of the empty one, such as that of a heading, and takes a verse apart.
  // Here the one below stays as it is.
  const takeOutLine = ({ line, next, isAtTop }) => {
    const at = findLines().indexOf(line);
    // The line disappears into the end of the one above it. The first time can also be used up by joining two lists.
    const joinAbove = () => {
      for (let i = 0; i < 2 && line.isConnected; i += 1) {
        select(startOf(line));
        run('delete');
      }
    };
    // With no line above it, what stands below is put in the place of both.
    const putInPlace = () => {
      const block = [...body.children].find((el) => el.contains(next));
      const rest = block.cloneNode(true);
      if (block.contains(line)) rest.firstElementChild.remove();
      const both = startOf(line);
      both.setEnd(block, block.childNodes.length);
      select(both);
      const putIn = () => change(() => run('delete'), makePlain, () => run('insertHTML', rest.outerHTML));
      const known = [whole, pasted].find((paragraphs) => paragraphs.has(block));
      if (known) bring(known, putIn);
      else putIn();
    };
    if (isAtTop) putInPlace();
    else change(joinAbove);
    if (!next.matches('hr')) select(startOf(findLines()[at]));
  };

  // What is left of a deleted text can be an empty heading or list, and whatever comes next would become part of it.
  const isEmptyShell = () => !isInline && body.children.length < 2 && !body.firstElementChild?.matches('p, hr') && !body.textContent.trim();

  const noticeEmptied = () => {
    const line = currentRange() && elementAt(currentRange()).closest('p');
    if (line && !line.textContent.trim()) emptied.add(line);
  };

  const noticeChange = ({ inputType = '' }) => {
    const earlier = before;
    const isHistory = inputType.startsWith('history');
    remember();
    if (isEmptying) noticeEmptied();
    isEmptying = false;
    if (!isHistory && !isChanging) {
      changes.at(-1).since.push(markOfText());
      if (isEmptyShell()) changeFrom(earlier.html, makePlain);
    }
    if (!question.hidden && !isStillAsked()) show(question, false);
    if (!isInline && !isHistory && earlier.count >= MANY_WORDS && before.count < earlier.count / 2) askAboutLostWords(earlier);
  };

  const linkAt = (range) => (range ? elementAt(range).closest('a[href]') : null);

  function openLinkForm() {
    const isOpen = !linkForm.hidden;
    // Whoever presses the same button again after filling in the form wants to have the link, unless it was to go to another place first.
    if (isOpen && document.activeElement !== body) return applyLink();
    chosenRange = (currentRange() || rangeAtEnd(body)).cloneRange();
    linkRange = chosenRange.cloneRange();
    const link = linkAt(chosenRange);
    if (link) linkRange.selectNode(link);
    linkWords.value = linkRange.toString().trim() || (isOpen ? linkWords.value : '');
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
    // The words beside the link stay apart from it, and what is typed behind it does not become part of it.
    const [left, right] = wordsAroundInParagraph(body, linkRange);
    const spaceBefore = /[\p{L}\p{N}.,;:!?)]$/u.test(left) ? '&nbsp;' : '';
    const spaceBehind = /^(?:$|[\p{L}\p{N}])/u.test(right) ? '&nbsp;' : '';
    closeLinkForm(linkRange);
    return put('insertHTML', `${spaceBefore}<a href="${escapeHTML(address)}">${escapeHTML(words)}</a>${spaceBehind}`);
  }

  const unlink = () => changeLink('unlink');

  const paste = (event) => {
    event.preventDefault();
    const { clipboardData } = event;
    const html = clipboardData.getData('text/html');
    const plain = clipboardData.getData('text/plain');
    const tidied = html ? tidyPasted(html) : textToHTML(plain);
    const cleaned = isInline ? cleanCaption(tidied) : cleanArticleBody(tidied);
    if (cleaned) {
      if (isInline) {
        put('insertHTML', cleaned);
      } else {
        const isWhole = html ? isDivided(tidied) : plain.trim().includes('\n');
        const earlier = getHTML();
        insert(unwrapPhrase(cleaned, plain), isWhole);
        askIfTwice(cleaned, isWhole, earlier);
      }
    }
    if (!isInline) getPastedPictures({ html, files: clipboardData.files, hasWords: Boolean(cleaned) }).then(onPictures);
  };

  const showState = () => {
    if (!currentRange()) return;
    setPressed(boldButton, document.queryCommandState('bold'));
    setPressed(italicButton, document.queryCommandState('italic'));
    setText(linkButton, linkAt(currentRange()) ? 'Change the link' : 'Add a link');
  };

  // What the page does by itself instead of leaving it to the browser, if anything.
  const findOwnWay = ({ inputType, data }) => {
    const range = currentRange();
    const isTyped = inputType === 'insertText' && data;
    const isDeleted = inputType.startsWith('delete');
    if (!range) return null;
    if (inputType === 'formatBold') return isInHeading() ? toggleBold : null;
    // As in a list, Enter in an empty line leads out of a quotation.
    if (inputType === 'insertParagraph') {
      if (isInline) return () => run('insertLineBreak');
      const line = elementAt(range).closest(LINES);
      return isIn('blockquote') && line && isEmptyLine(line) ? () => change(makePlain) : null;
    }
    if (isDeleted && range.collapsed) {
      const found = findEmptyLine(inputType);
      return found && (() => takeOutLine(found));
    }
    if (!isTyped && !isDeleted) return null;
    const isShorter = leaveNext();
    if (isTyped) return isShorter || isPlainNeeded() ? () => put('insertText', data) : null;
    return isShorter ? () => run('delete') : null;
  };

  // Keeping focus in the text preserves the chosen words while a button is pressed.
  [tools, question].forEach((el) => el.addEventListener('mousedown', (event) => event.preventDefault()));
  body.addEventListener('focus', () => run('defaultParagraphSeparator', 'p'), { once: true });
  body.addEventListener('paste', paste);
  body.addEventListener('drop', (event) => event.preventDefault());
  body.addEventListener('beforeinput', (event) => {
    isEmptying = event.inputType.startsWith('delete') && currentRange()?.collapsed === false;
    const goOwnWay = !isChanging && event.cancelable && findOwnWay(event);
    if (!goOwnWay) return;
    event.preventDefault();
    goOwnWay();
  });
  body.addEventListener('input', (event) => {
    noteArrived?.();
    noticeChange(event);
    onChange?.();
  });
  body.addEventListener('keydown', (event) => {
    if (!isUndoKey(event)) return;
    event.preventDefault();
    undo();
  });
  // Bold and italic can be switched by key as well.
  body.addEventListener('keyup', showState);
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
    setLabel: (text) => setText(labelEl, text),
    append,
    focus: (options) => body.focus(options),
    // Puts the cursor at the start of the paragraph with these words, and answers whether there is one.
    focusOn(words) {
      const blocks = [...body.querySelectorAll('p, li, h3')].map((el) => [el, tidy(el.textContent)]).filter(([, text]) => text);
      const [found] = blocks.find(([, text]) => text === words) || blocks.find(([, text]) => words.includes(text)) || [];
      if (!found) return false;
      found.scrollIntoView({ block: 'center' });
      body.focus({ preventScroll: true });
      select(startOf(found));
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
