// Used by the pages and by the server, which have to agree on how an article's words are named and compared, and how long they may be.

export const PHOTO_DETAILS = ['caption', 'place', 'size'];

export const LONGEST = {
  title: 300,
  subtitle: 300,
  when: 500,
  where: 500,
  leader: 500,
  signUp: 2000,
  readMore: 2000,
  author: 200,
  contact: 300,
  note: 5000,
  answer: 5000,
  body: 100_000,
  caption: 1000,
};

export const LONGEST_QUESTION = 5000;

export const LONGEST_SETTINGS = { helpName: 200, helpPhone: 200, helpEmail: 200, deadline: 200 };

export const ID_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const ID_LENGTH = 20;

const nameDetail = (detail, id) => `${detail} ${id}`;

// Every detail of a photo is a field of its own, named like "caption k3x7…", so that two captions typed on two devices both stay.
export const photoFields = (photos) =>
  Object.fromEntries(photos.flatMap((photo) => PHOTO_DETAILS.map((detail) => [nameDetail(detail, photo.id), photo[detail]])));

const findPhoto = ({ photos = [] }, id) => photos.find((photo) => photo.id === id);

export const isPhotoField = (name) => name.includes(' ');

export const isPlace = (name) => name.startsWith('place ');

export function readField(record, name) {
  const [detail, id] = name.split(' ');
  return id ? findPhoto(record, id)?.[detail] : record[detail];
}

export const hasField = (record, name) => {
  const [detail, id] = name.split(' ');
  return id ? PHOTO_DETAILS.includes(detail) && Boolean(findPhoto(record, id)) : Object.hasOwn(record, detail);
};

export function withFields(record, fields) {
  const names = Object.keys(fields);
  const describe = (photo) => ({
    ...photo,
    ...Object.fromEntries(PHOTO_DETAILS.filter((detail) => nameDetail(detail, photo.id) in fields).map((detail) => [detail, fields[nameDetail(detail, photo.id)]])),
  });
  return {
    ...record,
    ...Object.fromEntries(names.filter((name) => !isPhotoField(name)).map((name) => [name, fields[name]])),
    ...(names.some(isPhotoField) ? { photos: record.photos.map(describe) } : {}),
  };
}

export const isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Every open page numbers what it sends, and what is sent again keeps its number. A record remembers the last number from each page.
// That tells a repeated request from a new one, and tells a page that was closed too early whether its last words have arrived.
export const hasArrived = ({ arrived = {} }, { page, count }) => arrived[page] >= count;

// A short stand-in for a value (cyrb53). A page sends it along to say which words it has seen, instead of the words themselves.
export function fingerprint(value) {
  const text = JSON.stringify(value) ?? '';
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// The place of a photo is a number of paragraphs, so it only means something together with the text it was counted in.
export const fingerprintOf = (record, name) => fingerprint(isPlace(name) ? [readField(record, name), record.body] : readField(record, name));
