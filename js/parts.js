import { isWorthRetrying } from './api.js';
import { formatDay } from './dates.js';
import { make, show } from './dom.js';
import { quote } from './text.js';

const explainTrouble = (error, text) => {
  if (error.reason === 'sign-in') return 'The password is needed again. Open the editor’s page once more to go on.';
  return isWorthRetrying(error)
    ? `That did not work. Check your internet connection, then press ${quote(text)} again.`
    : 'That did not work. Open this page again to see what is there now.';
};

const isShown = (el) => el.getClientRects().length > 0;

const isFocusLost = () => document.activeElement === document.body || !isShown(document.activeElement);

// Leads whoever listens to the page, or uses the keyboard, to something that has just appeared.
export const moveTo = (el) => {
  const first = el.querySelector('h2, p') || el;
  first.tabIndex = -1;
  first.focus({ preventScroll: true });
};

export const openPanel = (panel) => {
  show(panel, true);
  moveTo(panel);
  panel.scrollIntoView({ block: 'nearest' });
};

// Another press does nothing while the first is still being dealt with. What there is to say about a press appears
// beside the button, where the eyes are, and that it has failed as well.
export function button(text, onclick, className = '') {
  const message = make('p', { role: 'alert' });
  let isBusy = false;
  const say = (words, isProblem = false) => {
    message.className = `message${isProblem ? ' error' : ''}`;
    message.textContent = words;
    (el.closest('.buttons') || el).after(message);
    message.scrollIntoView({ block: 'nearest' });
  };
  const press = async (event) => {
    if (isBusy) return;
    isBusy = true;
    const controls = [...document.querySelectorAll('button, a[href]')];
    message.remove();
    try {
      await onclick(event, say);
    } catch (error) {
      console.error(error);
      say(explainTrouble(error, text), true);
    }
    isBusy = false;
    // A press by key counts no clicks. When its button is gone by now, the keyboard goes on from the one before it.
    if (!event.detail && isFocusLost()) controls.slice(0, controls.indexOf(el)).findLast(isShown)?.focus({ preventScroll: true });
  };
  const el = make('button', { type: 'button', className: `button ${className}`, onclick: press }, text);
  return el;
}

export const link = (text, href, className = '') => make('a', { href, className: `button ${className}` }, text);

export const heading = (text) => make('h1', { tabIndex: -1 }, text);

export const strong = (text) => make('strong', {}, text);

export const paragraph = (...content) => make('p', {}, ...content);

export const part = (number, text, ...content) => make('section', { className: 'part' }, make('h2', {}, `${number}. ${text}`), ...content);

export const plainList = (texts) => make('ul', { className: 'plain-list' }, texts.map((text) => make('li', {}, text)));

export const phoneLink = (phone) => make('a', { href: `tel:${phone.replace(/[^\d+]/g, '')}` }, phone);

export const row = (...buttons) => make('div', { className: 'buttons' }, ...buttons);

export const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });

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

// Changes something on the page without moving what somebody is typing or reading, or taking the cursor away.
export const keepInPlace = (change) => {
  const focused = document.activeElement;
  const seen = document.elementFromPoint(window.innerWidth / 4, window.innerHeight / 2);
  const marks = [focused, seen].filter((el) => el && el !== document.body).map((el) => ({ el, top: el.getBoundingClientRect().top }));
  change();
  if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
  const mark = marks.find(({ el }) => el.isConnected);
  if (mark) window.scrollBy(0, mark.el.getBoundingClientRect().top - mark.top);
};

const isToday = (time) => new Date(time).toDateString() === new Date().toDateString();

const format = (options) => (time) => new Intl.DateTimeFormat('en-US', options).format(time);

const formatClock = (time) => format({ hour: 'numeric', minute: '2-digit' })(time).toLowerCase();

export const formatMoment = (time) => `${isToday(time) ? 'today' : `on ${formatDay(time)}`} at ${formatClock(time)}`;

export const describeSaving = (state, { savedAt } = {}) => ({
  empty: 'Your words are saved as you write.',
  saving: 'Saving…',
  saved: `Saved ${formatMoment(savedAt)}.`,
  failed: `The internet connection has a problem. Your words are safe on ${thisDevice()}, and will be saved later.`,
  unsafe: 'The internet connection has a problem. Keep this page open until your words are saved.',
  refused: 'Not saved yet.',
}[state]);

let countChoices = 0;

// One of several, given as { value: text }.
export function createChoice(question, options, onChoose) {
  const name = `choice-${(countChoices += 1)}`;
  const inputs = Object.keys(options).map((value) => make('input', { type: 'radio', name, value, onchange: () => onChoose(value) }));
  return {
    element: make('fieldset', { className: 'choices' },
      make('legend', {}, question),
      inputs.map((input) => make('label', { className: 'choice' }, input, options[input.value]))),
    select(value) {
      inputs.forEach((input) => { input.checked = input.value === value; });
    },
  };
}
