// What only the editor reads. When two places have different words in one of these, nobody has to choose: both stay, one after the other.
const SEPARATORS = { contact: ', ', note: '\n\n', answer: '\n\n' };

export const isJoined = (name) => name in SEPARATORS;

export function joinWords(name, mine, theirs) {
  const [here, there] = [mine, theirs].map((text) => text.trim());
  if (here.includes(there)) return mine;
  return there.includes(here) ? theirs : `${here}${SEPARATORS[name]}${there}`;
}
