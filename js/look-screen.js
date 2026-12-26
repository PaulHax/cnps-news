import { cleanLook, LONGEST_CSS, lookOf, STANDARD_LOOK } from '../shared/look.js';
import { isSame } from '../shared/fields.js';
import { call } from './api.js';
import { make, show } from './dom.js';
import { choicesCSS, COLORS } from './look.js';
import { findCurrent, nameOfIssue } from './newsletters.js';
import { afterPause, button, createChoice, formatMoment, heading, isSmallScreen, link, openPanel, paragraph, row, watchBar } from './parts.js';
import { newsletterHTML, PHOTO_CSS } from './pieces.js';
import { createPreview } from './preview-frame.js';
import { quote } from './text.js';
import { BLANK } from './writing-screen.js';

const COLOR_NAMES = { green: 'Green', forest: 'Dark green', blue: 'Blue', gold: 'Gold', plum: 'Plum' };

const EXAMPLES = [
  { ...BLANK, id: 'first', title: 'An article', body: '<p>This is how the words of an article look.</p><h3>A subheading</h3><p>More words follow it.</p>' },
  { ...BLANK, id: 'second', title: 'Another article', body: '<p>A colored bar stands between two articles.</p><ul><li>Bring water.</li><li>Bring lunch.</li></ul>' },
];

const EXAMPLE = { issue: { title: 'The newsletter', items: EXAMPLES.map(({ id }) => ({ id })), sentAt: 0 }, articles: EXAMPLES };

const colorOptions = Object.fromEntries(
  Object.entries(COLOR_NAMES).map(([value, name]) => [value, [make('span', { className: 'swatch', style: `background: ${COLORS[value]}` }), name]]));

// The newsletter that is being put together shows a look best, as long as there is something in it.
const loadShown = async (issues) => {
  const current = findCurrent(issues);
  return current?.title.trim() && current.items.length ? call('GET', `/api/issues/${current.id}`) : EXAMPLE;
};

export async function showLook(present) {
  const { issues, settings } = await call('GET', '/api/editor');
  const { issue, articles } = await loadShown(issues);
  let look = lookOf({ sentAt: 0 }, settings);
  let beforeReset = null;
  let saving = Promise.resolve();
  let preview = null;

  const status = make('p', { className: 'save-state', role: 'status' }, 'Your choices are saved as you make them.');
  const frame = make('iframe', { title: 'The newsletter' });
  const usedCSS = make('pre', { className: 'css', tabIndex: 0, 'aria-label': 'CSS of the newsletter' });

  // One after another, so that the last choice is also the last to arrive.
  const save = () => {
    const wanted = look;
    status.textContent = 'Saving…';
    saving = saving.catch(() => {}).then(() => call('PUT', '/api/settings', { look: wanted }));
    return saving.then(
      () => { if (wanted === look) status.textContent = `Saved ${formatMoment(Date.now())}.`; },
      (error) => {
        status.textContent = 'Not saved yet. Check your internet connection, then press “Save”.';
        throw error;
      });
  };
  const saveQuietly = () => save().catch(() => {});

  const draw = () => {
    preview?.show(newsletterHTML(issue, articles, { look }));
    usedCSS.textContent = choicesCSS(look) + PHOTO_CSS;
    show(cssNote, Boolean(look.css.trim()) && cssPanel.hidden);
    show(resetRow, !isSame(look, STANDARD_LOOK));
    show(undoRow, Boolean(beforeReset));
  };
  const drawLater = afterPause(draw);

  const fill = () => {
    Object.entries(choices).forEach(([name, choice]) => choice.select(look[name]));
    css.value = look.css;
  };

  const change = (next) => {
    look = cleanLook({ ...look, ...next });
    beforeReset = null;
  };

  const choose = (name) => (value) => {
    change({ [name]: value });
    draw();
    saveQuietly();
  };

  const choices = {
    color: createChoice('Color of the bars', colorOptions, choose('color')),
    text: createChoice('Size of the words', { smaller: 'Smaller', standard: 'Standard', larger: 'Larger' }, choose('text')),
    headings: createChoice('Size of the titles', { standard: 'Standard', larger: 'Larger', largest: 'Largest' }, choose('headings')),
  };

  const css = make('textarea', {
    id: 'css', className: 'css', rows: 10, maxLength: LONGEST_CSS, spellcheck: false, autocapitalize: 'off', 'aria-describedby': 'css-hint',
    oninput: () => {
      change({ css: css.value });
      drawLater();
    },
    onchange: saveQuietly,
  });
  const cssNote = paragraph('Your own CSS is in use as well.');
  const cssPanel = make('div', { className: 'panel', hidden: true },
    make('h2', {}, 'Your own CSS'),
    paragraph('This is for people who know CSS. Everybody else can leave it alone.'),
    make('div', { className: 'field' },
      make('label', { className: 'label', htmlFor: 'css' }, 'CSS to add'),
      make('span', { className: 'hint', id: 'css-hint' }, 'It comes after the CSS below. A later rule wins over an earlier one, even over a more specific one.'),
      css),
    paragraph('The CSS that is used already:'),
    usedCSS,
    row(button('Close', () => {
      show(cssPanel, false);
      show(cssOpener, true);
      draw();
    })));
  const cssOpener = row(button('Write your own CSS', () => {
    show(cssOpener, false);
    openPanel(cssPanel);
    draw();
  }));

  const resetRow = row(button('Go back to the standard look', async () => {
    const before = look;
    look = STANDARD_LOOK;
    beforeReset = before;
    fill();
    draw();
    await save();
  }));
  const undoRow = make('div', { className: 'panel' },
    paragraph('The newsletter has its standard look again.'),
    row(button('Undo', async () => {
      change(beforeReset);
      fill();
      draw();
      await save();
    })));

  const bar = make('div', { className: 'bar' }, link('Back to Settings', '#settings'), link('All newsletters', '#all'), make('div', { className: 'bar-lines' }, status));
  fill();
  const isShown = present(bar, make('div', { className: 'layout' },
    make('div', { className: 'form' },
      heading('Look of the newsletter'),
      paragraph('This changes every newsletter that has not gone out yet. Those that have gone out stay as they were.'),
      Object.values(choices).map(({ element }) => element),
      row(button('Save', save, 'primary large')),
      resetRow,
      undoRow,
      cssNote,
      cssOpener,
      cssPanel),
    make('section', { className: 'preview', 'aria-labelledby': 'preview-heading' },
      make('h2', { id: 'preview-heading' }, issue === EXAMPLE.issue ? 'An example' : quote(nameOfIssue(issue))),
      frame)));
  if (!isShown) return;
  watchBar(bar, status);
  preview = createPreview(frame, { grows: isSmallScreen });
  draw();
}
