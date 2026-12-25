import { isWorthRetrying } from './api.js';
import { formatDay } from './dates.js';
import { make } from './dom.js';
import { quote } from './text.js';

const explainTrouble = (error, text) => {
  if (error.reason === 'sign-in') return 'The password is needed again. Open the editor’s page once more to go on.';
  return isWorthRetrying(error)
    ? `That did not work. Check your internet connection, then press ${quote(text)} again.`
    : 'That did not work. Open this page again to see what is there now.';
};

// Another press does nothing while the first is still being dealt with, and one that fails says so beside the button.
export function button(text, onclick, className = '') {
  const trouble = make('p', { className: 'message error', role: 'alert' });
  let isBusy = false;
  const press = async (event) => {
    if (isBusy) return;
    isBusy = true;
    trouble.remove();
    try {
      await onclick(event);
    } catch (error) {
      console.error(error);
      trouble.textContent = explainTrouble(error, text);
      (el.closest('.buttons') || el).after(trouble);
    }
    isBusy = false;
  };
  const el = make('button', { type: 'button', className: `button ${className}`, onclick: press }, text);
  return el;
}

export const link = (text, href, className = '') => make('a', { href, className: `button ${className}` }, text);

export const heading = (text) => make('h1', { tabIndex: -1 }, text);

export const strong = (text) => make('strong', {}, text);

export const paragraph = (...content) => make('p', {}, ...content);

export const part = (number, text, ...content) => make('section', { className: 'part' }, make('h2', {}, `${number}. ${text}`), ...content);

export const row = (...buttons) => make('div', { className: 'buttons' }, ...buttons);

const REST_MS = 400;

// Waits until nothing has happened for a moment, so that slow work does not get in the way of typing.
export const afterPause = (action, wait = REST_MS) => {
  let timer = 0;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(action, wait);
  };
};

// What people call the thing in front of them.
export const thisDevice = () => {
  if (!matchMedia('(pointer: coarse)').matches) return 'this computer';
  return Math.min(screen.width, screen.height) < 600 ? 'this phone' : 'this tablet';
};

export const isSmallScreen = () => matchMedia('(max-width: 899px)').matches;

// The bar stays at the top of the window, or on a phone only its line about saving does.
// Everything else that sticks there, or is scrolled to, has to know how much room that takes.
export function watchBar(bar, status) {
  const measure = () => document.documentElement.style.setProperty('--bar', `${bar.offsetHeight || status.offsetHeight}px`);
  const observer = new ResizeObserver(measure);
  observer.observe(bar);
  observer.observe(status);
}

// Shows one screen in place of another. Whoever listens to the page hears the new heading, except when the page first opens.
export function createPresenter(screen) {
  let isFirst = true;
  return (...content) => {
    screen.replaceChildren(...content.flat().filter(Boolean));
    if (!isFirst) {
      window.scrollTo(0, 0);
      screen.querySelector('h1')?.focus();
    }
    isFirst = false;
  };
}

const isToday = (time) => new Date(time).toDateString() === new Date().toDateString();

const format = (options) => (time) => new Intl.DateTimeFormat('en-US', options).format(time);

const formatClock = (time) => format({ hour: 'numeric', minute: '2-digit' })(time).toLowerCase();

export const formatMoment = (time) => `${isToday(time) ? 'today' : `on ${formatDay(time)}`} at ${formatClock(time)}`;

export const describeSaving = (state, { savedAt } = {}) => ({
  empty: 'Your words are saved as you write.',
  saving: 'Saving…',
  saved: `Saved ${formatMoment(savedAt)}.`,
  failed: `The internet connection has a problem. Your words are safe on ${thisDevice()}, and will be saved later.`,
  refused: 'Not saved yet.',
}[state]);

const KINDS = { article: 'An article, story or poem', event: 'A walk, talk or other event' };

export const createKindChoice = (question, kind, onChoose) =>
  make('fieldset', { className: 'choices' },
    make('legend', {}, question),
    Object.entries(KINDS).map(([value, text]) =>
      make('label', { className: 'choice' },
        make('input', { type: 'radio', name: 'kind', value, checked: value === kind, onchange: () => onChoose(value) }), text)));
