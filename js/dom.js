export const byId = (id) => document.getElementById(id);

const setProperty = (el, [name, value]) => {
  if (value === undefined || value === null || value === false) return;
  if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
  else if (name in el && !name.includes('-') && name !== 'list') el[name] = value;
  else el.setAttribute(name, value === true ? '' : value);
};

// Text is always added as text, so names and titles typed by other people cannot become markup.
export function make(tagName, properties = {}, ...children) {
  const el = document.createElement(tagName);
  Object.entries(properties).forEach((property) => setProperty(el, property));
  el.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return el;
}

export const show = (el, isVisible) => {
  el.hidden = !isVisible;
};

// Some browsers end a step of Undo whenever anything on the page is replaced, even by the same words.
export const setText = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};
