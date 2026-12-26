import { isSame, LONGEST, photoFields, withFields } from '../shared/fields.js';
import { createId } from './api.js';
import { isTyping, make, setText } from './dom.js';
import { resizeImage } from './image-handler.js';
import { createChoice } from './parts.js';
import { followText, movePhoto, placeOf } from './photo-places.js';
import { photoAddress } from './pieces.js';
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

const explainUnreadable = (name) =>
  /\.hei[cf]$/i.test(name)
    ? `${name} is an iPhone photo that this computer cannot open. Add it from the phone instead.`
    : `${name} is not a photo we can use. Choose a different one, or email it to the editor.`;

const explainFailure = ({ name }, { isUnreadable, reason }) => {
  if (isUnreadable) return explainUnreadable(name);
  if (reason === 'not-saved') return `${name} was not added, because the article could not be saved yet. Try again in a minute.`;
  if (reason === 'too-many-today') return 'No more photos can be added today. Try again tomorrow, or email them to the editor.';
  if (reason === 'too-many-photos') return `This article already has as many photos as it can hold, so ${name} was not added.`;
  return reason ? `${name} could not be added.` : `${name} was not added, because the internet connection has a problem. Try again in a minute.`;
};

const DETAIL_BUTTONS = [
  ['Move up', (name) => `Move up ${name} in the text`],
  ['Move down', (name) => `Move down ${name} in the text`],
  ['Take out', (name) => `Take out ${name}`],
];

const SHOWN_SIZES = { large: 'Full width', small: 'Small, beside the text' };

const describeEnd = (isSmall, step) => {
  if (step < 0) return 'The photo is already at the top.';
  return isSmall ? 'A small photo stands beside the text, so it cannot go below it.' : 'The photo is already at the end.';
};

const describePlace = (place, count) => (place === 0 ? 'The photo is now above the text.' : `The photo is now after paragraph ${place} of ${count}.`);

// "readBlocks" answers with the paragraphs of the text that the photos belong to.
export function createPhotoList({ store, ensureCreated, readBlocks, hasSizes = false, onArticle, onChange }) {
  const id = `photos-${createId()}`;
  const items = new Map();
  let photos = [];
  let blocks = [];
  // Where the photos stood before the text around them changed. When the same text is back, they return there.
  const earlierPlaces = new Map();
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

  // What was said about the place of a photo no longer holds once something around it has moved.
  const forgetPlaces = () => items.forEach(({ say: sayHere }) => sayHere?.(''));

  // The photos stay beside the same words when the text changes. While it is empty, the text before still counts.
  const follow = (now) => {
    if (!now.length || isSame(now, blocks)) return;
    const places = earlierPlaces.get(JSON.stringify(now));
    const next = places
      ? photos.map((photo) => (places.has(photo.id) ? { ...photo, place: places.get(photo.id) } : photo))
      : followText(photos, blocks, now);
    if (!isSame(next, photos)) earlierPlaces.set(JSON.stringify(blocks), new Map(photos.map(({ id: photoId, place }) => [photoId, place])));
    if (now.length !== blocks.length) forgetPlaces();
    photos = next;
    blocks = now;
  };

  const beginWith = (next) => {
    photos = next;
    blocks = readBlocks();
    earlierPlaces.clear();
  };

  const describe = (photoId, changes) => {
    photos = photos.map((photo) => (photo.id === photoId ? { ...photo, ...changes } : photo));
    onChange();
  };

  const change = async (method, rest, body) => {
    const article = await ensureCreated();
    if (!article) throw Object.assign(new Error('The article these photos belong to is not saved.'), { reason: 'not-saved' });
    onArticle(await store.change(method, article.id, `/photos${rest}`, body));
    onChange();
  };

  const takeOut = async (photo, sayHere) => {
    try {
      takenOut = [...takenOut, { ...find(photo.id), at: photos.findIndex((other) => other.id === photo.id) }];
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
      [...items.get(photo.id).element.querySelectorAll('button')].at(-1).focus({ preventScroll: true });
    } catch {
      sayHere('The photo could not be put back. Check your internet connection and try again.', true);
    }
  };

  const createItem = (photo) => {
    const status = make('p', { className: 'message', role: 'status' });
    const sayHere = sayIn(status);
    const move = (step) => () => {
      follow(readBlocks());
      const count = blocks.length;
      const { passed, photos: next } = movePhoto(photos, photo.id, step, count);
      forgetPlaces();
      if (passed === undefined) return sayHere(describeEnd(find(photo.id).size === 'small', step));
      photos = next;
      earlierPlaces.clear();
      onChange();
      if (passed) return sayHere(`The photo is now ${step < 0 ? 'above' : 'below'} photo ${photos.findIndex((other) => other.id === passed) + 1}.`);
      return sayHere(describePlace(placeOf(find(photo.id), count), count));
    };
    const actions = [move(-1), move(1), () => takeOut(photo, sayHere)];
    const label = make('span');
    const caption = make('textarea', { rows: 2, maxLength: LONGEST.caption, value: photo.caption, oninput: () => describe(photo.id, { caption: caption.value }) });
    const buttons = DETAIL_BUTTONS.map(([text], i) => make('button', { type: 'button', className: 'button', onclick: actions[i], 'data-repeats': i < 2 }, text));
    const sizes = hasSizes && createChoice('Size', SHOWN_SIZES, (size) => describe(photo.id, { size }));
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
        if (sizes) sizes.select(find(photo.id).size || 'large');
      },
      say: sayHere,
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
    const { blob, width, height } = await shrink(file).catch((error) => { throw Object.assign(error, { isUnreadable: true }); });
    const before = photos.map((photo) => photo.id);
    await change('POST', `?width=${width}&height=${height}`, blob);
    const added = photos.find((photo) => !before.includes(photo.id));
    if (!added) return { repeat: `${file.name} is here already, so it was not added again.` };
    if (details) {
      describe(added.id, details);
      render();
    }
    return { added };
  };

  // The details, a place and a caption for each file, are known when the photos come out of a Word file.
  const addOneByOne = async (files, details) => {
    const results = [];
    for (const [i, file] of files.entries()) {
      say(`Adding ${files.length > 1 ? `photo ${i + 1} of ${files.length}` : 'your photo'}…`);
      results.push(await addFile(file, details[i]).catch((error) => ({ problem: explainFailure(file, error) })));
    }
    const [problems, repeats, added] = ['problem', 'repeat', 'added'].map((name) => results.map((result) => result[name]).filter(Boolean));
    const notes = [...problems, ...repeats];
    say(notes.length ? notes.join(' ') : `${plural(added.length, 'photo')} added.`, problems.length > 0);
    if (added.length && !details.length && !isTyping()) list.querySelector(`[data-photo="${added.at(-1).id}"] textarea`)?.focus();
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
    follow,
    // Shows the photos of a record. What was typed here about a photo stays, except for the named fields.
    show(next, names = []) {
      const typed = Object.entries(photoFields(photos)).filter(([name]) => !names.includes(name));
      beginWith(withFields({ photos: next }, Object.fromEntries(typed)).photos);
      render();
    },
    restore(fields) {
      beginWith(withFields({ photos }, fields).photos);
      render();
    },
  };
}
