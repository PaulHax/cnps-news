import { escapeHTML, linkAddresses } from './article.js';
import { LONGEST, photoFields } from '../shared/fields.js';
import { followText } from '../shared/photo-places.js';
import { articleStore } from './autosave.js';
import { describeWhen } from './dates.js';
import { make, setText } from './dom.js';
import { createFilePicker } from './file-picker.js';
import { afterPause, createChoice } from './parts.js';
import { createPhotoList } from './photo-list.js';
import { blocksOf, photoAddress } from './pieces.js';
import { lettersOf, tidy } from './text.js';
import { createWritingBox } from './writing-box.js';
import { readArticleFile } from './word-file.js';

const FIELDS = {
  title: { label: 'Title' },
  subtitle: { label: 'Subtitle', isOptional: true },
  when: { label: 'Date and time', hint: 'For example: Saturday, January 9, 10 am to noon', isAnnounced: true },
  where: { label: 'Place', hint: 'Where people should meet' },
  leader: { label: 'Leader', isOptional: true },
  readMore: { label: 'Web page with more details', isOptional: true, inputMode: 'url' },
  signUp: { label: 'How to sign up', hint: 'A web address, email or phone number', isOptional: true },
  author: { label: 'Your name', autocomplete: 'name' },
  contact: { label: 'Your email or phone', hint: 'Only the editor sees this.', autocomplete: 'email' },
  note: { label: 'Note to the editor', isOptional: true, rows: 2 },
  answer: { label: 'Your answer', rows: 3 },
};

// Long enough to finish a date, so that nobody is corrected in the middle of typing one.
const DATE_PAUSE_MS = 1500;

const KINDS = { article: 'An article, story or poem', event: 'A walk, talk or other event' };

const LAYOUTS = {
  article: ['title', 'subtitle', 'body'],
  event: ['title', 'when', 'where', 'leader', 'body', 'readMore', 'signUp'],
  dates: ['title'],
};

// Words from another place can come while somebody is typing, and the cursor stays where it is.
const setValue = (input, value) => {
  if (input.value === value) return;
  const { selectionStart, selectionEnd } = input;
  input.value = value;
  if (input === document.activeElement) input.setSelectionRange(selectionStart, selectionEnd);
};

// What there is to say about an announced field comes up while it is being filled in, and those who listen to the page hear it then.
function createField(name, { label, hint, isOptional, isAnnounced, rows, ...properties }, onInput) {
  const id = `field-${name}`;
  const input = make(rows ? 'textarea' : 'input', {
    id, name, rows, maxLength: LONGEST[name], ...properties,
    'aria-describedby': `${hint ? `${id}-hint ` : ''}${id}-message`,
    oninput: onInput,
  });
  const message = make('p', { id: `${id}-message`, className: 'message', role: isAnnounced && 'status' });
  const element = make('div', { className: 'field' },
    make('label', { htmlFor: id, className: 'label' }, label, isOptional && make('span', { className: 'optional' }, ' (optional)')),
    hint && make('span', { id: `${id}-hint`, className: 'hint' }, hint),
    input,
    message);
  return {
    element,
    input,
    say(text, isProblem = false) {
      setText(message, text);
      message.classList.toggle('error', isProblem);
      input.setAttribute('aria-invalid', String(isProblem));
    },
  };
}

// The same form serves writers and the editor. It only holds what is typed, and leaves saving to its owner,
// who also finds a place on the page for the fields named in "otherFields".
export function createPieceForm({
  article, kindQuestion, store = articleStore, extraFields = [], otherFields = [], labels = {}, hasSizes = false,
  ensureCreated, onArticle, onChange, onRefused,
}) {
  let kind = article.kind;

  const fields = Object.fromEntries(
    Object.entries(FIELDS).map(([name, settings]) => [name, createField(name, { ...settings, label: labels[name] || settings.label }, onChange)])
  );
  const box = createWritingBox({
    label: 'Text', hint: 'Type here, or paste from Word or an email.', start: createFilePicker(useFile), onChange, onPictures: usePictures,
    onReplaced: (earlier) => photoList.follow(readBlocks(), blocksOf(earlier)),
  });
  const readBlocks = () => blocksOf(box.getHTML());
  const photoList = createPhotoList({ store, ensureCreated, readBlocks, hasSizes, onArticle, onChange, onRefused });
  const kindChoice = createChoice(kindQuestion, KINDS, (next) => {
    kind = next;
    layOut();
    onChange();
  });
  const elements = {
    ...Object.fromEntries(Object.entries(fields).map(([name, { element }]) => [name, element])),
    body: box.element,
  };

  const main = make('div', { className: 'form-part' });
  const extra = make('div', { className: 'form-part' }, extraFields.map((name) => elements[name]));

  const usedFields = [...new Set([...Object.values(LAYOUTS).flat(), ...extraFields, ...otherFields])].filter((name) => name in fields);

  const layOut = () => {
    main.replaceChildren(...LAYOUTS[kind].map((name) => elements[name]));
    kindChoice.select(kind);
  };

  const write = (values) => {
    usedFields.filter((name) => name in values).forEach((name) => setValue(fields[name].input, values[name]));
    if ('body' in values) box.setHTML(values.body);
    if ('kind' in values) {
      ({ kind } = values);
      layOut();
    }
  };

  // Shows the named fields as they are in a record, and always its photos, which are added and taken out one at a time.
  const fill = (next, names) => {
    write(Object.fromEntries(['kind', 'body', ...usedFields].filter((name) => names.includes(name)).map((name) => [name, next[name]])));
    photoList.show(next, names);
  };

  // Nothing that was typed before is replaced: the words go after it, and a title or subtitle only fills an empty box.
  async function useFile(file) {
    const { title, subtitle, body, photos } = await readArticleFile(file);
    if (!title && !body && !photos.length) throw new Error(`There is nothing in ${file.name}. Choose a different file.`);
    const [titleBox, subtitleBox] = [fields.title.input, fields.subtitle.input];
    if (!titleBox.value.trim()) titleBox.value = title;
    // The title of another text is a heading in this one, with its subtitle below it.
    const isOwnTitle = lettersOf(titleBox.value) === lettersOf(title);
    const takesSubtitle = isOwnTitle && isShown('subtitle');
    if (takesSubtitle && !subtitleBox.value.trim()) subtitleBox.value = subtitle;
    const isOwnSubtitle = takesSubtitle && lettersOf(subtitleBox.value) === lettersOf(subtitle);
    const added = [
      title && !isOwnTitle && `<h3>${escapeHTML(title)}</h3>`,
      subtitle && !isOwnSubtitle && `<p>${escapeHTML(subtitle)}</p>`,
      body,
    ].filter(Boolean).join('');
    const expected = [...readBlocks(), ...blocksOf(linkAddresses(added))];
    const start = expected.length - blocksOf(body).length;
    box.append(added);
    document.activeElement.blur();
    onChange();
    const details = photos.map(({ place, caption }) => ({ place: start + place, caption }));
    await photoList.addFiles(photos.map((photo) => photo.file), followText(details, expected, readBlocks()));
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

  const isShown = (name) => elements[name].isConnected;

  const goToField = (name) => {
    if (isShown(name)) focus(name);
    return isShown(name);
  };

  const goToPhoto = (fits) => {
    const photo = photoList.read().find(fits);
    if (photo) photoList.focus(photo.id);
    return Boolean(photo);
  };

  const goToPressed = (el) => {
    const address = el.closest('.photo')?.querySelector('img').src;
    if (address && goToPhoto((photo) => photoAddress(photo) === address)) return true;
    const words = tidy((el.closest('h2, h3, p, li') || el).textContent);
    const filled = usedFields.filter((name) => isShown(name) && tidy(fields[name].input.value));
    const find = (fits) => filled.find((name) => fits(tidy(fields[name].input.value)));
    const exact = find((value) => value === words);
    if (!exact && words && box.focusOn(words)) return true;
    const name = exact || find((value) => words.includes(value));
    return Boolean(name) && goToField(name);
  };

  fill(article, ['kind', 'body', ...usedFields]);

  return {
    kindChoice: kindChoice.element,
    main,
    extra,
    photoList,
    fill,
    read() {
      const body = box.getHTML();
      photoList.follow(blocksOf(body));
      return {
        kind,
        ...Object.fromEntries(usedFields.map((name) => [name, fields[name].input.value])),
        body,
        ...photoFields(photoList.read()),
      };
    },
    // Puts back words from an earlier visit.
    restore(values) {
      write(values);
      photoList.restore(values);
    },
    fieldElement: (name) => elements[name],
    photos: () => photoList.read(),
    showProblems(problems) {
      Object.values(fields).forEach((field) => field.say(''));
      box.say('');
      checkWhen();
      problems.forEach(({ name, text }) => (name === 'body' ? box : fields[name]).say(text, true));
    },
    // Leaves alone what is said there without a problem, such as the weekday of a date.
    clearProblem(name) {
      const field = name === 'body' ? box : fields[name];
      if (field.element.querySelector('[aria-invalid="true"]')) field.say('');
    },
    focus,
    // Leads to the place where something can be changed, and answers whether there is one.
    // It can be a field, a photo or words in the text, or a part of the preview that was pressed.
    goTo({ el, field, photo, words, line }) {
      if (field) return goToField(field);
      if (photo) return goToPhoto(({ id }) => id === photo);
      return words ? box.choose(words, line) : Boolean(el) && goToPressed(el);
    },
  };
}
