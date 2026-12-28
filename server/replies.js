export class Refusal extends Error {
  constructor(status, reason, details = {}) {
    super(reason);
    this.status = status;
    this.details = details;
  }
}

export const refuse = (status, reason, details) => {
  throw new Refusal(status, reason, details);
};

const SAFETY = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN' };
const FOREVER = 'public, max-age=31536000, immutable';
const A_WEEK = 'public, max-age=604800, durable';
const MAX_BYTES = 4_000_000;

// Saved work must never be answered from a cache, on the device or on the way to it.
export const reply = (value, { status = 200, headers = {} } = {}) =>
  Response.json(value, { status, headers: { ...SAFETY, 'cache-control': 'private, no-store', ...headers } });

// Netlify's functions answer with at most 6 MB. This takes as many of the first records as fit, and always one.
export const takeFitting = (list) => {
  const ends = list.reduce((sums, record) => [...sums, (sums.at(-1) || 0) + Buffer.byteLength(JSON.stringify(record))], []);
  return list.slice(0, Math.max(1, ends.filter((end) => end <= MAX_BYTES).length));
};

// A photo never changes once stored, so each copy of an email does not have to fetch it from the store again.
// Netlify's own copy lasts only a week, so that a photo that was deleted for good does not stay for long.
export const replyWithPhoto = (bytes) =>
  new Response(bytes, {
    headers: { ...SAFETY, 'content-type': 'image/jpeg', 'cache-control': FOREVER, 'netlify-cdn-cache-control': A_WEEK },
  });

export async function readJSON(request, maxBytes = 1_000_000) {
  const text = await request.text();
  if (text.length > maxBytes) refuse(413, 'too-long');
  try {
    const value = JSON.parse(text || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    // Reported below, the same way as any other request this page would never send.
  }
  return refuse(400, 'not-understood');
}

export async function readPhoto(request, maxBytes) {
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > maxBytes) refuse(413, 'too-large');
  const [first, second, third] = new Uint8Array(bytes, 0, Math.min(3, bytes.byteLength));
  if (first !== 0xff || second !== 0xd8 || third !== 0xff) refuse(415, 'not-a-photo');
  return bytes;
}
