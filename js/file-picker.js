import { createId } from './api.js';
import { make } from './dom.js';

// Files that cannot be read can still be chosen, because the page then says what to do instead.
const OFFERED_FILES = '.docx,.doc,.txt,.rtf,.odt,.pages,.pdf';

// The owner reads the file and answers with what to say about it. Whatever else it shows goes in "result".
export function createFilePicker(onFile, { text = 'Use a Word file', accept = OFFERED_FILES, result = null } = {}) {
  const id = `file-${createId()}`;
  const message = make('p', { className: 'message', role: 'status' });
  const input = make('input', {
    type: 'file', id, accept, className: 'visually-hidden',
    async onchange() {
      const [file] = input.files;
      input.value = '';
      if (!file) return;
      say(`Reading ${file.name}…`);
      await onFile(file).then(say, (error) => say(error.message, true));
      element.scrollIntoView({ block: 'nearest' });
    },
  });
  const say = (text, isProblem = false) => {
    message.textContent = text;
    message.classList.toggle('error', isProblem);
  };
  const element = make('div', { className: 'file-picker' },
    make('div', { className: 'buttons' }, input, make('label', { className: 'button', htmlFor: id }, text)),
    message,
    result);
  return element;
}
