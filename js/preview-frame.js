const PRESS_STYLE = '<style>body { cursor: pointer; }</style>';

const pieceAt = (target, frameDocument) => {
  const marks = [...frameDocument.querySelectorAll('[data-piece]')];
  const isBefore = (mark) => mark.contains(target) || Boolean(mark.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING);
  return marks.filter(isBefore).at(-1)?.dataset.piece;
};

// Replaces the page inside the frame without moving it, so typing does not make the preview jump.
// Where "grows" is true the frame takes the height of its contents, which avoids a scrolling box inside a scrolling page.
// "onPress" hears which part of which article was pressed.
export function createPreview(frame, { onPress, grows = () => false, onHeight = () => {} } = {}) {
  const frameDocument = frame.contentDocument;
  frameDocument.open();
  frameDocument.write('<!DOCTYPE html><html lang="en"><head></head><body></body></html>');
  frameDocument.close();

  frameDocument.addEventListener('click', ({ target }) => {
    // Links open, and words can be chosen to copy them.
    if (target.closest('a') || !frameDocument.getSelection().isCollapsed) return;
    onPress?.(target, pieceAt(target, frameDocument));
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
    show(html) {
      const { scrollTop } = frameDocument.documentElement;
      const page = new DOMParser().parseFromString(html, 'text/html');
      frameDocument.head.innerHTML = `${page.head.innerHTML}<base target="_blank">${onPress ? PRESS_STYLE : ''}`;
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
