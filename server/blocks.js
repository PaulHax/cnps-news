const TAG = /<(\/?)(p|h3|ul|ol|blockquote|hr)\b[^<>]*>/gi;

// The paragraphs, headings and lists of a cleaned text, one by one, with whatever is inside them.
export function blocksOf(html) {
  const blocks = [];
  let depth = 0;
  let start = 0;
  for (const { 0: tag, 1: slash, 2: name, index } of html.matchAll(TAG)) {
    if (!depth) start = index;
    if (slash) depth = Math.max(depth - 1, 0);
    else if (name.toLowerCase() !== 'hr') depth += 1;
    if (!depth) blocks.push(html.slice(start, index + tag.length));
  }
  return blocks;
}
