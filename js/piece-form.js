import { escapeHTML } from './article.js';
import { photoFields } from '../shared/fields.js';
import { articleStore } from './autosave.js';
import { describeWhen } from './dates.js';
import { make } from './dom.js';
import { createFilePicker } from './file-picker.js';
import { afterPause } from './parts.js';
import { createPhotoList } from './photo-list.js';
import { countBlocks, photoAddress } from './pieces.js';
import { tidy } from './text.js';
import { createWritingBox } from './writing-box.js';
import { readArticleFile } from './word-file.js';

const FIELDS = {
  title: { label: 'Title' },
  subtitle: { label: 'Subtitle', isOptional: true },
  when: { label: 'Date and time', hint: 'For example: Saturday, January 9, 10 am to noon' },
  where: { label: 'Place', hint: 'Where people should meet' },
  leader: { label: 'Leader', isOptional: true },
  readMore: { label: 'Web page with more details', isOptional: true, inputMode: 'url' },
  signUp: { label: 'How to sign up', hint: 'A web address, email or phone number', isOptional: true },
  author: { label: 'Your name', autocomplete: 'name' },
  contact: { label: 'Your email or phone', hint: 'Only the editor sees this.', autocomplete: 'email' },
  note: { label: 'Note to the editor', isOptional: true, rows: 2 },
  answer: { label: 'Your answer', rows: 3 },
};

const LONGEST = { title: 300, subtitle: 300, when: 500, where: 500, leader: 500, signUp: 2000, readMore: 2000, author: 200, contact: 300, note: 5000, answer: 5000 };
// Long enough to finish a date, so that nobody is corrected in the middle of typing one.
const DATE_PAUSE_MS = 1500;

const LAYOUTS = {
  article: ['title', 'subtitle', 'body'],
  event: ['title', 'when', 'where', 'leader', 'body', 'readMore', 'signUp'],
  dates: ['title'],
};

function createField(name, { label, hint, isOptional, rows, ...properties }, onInput) {
  const id = `field-${name}`;
  const input = make(rows ? 'textarea' : 'input', {
    id, name, rows, maxLength: LONGEST[name], ...properties,
    'aria-describedby': `${hint ? `${id}-hint ` : ''}${id}-message`,
    oninput: onInput,
  });
  const message = make('p', { id: `${id}-message`, className: 'message' });
  const element = make('div', { className: 'field' },
    make('label', { htmlFor: id, className: 'label' }, label, isOptional && make('span', { className: 'optional' }, ' (optional)')),
    hint && make('span', { id: `${id}-hint`, className: 'hint' }, hint),
    input,
    message);
  return {
    element,
    input,
    say(text, isProblem = false) {
      if (message.textContent !== text) message.textContent = text;
      message.classList.toggle('error', isProblem);
      input.setAttribute('aria-invalid', String(isProblem));
    },
  };
}

// The same form serves contributors and the editor. It only holds what is typed, and leaves saving to its owner.
export function createPieceForm({ article, store = articleStore, extraFields = [], labels = {}, hasSizes = false, ensureCreated, onArticle, onChange }) {
  let kind = article.kind;

  const fields = Object.fromEntries(
    Object.entries(FIELDS).map(([name, settings]) => [name, createField(name, { ...settings, label: labels[name] || settings.label }, onChange)])
  );
  const box = createWritingBox({
    label: 'Text', hint: 'Type here, or paste from Word or an email.', start: createFilePicker(useFile), onChange, onPictures: usePictures,
  });
  const photoList = createPhotoList({ store, ensureCreated, countParagraphs: () => countBlocks(box.getHTML()), hasSizes, onArticle, onChange });
  const elements = {
    ...Object.fromEntries(Object.entries(fields).map(([name, { element }]) => [name, element])),
    body: box.element,
  };

  const main = make('div', { className: 'form-part' });
  const extra = make('div', { className: 'form-part' }, extraFields.map((name) => elements[name]));

  const usedFields = [...new Set([...Object.values(LAYOUTS).flat(), ...extraFields])].filter((name) => name in fields);

  const layOut = () => main.replaceChildren(...LAYOUTS[kind].map((name) => elements[name]));

  const write = (values) => {
    usedFields.filter((name) => name in values).forEach((name) => { fields[name].input.value = values[name]; });
    if ('body' in values) box.setHTML(values.body);
    if ('kind' in values) {
      ({ kind } = values);
      layOut();
    }
  };

  // Shows the named fields as they are in a record, and always its photos, which are added and taken out one at a time.
  const fill = (next, names) => {
    write(Object.fromEntries(['kind', 'body', ...usedFields].filter((name) => names.includes(name)).map((name) => [name, next[name]])));
    photoList.show(next.photos, names);
  };

  // Nothing that was typed before is replaced: the words go after it, and a title only fills an empty box.
  async function useFile(file) {
    const { title, subtitle, body, photos } = await readArticleFile(file);
    if (!title && !body && !photos.length) throw new Error(`There is nothing in ${file.name}. Choose a different file.`);
    const isBlank = !fields.title.input.value.trim();
    if (isBlank) {
      fields.title.input.value = title;
      fields.subtitle.input.value ||= subtitle;
    }
    const placeBefore = countBlocks(box.getHTML());
    box.append(isBlank || !title ? body : `<h3>${escapeHTML(title)}</h3>${body}`);
    document.activeElement.blur();
    onChange();
    await photoList.addFiles(photos.map((photo) => photo.file), photos.map(({ place, caption }) => ({ place: placeBefore + place, caption })));
    return `Your words from ${file.name} are here now. Look them through, and change anything that is not right.`;
  }

  function usePictures({ files, missing }) {
    photoList.addFiles(files);
    if (missing) box.say(`${missing === 1 ? 'A picture' : `${missing} pictures`} did not come along with the words. Use “Add a photo” to add ${missing === 1 ? 'it' : 'them'}.`);
  }

  const checkWhen = () => {
    const { isWrong, text } = describeWhen(fields.when.input.value);
    fields.when.say(text, isWrong);
  };
  fields.when.input.addEventListener('change', checkWhen);
  fields.when.input.addEventListener('input', afterPause(checkWhen, DATE_PAUSE_MS));

  const focus = (name) => {
    elements[name].scrollIntoView({ block: 'center' });
    (name === 'body' ? box : fields[name].input).focus({ preventScroll: true });
  };

  fill(article, ['kind', 'body', ...usedFields]);

  return {
    main,
    extra,
    box,
    photoList,
    fill,
    read: () => ({
      kind,
      ...Object.fromEntries(usedFields.map((name) => [name, fields[name].input.value])),
      body: box.getHTML(),
      ...photoFields(photoList.read()),
    }),
    // Puts back words from an earlier visit.
    restore(values) {
      write(values);
      photoList.restore(values);
    },
    fieldElement: (name) => elements[name],
    photos: () => photoList.read(),
    setKind(next) {
      kind = next;
      layOut();
      onChange();
    },
    showProblems(problems) {
      Object.values(fields).forEach((field) => field.say(''));
      box.say('');
      checkWhen();
      problems.forEach(({ name, text }) => (name === 'body' ? box : fields[name]).say(text, true));
    },
    focus,
    // Leads from something in the preview to the place where it can be changed, and answers whether there is one.
    goTo(el) {
      const address = el.closest('.photo')?.querySelector('img').src;
      const photo = photoList.read().find((other) => photoAddress(other) === address);
      if (photo) {
        photoList.focus(photo.id);
        return true;
      }
      const words = tidy((el.closest('h2, h3, p, li') || el).textContent);
      const filled = usedFields.filter((name) => elements[name].isConnected && tidy(fields[name].input.value));
      const find = (fits) => filled.find((name) => fits(tidy(fields[name].input.value)));
      const exact = find((value) => value === words);
      if (!exact && words && box.focusOn(words)) return true;
      const name = exact || find((value) => words.includes(value));
      if (name) focus(name);
      return Boolean(name);
    },
  };
}
