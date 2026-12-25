import { describeContact } from './checks.js';
import { make } from './dom.js';
import { button, link, paragraph, row } from './parts.js';

export const linkTo = ({ id }) => `${location.origin}/article#${id}`;

const createCopyButton = (text, words) => {
  const message = make('p', { className: 'message', role: 'status' });
  const copy = async () => {
    await navigator.clipboard.writeText(words);
    message.textContent = 'It is copied. You can paste it anywhere.';
  };
  return { copyButton: button(text, copy), message };
};

// Not everybody has an email program that a link can open, so the words can also be copied.
export function createMailPanel({ contact = '', subject, words }) {
  const { email } = describeContact(contact);
  const { copyButton, message } = createCopyButton('Copy these words', words);
  return make('div', { className: 'panel' },
    email && paragraph(`To: ${email}`),
    make('p', { className: 'quoted' }, words),
    row(
      link('Put them in an email', `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(words)}`, 'primary'),
      copyButton),
    message);
}
