import { findWords, textNodesIn } from './dom.js';
import { photoAddress } from './pieces.js';

const PRESS_STYLE = '<style>.newsletter { cursor: pointer; }</style>';

const marksIn = (el) => [...el.querySelectorAll('[data-piece]')];

// An article reaches from its title to the next one. The space above a title belongs to it, and so does the colored band there.
const pieceAt = ({ target, clientY }, frameDocument) => {
  const isAbove = (mark) => mark.getBoundingClientRect().top <= clientY;
  const section = target.closest('.article');
  const marks = section ? marksIn(section) : marksIn(frameDocument).filter((mark) => target.closest('.divider') && !isAbove(mark));
  return (marks.filter(isAbove).at(-1) || marks[0])?.dataset.piece;
};

const rangeOfPiece = (mark) => {
  const section = mark.closest('.article');
  const marks = marksIn(section);
  const next = marks[marks.indexOf(mark) + 1];
  const range = mark.ownerDocument.createRange();
  range.setStartBefore(mark);
  if (next) range.setEndBefore(next);
  else range.setEndAfter(section.lastChild);
  return range;
};

// Replaces the page inside the frame without moving it, so typing does not make the preview jump.
// Where "grows" is true the frame takes the height of its contents, which avoids a scrolling box inside a scrolling page.
// "onPress" hears which part of which article was pressed.
export function createPreview(frame, { onPress = null, grows = () => false, onHeight = () => {} } = {}) {
  const frameDocument = frame.contentDocument;
  let press = onPress;
  frameDocument.open();
  frameDocument.write('<!DOCTYPE html><html lang="en"><head></head><body></body></html>');
  frameDocument.close();

  frameDocument.addEventListener('click', (event) => {
    // Links open, and words can be chosen to copy them.
    if (!event.target.closest('.newsletter') || event.target.closest('a') || !frameDocument.getSelection().isCollapsed) return;
    press?.(event.target, pieceAt(event, frameDocument));
  });

  // The contents are measured while the frame keeps its height. If it became smaller first, the page around it would stop scrolling before its end.
  const fitHeight = () => {
    const height = grows() ? Math.ceil(frameDocument.body.getBoundingClientRect().height) : 0;
    const border = frame.offsetHeight - frame.clientHeight;
    frame.style.height = height ? `${height + border}px` : '';
    if (height) onHeight(height);
  };
  frameDocument.addEventListener('load', fitHeight, true);
  frame.contentWindow.addEventListener('resize', fitHeight);

  // The page around the frame cannot tell by itself that the keyboard has gone into it.
  let isPressed = false;
  frameDocument.addEventListener('mousedown', () => { isPressed = true; });
  frame.contentWindow.addEventListener('focus', () => frame.classList.toggle('has-focus', !isPressed));
  frame.contentWindow.addEventListener('blur', () => {
    isPressed = false;
    frame.classList.remove('has-focus');
  });

  return {
    // What a press does can differ from one screen to the next.
    setPress(action) {
      press = action;
    },
    show(html) {
      const { scrollTop } = frameDocument.documentElement;
      const page = new DOMParser().parseFromString(html, 'text/html');
      frameDocument.head.innerHTML = `${page.head.innerHTML}<base target="_blank">${press ? PRESS_STYLE : ''}`;
      frameDocument.body.innerHTML = page.body.innerHTML;
      frameDocument.documentElement.scrollTop = scrollTop;
      fitHeight();
    },
    // Leads to an article, or to certain words or a photo in it, and answers whether they are in their place now.
    // An article at the very end only gets there once it has enough words.
    // Nothing moves while the article is in view already, and only the page inside the frame ever does. scrollIntoView would move the page around it as well.
    scrollTo(id, { words = '', line, photo = '' } = {}) {
      const mark = frameDocument.querySelector(`[data-piece="${CSS.escape(id)}"]`);
      if (!mark || grows()) return false;
      const piece = rangeOfPiece(mark);
      const nodes = textNodesIn(mark.closest('.article')).filter((node) => piece.intersectsNode(node));
      const place = (words && findWords(nodes, words, line))
        || (photo && frameDocument.querySelector(`img[src="${photoAddress({ id: photo })}"]`))
        || piece;
      const page = frameDocument.documentElement;
      const wanted = page.clientHeight / 4;
      const { top, bottom } = place.getBoundingClientRect();
      if (top > wanted || bottom < wanted) page.scrollTop += top - wanted;
      return place.getBoundingClientRect().top <= wanted + 1;
    },
  };
}
