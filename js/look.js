import { cleanLook } from '../shared/look.js';
import { DEFAULT_CSS } from './newsletter-template.js';

export const COLORS = { green: '#9bba77', forest: '#4f7a3a', blue: '#7fa9c9', gold: '#dcb24c', plum: '#9a7aa8' };

const TEXT_SIZES = { smaller: '120%', larger: '150%' };

const HEADING_SIZES = {
  larger: { title: '25pt', article: '23pt', part: '20pt' },
  largest: { title: '29pt', article: '26pt', part: '22pt' },
};

const colorCSS = (color) => (color === 'green' ? '' : `.article-body hr { border-top-color: ${COLORS[color]}; }
.divider { background-color: ${COLORS[color]}; }
`);

// Styles are written on each element in the order of the rules, so text in lists has to get its own size back last.
const textCSS = (size) => (size ? `.article-body p, .article-body > ul, .article-body > ol { font-size: ${size}; }
.article-body li p { font-size: 100%; }
` : '');

const headingsCSS = (sizes) => (sizes ? `.newsletter-title { font-size: ${sizes.title}; }
.article h2 { font-size: ${sizes.article}; }
.article-body h3 { font-size: ${sizes.part}; }
` : '');

export function choicesCSS(look) {
  const { color, text, headings } = cleanLook(look);
  return DEFAULT_CSS + colorCSS(color) + textCSS(TEXT_SIZES[text]) + headingsCSS(HEADING_SIZES[headings]);
}

// The CSS stands inside a style element, which it must not be able to end.
export const ownCSS = (look) => cleanLook(look).css.replace(/<\//g, '<\\/');
