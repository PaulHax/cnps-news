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
const DRAFT_FIELDS = ['name', 'email', 'title', 'note'];

const byId = (id) => document.getElementById(id);
const form = byId('article-form');
const editor = byId('editor-body');
const editorMessage = byId('editor-message');
const linkBar = byId('link-bar');
const linkUrl = byId('link-url');
const previewFrame = byId('preview');
const photoInput = byId('photo');
const photoPreview = byId('photo-preview');
const photoMessage = byId('photo-message');
const sendButton = byId('send-btn');
const sendMessage = byId('send-message');

const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);

let photo = null;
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

function clearPhoto() {
  if (photo) URL.revokeObjectURL(photo.dataUrl);
  photo = null;
  photoPreview.hidden = true;
  photoPreview.removeAttribute('src');
}

async function choosePhoto() {
  clearPhoto();
  photoMessage.textContent = '';
  const [file] = photoInput.files;
  if (!file) return;
  try {
    photo = await resizeImage(file, PHOTO_MAX_WIDTH);
    photo.name = `${file.name.replace(/\.[^.]+$/, '')}.jpg`;
    photoPreview.src = photo.dataUrl;
    photoPreview.hidden = false;
  } catch {
    photoInput.value = '';
    photoMessage.textContent = 'That photo could not be read. Please choose a JPG or PNG.';
  }
}

async function buildSubmission(body) {
  const data = new FormData(form);
  const title = data.get('title').trim();
  const author = data.get('name').trim();
  const link = await createArticleLink({ title, author, body }, location.href);
  data.set('subject', `Newsletter article: ${title}`);
  data.set('article', articleToText(body));
  data.set('open-in-builder', link);
  data.delete('photo');
  if (photo) data.set('photo', new File([photo.blob], photo.name, { type: 'image/jpeg' }));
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
  photoInput.value = '';
  clearPhoto();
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
photoInput.addEventListener('change', choosePhoto);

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
