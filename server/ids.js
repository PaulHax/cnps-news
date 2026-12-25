import { createHash, randomBytes } from 'node:crypto';

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const LENGTH = 20;

const spell = (bytes) => Array.from(bytes.subarray(0, LENGTH), (byte) => LETTERS[byte % LETTERS.length]).join('');

export const newId = () => spell(randomBytes(LENGTH));

// The same content always gets the same id.
export const idOf = (...parts) =>
  spell(parts.reduce((hash, part) => hash.update(typeof part === 'string' ? part : new Uint8Array(part)), createHash('sha256')).digest());

export const isId = (text) => typeof text === 'string' && /^[a-z0-9]{20}$/.test(text);
