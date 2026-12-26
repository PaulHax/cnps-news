const isPress = ({ target }) => target.closest('button, a, label') && !target.closest('[data-repeats]');

const carriesFiles = ({ dataTransfer }) => dataTransfer?.types.includes('Files');

// Keeps a slip of the hand from doing something nobody asked for.
export function forgiveSlips() {
  // Many people double-click buttons, and the second click would press whatever has just appeared in the same place.
  document.addEventListener('click', (event) => {
    if (event.detail < 2 || !isPress(event)) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  // A file let go beside a button would otherwise open in place of this page.
  ['dragover', 'drop'].forEach((type) => window.addEventListener(type, (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
  }));
}
