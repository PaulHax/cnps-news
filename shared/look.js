// Used by the pages and by the server. How every newsletter looks: a few choices, and CSS that is added after them.

export const LOOK_CHOICES = {
  color: ['green', 'forest', 'blue', 'gold', 'plum'],
  text: ['smaller', 'standard', 'larger'],
  headings: ['standard', 'larger', 'largest'],
};

export const STANDARD_LOOK = { color: 'green', text: 'standard', headings: 'standard', css: '' };

export const LONGEST_CSS = 20_000;

export const cleanLook = (look) => ({
  ...Object.fromEntries(Object.entries(LOOK_CHOICES).map(([name, values]) => [name, values.includes(look?.[name]) ? look[name] : STANDARD_LOOK[name]])),
  css: String(look?.css || '').slice(0, LONGEST_CSS),
});

// A newsletter that has gone out keeps the look it had then.
export const lookOf = ({ sentAt, look }, settings) => cleanLook(sentAt ? look : settings.look);
