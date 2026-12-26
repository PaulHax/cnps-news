import { readField } from '../shared/fields.js';
import { compareFields, createLegend } from './comparison.js';
import { isTyping, make, show } from './dom.js';
import { button, keepInPlace, paragraph, row, strong } from './parts.js';

// Asks which words to keep when the same ones were changed in two places. The others stay among the earlier versions.
export function createClashPanel({ readMine, getAutosave }) {
  const comparison = make('div', { className: 'comparison' });
  let asked = { theirs: null, names: [] };
  let countAsked = 0;
  let subject = '';

  // Saving after a choice can show that the words were changed once more, and that question stays.
  const settle = (choose) => async () => {
    const count = countAsked;
    await choose(getAutosave(), asked);
    if (countAsked === count) show(element, false);
  };

  // While somebody goes on typing only the comparison changes. The buttons stay where they are, and the question is read out once.
  const element = make('div', { className: 'panel is-important', hidden: true },
    make('p', { role: 'alert' }, strong('This article was also changed in another place, such as another computer or another window.')),
    createLegend('These words are only on this page.', 'These words are only in the other place.'),
    comparison,
    paragraph('Which would you like to keep? The other one stays under “Go back to an earlier version”.'),
    row(
      button('Keep what is on this page', settle((autosave, { theirs, names }) => autosave.keepMine(theirs, names)), 'primary'),
      button('Use the other one', settle((autosave, { theirs, names }) => autosave.takeTheirs(theirs, names)))));

  return {
    element,
    // Every attempt to save asks again.
    ask(theirs, names) {
      countAsked += 1;
      asked = { theirs, names };
      const mine = readMine();
      const next = JSON.stringify(names.map((name) => [name, readField(theirs, name), readField(mine, name)]));
      const isFirst = element.hidden;
      if (!isFirst && next === subject) return;
      subject = next;
      keepInPlace(() => {
        comparison.replaceChildren(...compareFields(theirs, mine, names));
        show(element, true);
      });
      if (isFirst && !isTyping()) element.scrollIntoView({ block: 'nearest' });
    },
  };
}
