import { createHash, randomBytes } from 'node:crypto';
import { ID_LENGTH, ID_LETTERS } from '../shared/fields.js';

const spell = (bytes) => Array.from(bytes.subarray(0, ID_LENGTH), (byte) => ID_LETTERS[byte % ID_LETTERS.length]).join('');

export const newId = () => spell(randomBytes(ID_LENGTH));

// The same content always gets the same id.
export const idOf = (...parts) =>
  spell(parts.reduce((hash, part) => hash.update(typeof part === 'string' ? part : new Uint8Array(part)), createHash('sha256')).digest());

export const isId = (text) => typeof text === 'string' && /^[a-z0-9]{20}$/.test(text);
