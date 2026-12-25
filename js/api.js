import { ID_LENGTH, ID_LETTERS } from '../shared/fields.js';

export class Refusal extends Error {
  constructor(status, data) {
    super(data.reason || `The server answered ${status}`);
    this.status = status;
    this.reason = data.reason;
    this.data = data;
  }
}

// Trying again helps when the request never arrived, the server had trouble, or Netlify asks for a pause, which it does without a reason.
export const isWorthRetrying = (error) => !(error instanceof Refusal) || error.status >= 500 || (error.status === 429 && !error.reason);

// New things get their id here, so that asking for the same one twice, because the first answer was lost, does not make two.
export const createId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(ID_LENGTH)), (byte) => ID_LETTERS[byte % ID_LETTERS.length]).join('');

const TEXT_WAIT_MS = 30_000;
const PHOTO_WAIT_MS = 180_000;
// Browsers refuse larger requests from a page that is closing.
const LARGEST_LAST_REQUEST = 60_000;

export async function call(method, path, body) {
  const isFile = body instanceof Blob;
  const content = isFile || !body ? body : new Blob([JSON.stringify(body)], { type: 'application/json' });
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), isFile ? PHOTO_WAIT_MS : TEXT_WAIT_MS);
  const response = await fetch(path, {
    method,
    body: content,
    signal: giveUp.signal,
    // The page may be closing, and the request then carries on without it.
    keepalive: document.visibilityState === 'hidden' && (content?.size || 0) < LARGEST_LAST_REQUEST,
  }).finally(() => clearTimeout(timer));
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Refusal(response.status, data);
  return data;
}
