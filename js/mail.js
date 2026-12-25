import { describeContact } from './checks.js';
import { make } from './dom.js';
import { button, link, paragraph, row } from './parts.js';

export const linkTo = ({ id }) => `${location.origin}/article#${id}`;

// Not everybody has an email program that a link can open, so the words can also be copied.
export function createMailPanel({ contact = '', subject, words }) {
  const { email } = describeContact(contact);
  const copy = async (event, say) => {
    await navigator.clipboard.writeText(words);
    say('It is copied. You can paste it anywhere.');
  };
  return make('div', { className: 'panel' },
    email && paragraph(`To: ${email}`),
    make('p', { className: 'quoted' }, words),
    row(
      link('Put them in an email', `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(words)}`, 'primary'),
      button('Copy these words', copy)));
}
