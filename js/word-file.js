import { cleanArticleBody, textToHTML } from './article.js';
import { renameElement } from './dom.js';
import { tidyPasted } from './pasted.js';
import { blocksOf } from './pieces.js';
import { parse, tidy, wordsIn } from './text.js';

const LONGEST_TITLE = 120;

// No Word file has this character in it, so it can stand for something else while a file is read.
const MARK = '\u0001';
const LIST_MARK = new RegExp(`${MARK}(\\d+)${MARK}`, 'g');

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

// Answers with the words of a line that does not belong to the text, and leaves nothing of it there but the pictures.
function takeOut(line) {
  if (!line) return '';
  const pictures = line.querySelectorAll('img');
  const words = wordsIn(line.innerHTML);
  renameElement(line, 'p').replaceChildren(...pictures);
  return words;
}

// The words of a block before its first picture, and those behind each one.
function wordsBesidePictures(block) {
  const copy = block.cloneNode(true);
  copy.querySelectorAll('img').forEach((picture) => picture.replaceWith(MARK));
  return wordsIn(copy.innerHTML).split(MARK).map(tidy);
}

const withoutNumber = (caption) => caption.replace(/^(figure|photo|picture)\s+\d+\s*[.:]?\s*/i, '');

// A caption belongs to the picture right before it, and the next picture is sometimes in the same line.
// Answers with the captions by the address of their picture, and takes them out of the text.
function takeCaptions(body) {
  const captions = new Map();
  [...body.children].reduce((above, block) => {
    const pictures = [...block.querySelectorAll('img')];
    const owners = [above, ...pictures];
    const words = wordsBesidePictures(block);
    if (block.matches('p.caption') && owners.some(Boolean) && words.every((text, i) => !text || owners[i])) {
      words.forEach((text, i) => { if (text) captions.set(owners[i].getAttribute('src'), withoutNumber(text)); });
      if (pictures.length) block.replaceChildren(...pictures);
      else block.remove();
    }
    return words.at(-1) ? null : pictures.at(-1) || above;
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

// Writes in front of every step which list it belongs to.
function createStepMarker() {
  const lists = [];
  return (paragraph) => {
    const { numbering, children } = paragraph;
    if (!numbering?.isOrdered) return paragraph;
    if (!lists.includes(numbering)) lists.push(numbering);
    return { ...paragraph, children: [{ type: 'text', value: `${MARK}${lists.indexOf(numbering)}${MARK}` }, ...children] };
  };
}

const markOf = (list) => list.innerHTML.match(LIST_MARK)?.[0];

const isEmptyLine = (block) => block.matches('p') && !tidy(block.textContent) && !block.querySelector('img');

// An empty line between two steps is no end of their list.
function joinSteps(body) {
  [...body.children].filter((block) => block.matches('ol, ul')).forEach((list) => {
    const blocks = [...body.children];
    const above = blocks.slice(0, blocks.indexOf(list)).reverse().find((block) => !isEmptyLine(block));
    if (above?.localName !== list.localName || markOf(above) !== markOf(list)) return;
    blocks.slice(blocks.indexOf(above) + 1, blocks.indexOf(list)).forEach((line) => line.remove());
    above.append(...list.childNodes);
    list.remove();
  });
}

// A list goes on counting below a paragraph or a photo that stands between two of its steps, but comes out of mammoth in parts that all begin at 1.
// A list that was told to begin again looks the same there. It most often has a heading above it, or a line that ends with a colon.
function joinCounts(html) {
  const body = parse(html);
  joinSteps(body);
  const counts = new Map();
  let lastWords = '';
  [...body.children].forEach((block) => {
    if (block.matches('h1, h2, h3, h4, h5, h6') || (block.matches('p') && isAllBold(block))) counts.clear();
    const mark = block.matches('ol') && markOf(block);
    if (mark) {
      const count = lastWords.endsWith(':') ? 0 : counts.get(mark) || 0;
      if (count) block.start = count + 1;
      counts.set(mark, count + [...block.children].filter((step) => step.textContent.replace(LIST_MARK, '').trim()).length);
    }
    lastWords = tidy(block.textContent) || lastWords;
  });
  return body.innerHTML.replace(LIST_MARK, '');
}

export async function readWordHTML(file) {
  const arrayBuffer = await file.arrayBuffer();
  const kind = kindOf(arrayBuffer);
  if (kind !== 'word') throw createProblem(file, kind);
  await import('./vendor/mammoth.js').catch(() => { throw new Error('The internet connection has a problem. Try again in a minute.'); });
  const { convertToHtml, images, transforms } = window.mammoth;
  const files = [];
  const convertImage = images.imgElement(async (image) => {
    files.push(new File([await image.readAsArrayBuffer()], `Picture ${files.length + 1} in ${file.name}`, { type: image.contentType }));
    return { src: `#${files.length - 1}` };
  });
  // The verses of a poem have an empty line between them.
  const settings = { styleMap: WORD_STYLES, convertImage, ignoreEmptyParagraphs: false, transformDocument: transforms.paragraph(createStepMarker()) };
  const { value } = await convertToHtml({ arrayBuffer }, settings).catch(() => { throw createProblem(file, 'other'); });
  return { html: joinCounts(value), files };
}

export async function readArticleFile(file) {
  if (/\.txt$/i.test(file.name)) return { title: '', subtitle: '', body: cleanArticleBody(textToHTML(await file.text())), photos: [] };
  const { html, files } = await readWordHTML(file);
  return separate(html, files);
}
