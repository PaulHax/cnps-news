// A parsed document is inert, so nothing in the HTML can run or load while it is only being read.
export const parse = (html) => new DOMParser().parseFromString(html, 'text/html').body;

export const tidy = (text) => text.replace(/\s+/g, ' ').trim();

// The words of a text on one line, with a space wherever a line of it ends.
export const wordsIn = (html) => tidy(parse(html.replace(/<(?:br|\/p|\/li|\/h\d)\b[^>]*>/g, '$& ')).textContent);

// Tells whether two titles are the same apart from capitals, spaces and punctuation.
export const lettersOf = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export const startWithCapital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export const quote = (text) => `“${text}”`;

export const listNames = (names) => new Intl.ListFormat('en-US').format(names);

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const shorten = (text, longest) => (text.length > longest ? `${text.slice(0, longest).trimEnd()}…` : text);
