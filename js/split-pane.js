const STORAGE_KEY = 'cnps-editor-share';
const DEFAULT_SHARE = 0.5;
const KEY_STEP = 0.05;

const clamp = (share) => Math.min(0.8, Math.max(0.2, share));

export function initSplitPane(container, divider) {
  const stacked = window.matchMedia('(max-width: 1100px)');
  let share = clamp(parseFloat(localStorage.getItem(STORAGE_KEY)) || DEFAULT_SHARE);

  const setShare = (next) => {
    share = clamp(next);
    container.style.setProperty('--editor-share', `${share}fr`);
    container.style.setProperty('--preview-share', `${1 - share}fr`);
    divider.setAttribute('aria-valuenow', Math.round(share * 100));
  };

  const save = () => localStorage.setItem(STORAGE_KEY, share);

  const setOrientation = () =>
    divider.setAttribute('aria-orientation', stacked.matches ? 'horizontal' : 'vertical');

  const shareAt = (event) => {
    const box = container.getBoundingClientRect();
    return stacked.matches
      ? (event.clientY - box.top) / box.height
      : (event.clientX - box.left) / box.width;
  };

  // Capturing the pointer keeps the drag alive while it passes over the preview iframe.
  divider.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    divider.setPointerCapture(event.pointerId);
  });

  divider.addEventListener('pointermove', (event) => {
    if (divider.hasPointerCapture(event.pointerId)) setShare(shareAt(event));
  });

  divider.addEventListener('lostpointercapture', save);

  divider.addEventListener('dblclick', () => {
    setShare(DEFAULT_SHARE);
    save();
  });

  divider.addEventListener('keydown', (event) => {
    const step = {
      ArrowLeft: -KEY_STEP,
      ArrowUp: -KEY_STEP,
      ArrowRight: KEY_STEP,
      ArrowDown: KEY_STEP,
    }[event.key];
    if (!step) return;
    event.preventDefault();
    setShare(share + step);
    save();
  });

  stacked.addEventListener('change', setOrientation);
  setOrientation();
  setShare(share);
}
