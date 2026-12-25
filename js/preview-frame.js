const PRESS_STYLE = '<style>.newsletter { cursor: pointer; }</style>';

// An article reaches from its title to the next one. The space above a title belongs to it, and so does the colored band there.
const pieceAt = ({ target, clientY }, frameDocument) => {
  const isAbove = (mark) => mark.getBoundingClientRect().top <= clientY;
  const marksIn = (el) => [...el.querySelectorAll('[data-piece]')];
  const section = target.closest('.article');
  const marks = section ? marksIn(section) : marksIn(frameDocument).filter((mark) => target.closest('.divider') && !isAbove(mark));
  return (marks.filter(isAbove).at(-1) || marks[0])?.dataset.piece;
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

  const fitHeight = () => {
    frame.style.height = '';
    if (!grows()) return;
    const { scrollHeight } = frameDocument.documentElement;
    frame.style.height = `${scrollHeight}px`;
    onHeight(scrollHeight);
  };
  frameDocument.addEventListener('load', fitHeight, true);
  frame.contentWindow.addEventListener('resize', fitHeight);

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
    // Only the page inside the frame moves. scrollIntoView would move the page around it as well.
    scrollTo(id) {
      const found = frameDocument.querySelector(`[data-piece="${CSS.escape(id)}"]`);
      if (!found || grows()) return;
      const page = frameDocument.documentElement;
      page.scrollTop += found.getBoundingClientRect().top - page.clientHeight / 4;
    },
  };
}
