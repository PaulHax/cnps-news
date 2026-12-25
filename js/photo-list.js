import { photoFields, withFields } from '../shared/fields.js';
import { isWorthRetrying } from './api.js';
import { make, setText } from './dom.js';
import { resizeImage } from './image-handler.js';
import { photoAddress, placeOf } from './pieces.js';
import { plural } from './text.js';

// The first size is twice the width of the newsletter's column, so photos stay sharp on modern screens.
// Photos full of leaves and grass hardly shrink, and every reader fetches them, so those are stored smaller.
const SIZES = [{ width: 1120, quality: 0.8 }, { width: 1120, quality: 0.65 }, { width: 900, quality: 0.65 }, { width: 700, quality: 0.6 }];
const LARGEST_BYTES = 200 * 1024;

async function shrink(file) {
  for (const { width, quality } of SIZES) {
    const picture = await resizeImage(file, width, quality);
    URL.revokeObjectURL(picture.dataUrl);
    if (picture.blob.size <= LARGEST_BYTES || width === SIZES.at(-1).width) return picture;
  }
}

const explainFailure = (file, error) => {
  if (error.reason === 'too-many-today') return 'No more photos can be added today. Try again tomorrow, or email them to the editor.';
  if (error.reason === 'too-many-photos') return `This article already has as many photos as it can hold, so ${file.name} was not added.`;
  if (error.reason) return `${file.name} could not be added.`;
  return /\.hei[cf]$/i.test(file.name)
    ? `${file.name} is an iPhone photo that this computer cannot open. Add it from the phone instead.`
    : `${file.name} is not a photo we can use. Choose a different one, or email it to the editor.`;
};

const DETAIL_BUTTONS = [
  ['Move up', (name) => `Move ${name} up in the text`],
  ['Move down', (name) => `Move ${name} down in the text`],
  ['Take out', (name) => `Take out ${name}`],
];

// Whoever is in a box, with the keyboard perhaps on the screen, should stay there.
const isTyping = () => document.activeElement?.matches('input:not([type=file]):not([type=radio]), textarea, [contenteditable=true]');

export function createPhotoList({ store, ensureCreated, countParagraphs, hasSizes = false, onArticle, onChange }) {
  const id = `photos-${crypto.randomUUID()}`;
  const items = new Map();
  let photos = [];
  let takenOut = [];
  let adding = Promise.resolve([]);
  let countAdding = 0;

  const list = make('ul', { className: 'photo-list' });
  const message = make('p', { className: 'message', role: 'status' });
  const picker = make('input', { type: 'file', id, accept: 'image/*', multiple: true, className: 'visually-hidden', onchange: () => addFiles([...picker.files]) });
  const pickerLabel = make('label', { className: 'button photo-add', htmlFor: id }, 'Add a photo');
  const element = make('div', { className: 'photos' },
    list,
    make('div', { className: 'buttons' }, picker, pickerLabel),
    message);

  const sayIn = (line) => (text, isProblem = false) => {
    setText(line, text);
    line.classList.toggle('error', isProblem);
  };
  const say = sayIn(message);

  const find = (photoId) => photos.find((photo) => photo.id === photoId);

  const describe = (photoId, changes) => {
    photos = photos.map((photo) => (photo.id === photoId ? { ...photo, ...changes } : photo));
    onChange();
  };

  const change = async (method, rest, body) => {
    const article = await ensureCreated();
    if (!article) throw new Error('The article these photos belong to is not saved.');
    onArticle(await store.change(method, article.id, `/photos${rest}`, body));
    onChange();
  };

  const takeOut = async (photo, sayHere) => {
    try {
      takenOut = [...takenOut, find(photo.id)];
      await change('DELETE', `/${photo.id}`);
      list.querySelector(`[data-photo="${photo.id}"].is-out button`)?.focus();
    } catch {
      takenOut = takenOut.filter((other) => other.id !== photo.id);
      sayHere('The photo could not be taken out. Check your internet connection and try again.', true);
    }
  };

  const putBack = async (photo, sayHere) => {
    try {
      await change('PUT', `/${photo.id}`, photo);
      takenOut = takenOut.filter((other) => other !== photo);
      render();
      say('The photo is back.');
    } catch {
      sayHere('The photo could not be put back. Check your internet connection and try again.', true);
    }
  };

  const createSizes = (photoId) => {
    const button = (size, text) => make('button', { type: 'button', className: 'button', onclick: () => {
      describe(photoId, { size });
      update();
    } }, text);
    const buttons = { large: button('large', 'Full width'), small: button('small', 'Small, beside the text') };
    const update = () => Object.entries(buttons).forEach(([size, el]) => el.setAttribute('aria-pressed', String((find(photoId).size || 'large') === size)));
    return { element: make('div', { className: 'buttons', role: 'group', 'aria-label': 'Size' }, buttons.large, buttons.small), update };
  };

  const createItem = (photo) => {
    const status = make('p', { className: 'message', role: 'status' });
    const sayHere = sayIn(status);
    const move = (step) => () => {
      const count = countParagraphs();
      const placeOfThis = (details = {}) => placeOf({ ...find(photo.id), ...details }, count);
      const place = Math.max(0, Math.min(placeOfThis({ place: Infinity }), placeOfThis() + step));
      describe(photo.id, { place });
      sayHere(place === 0 ? 'The photo is now above the text.' : `The photo is now after paragraph ${place} of ${count}.`);
    };
    const actions = [move(-1), move(1), () => takeOut(photo, sayHere)];
    const label = make('span');
    const caption = make('textarea', { rows: 2, value: photo.caption, oninput: () => describe(photo.id, { caption: caption.value }) });
    const buttons = DETAIL_BUTTONS.map(([text], i) => make('button', { type: 'button', className: 'button', onclick: actions[i], 'data-repeats': i < 2 }, text));
    const sizes = hasSizes && createSizes(photo.id);
    const picture = make('img', { src: photoAddress(photo), alt: '' });
    return {
      element: make('li', { className: 'photo-item', 'data-photo': photo.id },
        picture,
        make('div', {},
          make('label', { className: 'field' }, label, make('span', { className: 'hint' }, 'Who or what is in it, and who took it?'), caption),
          make('div', { className: 'buttons' }, buttons),
          sizes && sizes.element,
          status)),
      update(i) {
        const name = `photo ${i + 1}`;
        setText(label, `Caption for ${name}`);
        picture.alt = name;
        buttons.forEach((el, j) => el.setAttribute('aria-label', DETAIL_BUTTONS[j][1](name)));
        if (caption.value !== find(photo.id).caption) caption.value = find(photo.id).caption;
        if (sizes) sizes.update();
      },
    };
  };

  const createTakenOutItem = (photo) => {
    const status = make('p', { className: 'message', role: 'status' });
    const back = make('button', { type: 'button', className: 'button', onclick: () => putBack(photo, sayIn(status)) }, 'Put the photo back');
    return {
      element: make('li', { className: 'photo-item is-out', 'data-photo': photo.id },
        make('img', { src: photoAddress(photo), alt: '' }),
        make('div', {}, make('p', {}, 'This photo has been taken out.'), make('div', { className: 'buttons' }, back), status)),
      update() {},
    };
  };

  // Boxes that are already there stay as they are, because a new one in their place would lose the cursor.
  function render() {
    const wanted = [
      ...photos.map((photo) => [photo.id, () => createItem(photo)]),
      ...takenOut.map((photo) => [`out ${photo.id}`, () => createTakenOutItem(photo)]),
    ];
    const keys = wanted.map(([key]) => key);
    [...items].filter(([key]) => !keys.includes(key)).forEach(([key, item]) => {
      item.element.remove();
      items.delete(key);
    });
    wanted.forEach(([key, create], i) => {
      if (!items.has(key)) items.set(key, create());
      const item = items.get(key);
      if (list.children[i] !== item.element) list.insertBefore(item.element, list.children[i] || null);
      item.update(i);
    });
    setText(pickerLabel, photos.length ? 'Add another photo' : 'Add a photo');
  }

  const addFile = async (file, details) => {
    const { blob, width, height } = await shrink(file);
    const before = photos.map((photo) => photo.id);
    await change('POST', `?width=${width}&height=${height}`, blob);
    const added = photos.find((photo) => !before.includes(photo.id));
    if (!details || !added) return;
    describe(added.id, details);
    render();
  };

  const explain = (file, error) =>
    error instanceof TypeError || error.name === 'AbortError' || (error.status && isWorthRetrying(error))
      ? `${file.name} was not added, because the internet connection has a problem. Try again in a minute.`
      : explainFailure(file, error);

  // The details, a place and a caption for each file, are known when the photos come out of a Word file.
  const addOneByOne = async (files, details) => {
    const problems = [];
    for (const [i, file] of files.entries()) {
      say(`Adding ${files.length > 1 ? `photo ${i + 1} of ${files.length}` : 'your photo'}…`);
      await addFile(file, details[i]).catch((error) => problems.push(explain(file, error)));
    }
    const added = files.length - problems.length;
    say(problems.length ? problems.join(' ') : `${plural(added, 'photo')} added.`, problems.length > 0);
    if (added && !details.length && !isTyping()) list.querySelector(`[data-photo="${photos.at(-1)?.id}"] textarea`)?.focus();
    return problems;
  };

  function addFiles(files, details = []) {
    if (!files.length) return adding;
    picker.value = '';
    countAdding += 1;
    adding = adding
      .then(async (earlier) => {
        const problems = await addOneByOne(files, details);
        return problems.length ? [...earlier, ...problems] : [];
      })
      .finally(() => { countAdding -= 1; });
    return adding;
  }

  return {
    element,
    picker: pickerLabel.parentElement,
    addFiles,
    focus(photoId) {
      const { element: item } = items.get(photoId);
      item.scrollIntoView({ block: 'center' });
      item.querySelector('textarea').focus({ preventScroll: true });
    },
    isAdding: () => countAdding > 0,
    // Answers once no photo is on its way any more, with what went wrong since this was last asked.
    async whenAdded() {
      const problems = await adding;
      adding = Promise.resolve([]);
      return problems;
    },
    read: () => photos,
    // Shows the photos of a record. What was typed here about a photo stays, except for the named fields.
    show(next, names = []) {
      const typed = Object.entries(photoFields(photos)).filter(([name]) => !names.includes(name));
      ({ photos } = withFields({ photos: next }, Object.fromEntries(typed)));
      render();
    },
    restore(fields) {
      ({ photos } = withFields({ photos }, fields));
      render();
    },
  };
}
