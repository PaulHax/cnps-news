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

// Saved work must never be answered from a cache, on the device or on the way to it.
export const reply = (value, { status = 200, headers = {} } = {}) =>
  Response.json(value, { status, headers: { ...SAFETY, 'cache-control': 'private, no-store', ...headers } });

// A photo never changes once stored, so each copy of an email does not have to fetch it from the store again.
export const replyWithPhoto = (bytes) =>
  new Response(bytes, {
    headers: { ...SAFETY, 'content-type': 'image/jpeg', 'cache-control': FOREVER, 'netlify-cdn-cache-control': `${FOREVER}, durable` },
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
