import {
  articleToHTML,
  articleToText,
  cleanArticleBody,
  getLinks,
  normalizeUrl,
  textToHTML,
} from './article.js';
import { createArticleLink } from './article-link.js';
import { resizeImage } from './image-handler.js';
import { generateFullHTML } from './newsletter-template.js';

const DRAFT_KEY = 'cnps-article-draft';
const PHOTO_MAX_WIDTH = 1600;
const MAX_PHOTOS = document.querySelectorAll('#photo-fields [type="file"]').length;
// Netlify rejects submissions over 8 MB, so this leaves room for the article itself.
const MAX_PHOTO_BYTES = 7 * 1024 * 1024;
const DRAFT_FIELDS = ['name', 'email', 'title', 'note'];

const byId = (id) => document.getElementById(id);
const form = byId('article-form');
const editor = byId('editor-body');
const editorMessage = byId('editor-message');
const linkBar = byId('link-bar');
const linkUrl = byId('link-url');
const previewFrame = byId('preview');
const photoPicker = byId('photo-picker');
const photoMessage = byId('photo-message');
const sendButton = byId('send-btn');
const sendMessage = byId('send-message');

const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);

let photos = [];
let linkRange = null;

const currentBody = () => cleanArticleBody(editor.innerHTML);

function renderPreview(body) {
  const title = form.elements.title.value.trim() || 'Your title';
  const placeholder = '<p>Your article will appear here.</p>';
  const doc = previewFrame.contentDocument;
  doc.open();
  doc.write(generateFullHTML({ title: '', css: '', body: articleToHTML({ title, body: body || placeholder }) }));
  doc.close();
}

function renderLinks(body) {
  const links = getLinks(body);
  byId('links').hidden = links.length === 0;
  byId('link-list').replaceChildren(
    ...links.map(({ text, href }) => {
      const item = document.createElement('li');
      const anchor = document.createElement('a');
      Object.assign(anchor, { href, target: '_blank', rel: 'noopener', textContent: href });
      item.append(`${text}: `, anchor);
      return item;
    })
  );
}

function saveDraft(body) {
  const fields = DRAFT_FIELDS.map((name) => [name, form.elements[name].value]);
  localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...Object.fromEntries(fields), body }));
}

function loadDraft() {
  const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}');
  DRAFT_FIELDS.forEach((name) => {
    form.elements[name].value = draft[name] || '';
  });
  editor.innerHTML = cleanArticleBody(draft.body || '');
}

function refresh() {
  const body = currentBody();
  if (!body && !editor.querySelector('li')) editor.replaceChildren();
  renderPreview(body);
  renderLinks(body);
  saveDraft(body);
}

function insertPasted(event) {
  event.preventDefault();
  const html = event.clipboardData.getData('text/html');
  const cleaned = cleanArticleBody(html || textToHTML(event.clipboardData.getData('text/plain')));
  const pasted = document.createElement('template');
  pasted.innerHTML = cleaned;
  const [first, ...rest] = pasted.content.children;
  const isPhrase = first?.matches('p') && rest.length === 0;
  document.execCommand('insertHTML', false, isPhrase ? first.innerHTML : cleaned);
}

function selectionInEditor() {
  const selection = getSelection();
  const range = selection.rangeCount ? selection.getRangeAt(0) : null;
  return range && editor.contains(range.commonAncestorContainer) ? range : null;
}

function linkAt(range) {
  const node = range.startContainer;
  const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  return el.closest('a');
}

function select(range) {
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

function openLinkBar() {
  const range = selectionInEditor();
  const link = range && linkAt(range);
  if (link) range.selectNodeContents(link);
  if (!range || range.collapsed) {
    editorMessage.textContent = 'Select the words you want to link, then choose Link.';
    return;
  }
  editorMessage.textContent = '';
  linkRange = range.cloneRange();
  linkUrl.value = link?.getAttribute('href') || '';
  linkBar.hidden = false;
  linkUrl.focus();
}

function closeLinkBar() {
  linkBar.hidden = true;
  editorMessage.textContent = '';
  editor.focus();
  if (linkRange) select(linkRange);
  linkRange = null;
}

function applyLink() {
  const url = normalizeUrl(linkUrl.value);
  if (!url) {
    editorMessage.textContent = 'That address does not look right. Try something like www.cnps.org.';
    linkUrl.focus();
    return;
  }
  closeLinkBar();
  document.execCommand('createLink', false, url);
}

function removeLink() {
  const range = selectionInEditor();
  const link = range && linkAt(range);
  if (link) range.selectNodeContents(link);
  document.execCommand('unlink');
}

function updatePhotoPicker() {
  const isFull = photos.length >= MAX_PHOTOS;
  byId('photo-add').textContent = photos.length ? 'Add another photo' : 'Add photos';
  byId('photo-add').hidden = isFull;
  photoPicker.disabled = isFull;
}

function removePhoto(photo) {
  URL.revokeObjectURL(photo.dataUrl);
  photo.item.remove();
  photos = photos.filter((other) => other !== photo);
  updatePhotoPicker();
  photoMessage.textContent = '';
}

function createPhotoItem({ dataUrl, name }) {
  const item = document.createElement('li');
  const image = Object.assign(document.createElement('img'), { src: dataUrl, alt: name });
  const details = document.createElement('div');
  const label = document.createElement('label');
  const caption = Object.assign(document.createElement('textarea'), { rows: 2 });
  const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Remove photo' });
  item.className = 'photo-item';
  caption.setAttribute('aria-label', `Caption for ${name}`);
  remove.setAttribute('aria-label', `Remove photo ${name}`);
  label.append('Caption', caption);
  details.append(label, remove);
  item.append(image, details);
  return { item, caption, remove };
}

function showPhoto(resized, name) {
  const photo = { ...resized, name };
  Object.assign(photo, createPhotoItem(photo));
  photo.remove.addEventListener('click', () => {
    removePhoto(photo);
    photoPicker.focus();
  });
  photos = [...photos, photo];
  byId('photo-list').append(photo.item);
}

async function addPhoto(file) {
  if (photos.length >= MAX_PHOTOS) return `Only ${MAX_PHOTOS} photos fit in one article, so ${file.name} was not added.`;
  try {
    const resized = await resizeImage(file, PHOTO_MAX_WIDTH);
    const totalBytes = photos.reduce((sum, { blob }) => sum + blob.size, resized.blob.size);
    if (totalBytes > MAX_PHOTO_BYTES) {
      URL.revokeObjectURL(resized.dataUrl);
      return `${file.name} was not added because the photos together are too large to send.`;
    }
    showPhoto(resized, `${file.name.replace(/\.[^.]+$/, '')}.jpg`);
    return '';
  } catch {
    return `${file.name} could not be read. Please choose a JPG or PNG.`;
  }
}

async function addPhotos() {
  const files = [...photoPicker.files];
  photoPicker.value = '';
  photoPicker.disabled = true;
  sendButton.disabled = true;
  const problems = [];
  for (const file of files) problems.push(await addPhoto(file));
  photoMessage.textContent = problems.filter(Boolean).join(' ');
  updatePhotoPicker();
  sendButton.disabled = false;
}

async function buildSubmission(body) {
  const data = new FormData(form);
  const title = data.get('title').trim();
  const author = data.get('name').trim();
  const link = await createArticleLink({ title, author, body }, location.href);
  data.set('subject', `Newsletter article: ${title}`);
  data.set('article', articleToText(body));
  data.set('open-in-builder', link);
  photos.forEach(({ blob, name, caption }, index) => {
    data.set(`photo-${index + 1}`, new File([blob], name, { type: 'image/jpeg' }));
    data.set(`caption-${index + 1}`, caption.value.trim());
  });
  return { data, link };
}

function showSent(link) {
  byId('sent-heading').textContent = isLocal ? 'Practice run complete' : 'Thank you! Your article was sent.';
  byId('sent-detail').textContent = isLocal
    ? 'This copy runs on your own computer, so nothing was emailed.'
    : 'The newsletter editor has it and will be in touch with any questions.';
  byId('practice').hidden = !isLocal;
  byId('practice-link').href = link;
  byId('compose').hidden = true;
  byId('sent').hidden = false;
  byId('sent-heading').focus();
}

function startNextArticle() {
  form.elements.title.value = '';
  form.elements.note.value = '';
  photos.forEach(removePhoto);
  editor.replaceChildren();
  refresh();
}

async function send(event) {
  event.preventDefault();
  sendMessage.textContent = '';
  const body = currentBody();
  if (!body) {
    editorMessage.textContent = 'Please add your article before sending.';
    editor.focus();
    return;
  }
  sendButton.disabled = true;
  sendButton.textContent = 'Sending…';
  try {
    const { data, link } = await buildSubmission(body);
    const response = await fetch('/', { method: 'POST', body: data });
    if (!response.ok) throw new Error(`Submission failed with status ${response.status}`);
    startNextArticle();
    showSent(link);
  } catch {
    sendMessage.textContent = 'Your article was not sent. Your text is still here, so please try again in a moment.';
  } finally {
    sendButton.disabled = false;
    sendButton.textContent = 'Send article';
  }
}

document.execCommand('defaultParagraphSeparator', false, 'p');

editor.addEventListener('paste', insertPasted);
editor.addEventListener('drop', (event) => event.preventDefault());
editor.addEventListener('input', () => {
  editorMessage.textContent = '';
});
form.addEventListener('input', refresh);
form.addEventListener('submit', send);
photoPicker.addEventListener('change', addPhotos);

// Keeping focus in the editor preserves the selected words while a button is clicked.
document.querySelector('.editor-tools').addEventListener('mousedown', (event) => event.preventDefault());
document.querySelectorAll('[data-command]').forEach((button) => {
  button.addEventListener('click', () => document.execCommand(button.dataset.command));
});
byId('link-btn').addEventListener('click', openLinkBar);
byId('unlink-btn').addEventListener('click', removeLink);
byId('link-apply').addEventListener('click', applyLink);
byId('link-cancel').addEventListener('click', closeLinkBar);
linkUrl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    applyLink();
  }
  if (event.key === 'Escape') closeLinkBar();
});

byId('another-btn').addEventListener('click', () => {
  byId('sent').hidden = true;
  byId('compose').hidden = false;
  renderPreview('');
  form.elements.title.focus();
});

loadDraft();
refresh();
