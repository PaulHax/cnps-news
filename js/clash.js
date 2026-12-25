import { compareFields, createLegend } from './comparison.js';
import { make, show } from './dom.js';
import { button, paragraph, row, strong } from './parts.js';

// Asks which words to keep when the same ones were changed in two places. The others stay among the earlier versions.
export function createClashPanel({ readMine, getAutosave }) {
  const element = make('div', { className: 'panel is-important', role: 'alert', hidden: true });
  const settle = (choice) => async () => {
    await choice();
    show(element, false);
  };
  return {
    element,
    ask(theirs, names) {
      const { keepMine, takeTheirs } = getAutosave();
      element.replaceChildren(
        paragraph(strong('This article was also changed in another place, such as another computer or another window.')),
        createLegend('These words are only on this page.', 'These words are only in the other place.'),
        ...compareFields(theirs, readMine(), names),
        paragraph('Which would you like to keep? The other one stays under “Go back to an earlier version”.'),
        row(
          button('Keep what is on this page', settle(() => keepMine(theirs, names)), 'primary'),
          button('Use the other one', settle(() => takeTheirs(theirs, names)))));
      show(element, true);
      element.scrollIntoView({ block: 'nearest' });
    },
  };
}
