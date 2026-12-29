import { fingerprint, isSame, photoFields, withFields } from '../shared/fields.js';
import { followText, isSidePhoto, movePhoto, placeOf } from '../shared/photo-places.js';
import { createId } from './api.js';
import { cleanCaption } from './article.js';
import { isTyping, make, setText } from './dom.js';
import { resizeImage } from './image-handler.js';
import { createChoice } from './parts.js';
import { blocksOf, photoAddress } from './pieces.js';
import { plural } from './text.js';
import { createWritingBox } from './writing-box.js';

// The first size is twice the width of the newsletter's column, and the height is twice that of the tallest photo in it,
// so photos stay sharp on modern screens. Photos full of leaves and grass hardly shrink, and every reader fetches them,
// so those are stored smaller.
const SIZES = [{ width: 1120, quality: 0.8 }, { width: 1120, quality: 0.65 }, { width: 900, quality: 0.65 }, { width: 700, quality: 0.6 }];
const HEIGHT = 1200;
const LARGEST_BYTES = 200 * 1024;

async function shrink(file) {
  for (const { width, quality } of SIZES) {
    const picture = await resizeImage(file, width, quality, HEIGHT);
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

const SHOWN_SIZES = { large: 'Full width', medium: '300px, beside the text', small: '200px, beside the text' };

// With these the whole article can no longer be changed, or not before the password is given again.
const LASTING_REASONS = ['published', 'not-found', 'sign-in'];

const describeEnd = (isSide, step) => {
  if (step < 0) return 'The photo is already at the top.';
  return isSide ? 'A photo beside the text cannot go below it.' : 'The photo is already at the end.';
};

const describePlace = (place, count) => (place === 0 ? 'The photo is now above the text.' : `The photo is now after paragraph ${place} of ${count}.`);

// "readBlocks" answers with the paragraphs of the text that the photos belong to.
export function createPhotoList({ store, ensureCreated, readBlocks, hasSizes = false, onArticle, onChange, onRefused }) {
  const id = `photos-${createId()}`;
  const items = new Map();
  let photos = [];
  let blocks = [];
  // Where the photos stood in every text that was here. When the same text is back, they return there.
  const earlierPlaces = new Map();
  let takenOut = [];
  // What is known about photos that are on their way.
  let coming = [];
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

  const find = (photoId, among = photos) => among.find((photo) => photo.id === photoId);

  // What was said about the place of a photo no longer holds once something around it has moved.
  const forgetPlaces = () => items.forEach(({ say: sayHere }) => sayHere?.(''));

  const carry = (among, from, to) => {
    const places = earlierPlaces.get(fingerprint(to));
    return followText(among, from, to).map((photo) => ({ ...photo, place: places?.get(photo.id) ?? photo.place }));
  };

  // Where an earlier version of a text stood beside it until now, the photos of that version go over to the same words of the new one.
  // Those that came with the new one, which then stood at the end, are beside their words already.
  const carryOver = (among, earlier, now) => {
    const start = blocks.length - now.length;
    const placesThen = earlierPlaces.get(fingerprint(earlier));
    const isOld = ({ id: photoId, place }) => place < start || (placesThen?.has(photoId) ?? place < start + 1);
    const old = carry(carry(among.filter(isOld), blocks, earlier), earlier, now);
    const others = followText(among.filter((photo) => !isOld(photo)), blocks.map((block, i) => (i < start ? '' : block)), now);
    return among.map(({ id: photoId }) => find(photoId, [...old, ...others]));
  };

  // The photos stay beside the same words when the text changes, and so do those that may be put back or are on their way.
  // While it is empty, the text before still counts.
  const follow = (now, earlier) => {
    if (!now.length || isSame(now, blocks)) return;
    const next = [photos, takenOut, coming].map((among) => (earlier ? carryOver(among, earlier, now) : carry(among, blocks, now)));
    earlierPlaces.set(fingerprint(blocks), new Map([...photos, ...takenOut].map(({ id: photoId, place }) => [photoId, place])));
    if (now.length !== blocks.length) forgetPlaces();
    [photos, takenOut, coming] = next;
    blocks = now;
  };

  // Takes over photos whose places are counted in the text that is on the page by now.
  const beginWith = (next) => {
    const now = readBlocks();
    const isNewText = now.length > 0 && !isSame(now, blocks);
    const isMoved = photos.some(({ id: photoId, place }) => find(photoId, next) && !isSame(find(photoId, next).place, place));
    if (isNewText || isMoved) earlierPlaces.clear();
    if (isNewText) {
      [takenOut, coming] = [takenOut, coming].map((among) => followText(among, blocks, now));
      blocks = now;
    }
    photos = next;
    // One that was taken out can come back with an earlier version, or from another device.
    takenOut = takenOut.filter(({ id: photoId }) => !find(photoId));
  };

  const describe = (photoId, changes) => {
    photos = photos.map((photo) => (photo.id === photoId ? { ...photo, ...changes } : photo));
    onChange();
  };

  // The words can go on changing until the server has answered, so "onAnswer" is the time to look at them once more.
  const change = async (method, rest, body, onAnswer = () => {}) => {
    const article = await ensureCreated();
    if (!article) throw Object.assign(new Error('The article these photos belong to is not saved.'), { reason: 'not-saved' });
    const answer = await store.change(method, article.id, `/photos${rest}`, body).catch((error) => {
      if (LASTING_REASONS.includes(error.reason)) onRefused(error);
      throw error;
    });
    follow(readBlocks());
    onAnswer();
    onArticle(answer);
    onChange();
  };

  const takeOut = async (photo, sayHere) => {
    follow(readBlocks());
    const start = blocks;
    const at = photos.findIndex((other) => other.id === photo.id);
    const aside = photos[at];
    // The answer to a save can come first, and then the photo is no longer among the others.
    const keepAside = () => {
      const [last] = find(photo.id) ? [find(photo.id)] : followText([aside], start, blocks);
      takenOut = [...takenOut.filter((other) => other.id !== photo.id), { ...last, at }];
    };
    try {
      await change('DELETE', `/${photo.id}`, undefined, keepAside);
      if (!isTyping()) list.querySelector(`[data-photo="${photo.id}"].is-out button`)?.focus();
    } catch {
      sayHere('The photo could not be taken out. Check your internet connection and try again.', true);
    }
  };

  const putBack = async (photoId, sayHere) => {
    let place;
    const readPlace = () => { ({ place } = find(photoId, [...takenOut, ...photos])); };
    try {
      await change('PUT', `/${photoId}`, find(photoId, takenOut), readPlace);
      // The server may not have the text yet in which the place is counted here.
      describe(photoId, { place });
      render();
      say('The photo is back.');
      if (!isTyping()) [...items.get(photoId).element.querySelectorAll('button')].at(-1).focus({ preventScroll: true });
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
      if (passed === undefined) return sayHere(describeEnd(isSidePhoto(find(photo.id).size), step));
      photos = next;
      earlierPlaces.clear();
      onChange();
      if (passed) return sayHere(`The photo is now ${step < 0 ? 'above' : 'below'} photo ${photos.findIndex((other) => other.id === passed) + 1}.`);
      return sayHere(describePlace(placeOf(find(photo.id), count), count));
    };
    const actions = [move(-1), move(1), () => takeOut(photo, sayHere)];
    const caption = createWritingBox({
      label: '',
      hint: 'Who or what is in it, and who took it?',
      isInline: true,
      onChange: () => describe(photo.id, { caption: caption.getHTML() }),
    });
    caption.setHTML(photo.caption);
    const buttons = DETAIL_BUTTONS.map(([text], i) => make('button', { type: 'button', className: 'button', onclick: actions[i], 'data-repeats': i < 2 }, text));
    const sizes = hasSizes && createChoice('Size', SHOWN_SIZES, (size) => describe(photo.id, { size }));
    const picture = make('img', { src: photoAddress(photo), alt: '' });
    return {
      element: make('li', { className: 'photo-item', 'data-photo': photo.id },
        picture,
        make('div', {},
          caption.element,
          make('div', { className: 'buttons' }, buttons),
          sizes && sizes.element,
          status)),
      update(i) {
        const name = `photo ${i + 1}`;
        caption.setLabel(`Caption for ${name}`);
        picture.alt = name;
        buttons.forEach((el, j) => el.setAttribute('aria-label', DETAIL_BUTTONS[j][1](name)));
        const saved = cleanCaption(find(photo.id).caption);
        if (caption.getHTML() !== saved) caption.setHTML(saved);
        if (sizes) sizes.select(find(photo.id).size);
      },
      say: sayHere,
    };
  };

  const createTakenOutItem = (photo) => {
    const status = make('p', { className: 'message', role: 'status' });
    const back = make('button', { type: 'button', className: 'button', onclick: () => putBack(photo.id, sayIn(status)) }, 'Put the photo back');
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

  const addFile = async (file, expected) => {
    const { blob, width, height } = await shrink(file).catch((error) => { throw Object.assign(error, { isUnreadable: true }); });
    const before = photos.map((photo) => photo.id);
    await change('POST', `?width=${width}&height=${height}`, blob);
    const added = photos.find((photo) => !before.includes(photo.id));
    if (!added) return { repeat: `${file.name} is here already, so it was not added again.` };
    if (expected) {
      follow(readBlocks());
      const { place, caption } = find(expected.id, coming);
      describe(added.id, { place, caption });
      render();
    }
    return { added };
  };

  const addOneByOne = async (files, expected) => {
    const results = [];
    for (const [i, file] of files.entries()) {
      say(`Adding ${files.length > 1 ? `photo ${i + 1} of ${files.length}` : 'your photo'}…`);
      results.push(await addFile(file, expected[i]).catch((error) => ({ problem: explainFailure(file, error) })));
    }
    coming = coming.filter(({ id: expectedId }) => !find(expectedId, expected));
    const [problems, repeats, added] = ['problem', 'repeat', 'added'].map((name) => results.map((result) => result[name]).filter(Boolean));
    const notes = [...problems, ...repeats];
    say(notes.length ? notes.join(' ') : `${plural(added.length, 'photo')} added.`, problems.length > 0);
    if (added.length && !expected.length && !isTyping()) list.querySelector(`[data-photo="${added.at(-1).id}"] [contenteditable="true"]`)?.focus();
    return problems;
  };

  // The details, a place and a caption for each file, are known when the photos come out of a Word file.
  function addFiles(files, details = []) {
    if (!files.length) return adding;
    picker.value = '';
    follow(readBlocks());
    const expected = details.map((known) => ({ ...known, id: createId() }));
    coming = [...coming, ...expected];
    countAdding += 1;
    adding = adding
      .then(async (earlier) => {
        const problems = await addOneByOne(files, expected);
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
      item.querySelector('[contenteditable="true"]').focus({ preventScroll: true });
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
    // Places that were counted in another text are carried over to the one that is on the page by now.
    show(record, names = []) {
      const now = readBlocks();
      const typed = Object.entries(photoFields(followText(photos, blocks, now))).filter(([name]) => !names.includes(name));
      beginWith(withFields({ photos: followText(record.photos, blocksOf(record.body), now) }, Object.fromEntries(typed)).photos);
      render();
    },
    // For fields that were kept together with the text that is on the page by now.
    restore(fields) {
      beginWith(withFields({ photos: followText(photos, blocks, readBlocks()) }, fields).photos);
      render();
    },
  };
}
