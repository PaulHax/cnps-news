// A parsed document is inert, so nothing in the HTML can run or load while it is only being read.
export const parse = (html) => new DOMParser().parseFromString(html, 'text/html').body;

export const tidy = (text) => text.replace(/\s+/g, ' ').trim();

export const quote = (text) => `“${text}”`;

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const shorten = (text, longest) => (text.length > longest ? `${text.slice(0, longest).trimEnd()}…` : text);
