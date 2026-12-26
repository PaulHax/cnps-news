import { cleanArticleBody, textToHTML } from './article.js';
import { renameElement } from './dom.js';
import { tidyPasted } from './pasted.js';
import { blocksOf } from './pieces.js';
import { parse, tidy } from './text.js';

const LONGEST_TITLE = 120;

const WORD_STYLES = [
  "p[style-name='Title'] => h1.title:fresh",
  "p[style-name='Subtitle'] => p.subtitle:fresh",
  "p[style-name='caption'] => p.caption:fresh",
  "p[style-name='Quote'] => blockquote:fresh",
  "p[style-name='Intense Quote'] => blockquote:fresh",
];

const PROBLEMS = {
  locked: 'It is locked with a password.',
  old: 'It was saved by an older kind of Word.',
  other: '',
};

const createProblem = (file, kind) =>
  new Error([`This page cannot read ${file.name}.`, PROBLEMS[kind], 'Open it yourself, copy the words, and paste them here.'].filter(Boolean).join(' '));

// A file is judged by its contents, because names are often changed by hand.
function kindOf(bytes) {
  const plain = new TextDecoder('latin1').decode(bytes);
  if (plain.startsWith('\xD0\xCF\x11\xE0')) return new TextDecoder('utf-16le').decode(bytes).includes('EncryptedPackage') ? 'locked' : 'old';
  return plain.startsWith('PK') && plain.includes('word/document.xml') ? 'word' : 'other';
}

const isAllBold = (block) => {
  const bold = [...block.querySelectorAll('strong')].map((el) => el.textContent).join('');
  return tidy(bold) !== '' && tidy(bold) === tidy(block.textContent);
};

// Few people use Word's Title style. Most type the title on the first line and make it bold.
function findTitle(blocks) {
  const written = blocks.filter((block) => tidy(block.textContent));
  const titled = written.find((block) => block.matches('h1.title'));
  if (titled) return titled;
  const [first, second] = written;
  const isTitle = second && tidy(first.textContent).length <= LONGEST_TITLE && (first.matches('h1, h2, h3') || (first.matches('p') && isAllBold(first)));
  return isTitle ? first : null;
}

// A subtitle in Word is sometimes several lines long, and only a line right under the title counts as one.
const findSubtitle = (blocks, title) => {
  const next = title && blocks.slice(blocks.indexOf(title) + 1).find((block) => tidy(block.textContent));
  return next?.matches('p.subtitle') ? next : null;
};

const captionOf = (block) => tidy(block.textContent).replace(/^(figure|photo|picture)\s+\d+\s*[.:]?\s*/i, '');

// Answers with the words of a line that does not belong to the text, and leaves nothing of it there but the pictures.
function takeOut(line) {
  if (!line) return '';
  const pictures = line.querySelectorAll('img');
  const words = tidy(line.textContent);
  renameElement(line, 'p').replaceChildren(...pictures);
  return words;
}

// A caption belongs to the picture right above it. Answers with the captions by the address of their picture, and takes them out of the text.
function takeCaptions(body) {
  const captions = new Map();
  [...body.children].reduce((picture, block) => {
    if (picture && block.matches('p.caption')) {
      captions.set(picture.getAttribute('src'), captionOf(block));
      block.remove();
      return null;
    }
    return block.textContent.trim() ? null : [...block.querySelectorAll('img')].at(-1) || picture;
  }, null);
  return captions;
}

// Photos are kept beside the text, so each one remembers how many paragraphs come before it.
function separate(html, files) {
  const body = parse(html);
  const blocks = [...body.children];
  const titleLine = findTitle(blocks);
  const [title, subtitle] = [titleLine, findSubtitle(blocks, titleLine)].map(takeOut);
  const captions = takeCaptions(body);
  const text = parse(tidyPasted(body.innerHTML));
  const countAbove = (picture) => {
    const above = text.ownerDocument.createElement('div');
    const range = text.ownerDocument.createRange();
    range.setStart(text, 0);
    range.setEndBefore(picture);
    above.append(range.cloneContents());
    return blocksOf(cleanArticleBody(above.innerHTML)).length;
  };
  const photos = [...text.querySelectorAll('img')].map((picture) => {
    const address = picture.getAttribute('src');
    return { file: files[Number(address.slice(1))], place: countAbove(picture), caption: captions.get(address) || '' };
  });
  return { title, subtitle, body: cleanArticleBody(text.innerHTML), photos };
}

export async function readWordHTML(file) {
  const arrayBuffer = await file.arrayBuffer();
  const kind = kindOf(arrayBuffer);
  if (kind !== 'word') throw createProblem(file, kind);
  await import('./vendor/mammoth.js').catch(() => { throw new Error('The internet connection has a problem. Try again in a minute.'); });
  const { convertToHtml, images } = window.mammoth;
  const files = [];
  const convertImage = images.imgElement(async (image) => {
    files.push(new File([await image.readAsArrayBuffer()], `Picture ${files.length + 1} in ${file.name}`, { type: image.contentType }));
    return { src: `#${files.length - 1}` };
  });
  // The verses of a poem have an empty line between them.
  const { value: html } = await convertToHtml({ arrayBuffer }, { styleMap: WORD_STYLES, convertImage, ignoreEmptyParagraphs: false })
    .catch(() => { throw createProblem(file, 'other'); });
  return { html, files };
}

export async function readArticleFile(file) {
  if (/\.txt$/i.test(file.name)) return { title: '', subtitle: '', body: cleanArticleBody(textToHTML(await file.text())), photos: [] };
  const { html, files } = await readWordHTML(file);
  return separate(html, files);
}
