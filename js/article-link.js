const HASH_PREFIX = '#article=';

const pipe = (bytes, transform) =>
  new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer();

const toBase64Url = (buffer) =>
  btoa(Array.from(new Uint8Array(buffer), (byte) => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const fromBase64Url = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));

// The article travels in the URL hash, which browsers never send to the server.
export async function createArticleLink(article, baseUrl) {
  const json = new TextEncoder().encode(JSON.stringify(article));
  const packed = await pipe(json, new CompressionStream('deflate-raw'));
  return new URL(`/${HASH_PREFIX}${toBase64Url(packed)}`, baseUrl).href;
}

export const hasArticle = (hash) => hash.startsWith(HASH_PREFIX);

export async function readArticle(hash) {
  const packed = fromBase64Url(hash.slice(HASH_PREFIX.length));
  const json = await pipe(packed, new DecompressionStream('deflate-raw'));
  const { title, author, body } = JSON.parse(new TextDecoder().decode(json));
  return { title: String(title), author: String(author), body: String(body) };
}
