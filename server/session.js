import { createHmac, timingSafeEqual } from 'node:crypto';
import { isId } from './ids.js';

const EDITOR_COOKIE = 'editor';
const MINE_COOKIE = 'my-articles';
const MAX_MINE = 60;
// Browsers keep a cookie for at most 400 days.
const COOKIE_SECONDS = 400 * 24 * 60 * 60;

const readCookie = (request, name) =>
  (request.headers.get('cookie') || '')
    .split(/;\s*/)
    .find((pair) => pair.startsWith(`${name}=`))
    ?.slice(name.length + 1);

const cookie = (name, value, { isSecure, seconds = COOKIE_SECONDS }) =>
  [`${name}=${value}`, 'Path=/', `Max-Age=${seconds}`, 'HttpOnly', 'SameSite=Strict', ...(isSecure ? ['Secure'] : [])].join('; ');

const sign = (password, text) => createHmac('sha256', password).update(text).digest('hex');

const isSame = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// The password is the signing key, so changing it signs every computer out.
export const createSession = ({ password, isSecure, now }) => ({
  passwordMatches: (attempt) => isSame(sign(password, String(attempt)), sign(password, password)),
  signIn() {
    const expires = String(now() + COOKIE_SECONDS * 1000);
    return cookie(EDITOR_COOKIE, `${expires}.${sign(password, expires)}`, { isSecure });
  },
  signOut: () => cookie(EDITOR_COOKIE, '', { isSecure, seconds: 0 }),
  isEditor(request) {
    const [expires, signature] = (readCookie(request, EDITOR_COOKIE) || '').split('.');
    return Boolean(password && signature) && Number(expires) > now() && isSame(signature, sign(password, expires));
  },
});

// A cookie set by the server lasts, while Safari clears what a page stores by itself after a week without a visit.
export const createMemory = ({ isSecure }) => {
  const read = (request) => (readCookie(request, MINE_COOKIE) || '').split('.').filter(isId);
  return {
    read,
    add: (request, id) => cookie(MINE_COOKIE, [id, ...read(request).filter((other) => other !== id)].slice(0, MAX_MINE).join('.'), { isSecure }),
    clear: () => cookie(MINE_COOKIE, '', { isSecure, seconds: 0 }),
  };
};
