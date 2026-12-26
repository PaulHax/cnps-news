import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { API_PATHS, createApi } from '../server/api.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
// Only this computer can open the site. HOST=0.0.0.0 lets a phone on the same network in as well.
const HOST = process.env.HOST || 'localhost';
const EDITOR_PASSWORD = process.env.EDITOR_PASSWORD || 'practice';
const DATA_DIR = process.env.DATA_DIR || join(ROOT, '.data');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

const isHidden = (pathname) => pathname.split(/[\\/]/).some((name) => name.startsWith('.'));

const readStatic = async (pathname) => {
  const path = normalize(join(ROOT, pathname));
  if (!path.startsWith(ROOT) || isHidden(pathname)) return null;
  for (const candidate of [path, `${path}.html`]) {
    const body = await readFile(candidate).catch(() => null);
    if (body) return { body, type: TYPES[extname(candidate)] || 'application/octet-stream' };
  }
  return null;
};

const serveStatic = async (pathname) => {
  // The same as in netlify.toml.
  if (pathname === '/') return new Response(null, { status: 302, headers: { location: '/article' } });
  const file = await readStatic(decodeURIComponent(pathname));
  return file
    ? new Response(file.body, { headers: { 'content-type': file.type, 'cache-control': 'no-cache' } })
    : new Response('Page not found', { status: 404 });
};

// The local storage server checks a condition and then writes, so two writes at the same moment could both pass,
// and a list made during a write can leave something out. Each site takes its own turns.
const createTurns = () => {
  let last = Promise.resolve();
  const isList = (url) => new URL(url).searchParams.has('prefix');
  return (url, options) => {
    if (options?.method === 'get' && !isList(url)) return fetch(url, options);
    const turn = last.then(() => fetch(url, options));
    last = turn.catch(() => {});
    return turn;
  };
};

const toRequest = (incoming, url) =>
  new Request(url, {
    method: incoming.method,
    headers: Object.entries(incoming.headers).map(([name, value]) => [name, String(value)]),
    ...(['GET', 'HEAD'].includes(incoming.method) ? {} : { body: Readable.toWeb(incoming), duplex: 'half' }),
  });

const send = async (outgoing, response) => {
  const cookies = response.headers.getSetCookie();
  outgoing.writeHead(response.status, { ...Object.fromEntries(response.headers), ...(cookies.length ? { 'set-cookie': cookies } : {}) });
  outgoing.end(Buffer.from(await response.arrayBuffer()));
};

const token = randomUUID();
const blobs = new BlobsServer({ directory: DATA_DIR, token });
const { port: blobsPort } = await blobs.start();
const blobsUrl = `http://localhost:${blobsPort}`;
const turns = new Map();

const turnsOf = (name) => {
  if (!turns.has(name)) turns.set(name, createTurns());
  return turns.get(name);
};

// Tests set this cookie so that each one starts with an empty site of its own.
const storeName = (request) => request.headers.get('cookie')?.match(/practice-site=([\w-]+)/)?.[1] || 'practice';

const isForApi = (pathname) => API_PATHS.some((path) => pathname.startsWith(path.slice(0, -1)));

const answer = (request, address) => {
  const { pathname } = new URL(request.url);
  if (!isForApi(pathname)) return serveStatic(pathname);
  const name = storeName(request);
  const store = getStore({
    name,
    consistency: 'strong',
    siteID: 'local',
    token,
    edgeURL: blobsUrl,
    uncachedEdgeURL: blobsUrl,
    fetch: turnsOf(name),
  });
  return createApi({ store, editorPassword: EDITOR_PASSWORD, isSecure: false, address })(request);
};

// Idle connections stay open. A request that is sent at the moment at which one is closed would be lost.
const server = createServer({ keepAliveTimeout: 0 }, async (incoming, outgoing) => {
  try {
    const request = toRequest(incoming, new URL(`http://${incoming.headers.host}${incoming.url}`));
    await send(outgoing, await answer(request, incoming.socket.remoteAddress));
  } catch (error) {
    console.error(error);
    outgoing.writeHead(500).end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Writers:  http://localhost:${PORT}/article`);
  console.log(`Editor:   http://localhost:${PORT}/newsletter   (password: ${EDITOR_PASSWORD})`);
});
