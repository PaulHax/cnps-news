import { crc32 } from 'node:zlib';
import { test as base, expect as baseExpect } from '@playwright/test';
import { fingerprintOf, photoFields } from '../shared/fields.js';

// How long a step takes depends on the computer, so only a whole test has a limit, which ends one that hangs.
export const expect = baseExpect.configure({ timeout: 0 });
const LIMIT_MS = 180_000;

const PASSWORD = 'practice';

const enterSite = (context, site, baseURL) => context.addCookies([{ name: 'practice-site', value: site, url: baseURL }]);

export const test = base.extend({
  // Every test gets an empty site of its own.
  site: async ({}, use, testInfo) => {
    testInfo.setTimeout(LIMIT_MS);
    await use(`${testInfo.testId}-${Date.now()}`);
  },

  context: async ({ context, site, baseURL }, use) => {
    await enterSite(context, site, baseURL);
    await use(context);
  },

  // Another computer or phone, or another person, on the same site.
  openDevice: async ({ browser, site, baseURL }, use) => {
    const contexts = [];
    await use(async (options = {}) => {
      const context = await browser.newContext({ baseURL, ...options });
      contexts.push(context);
      await enterSite(context, site, baseURL);
      return context.newPage();
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
});

// Like a browser that is set to forget whatever a site asks it to remember.
export const refuseCookies = (context) =>
  context.route('**/api/**', async (route) => {
    const response = await route.fetch();
    await context.clearCookies({ name: /^(?!practice-site$)/ });
    const { 'set-cookie': refused, ...headers } = response.headers();
    await route.fulfill({ response, headers });
  });

// Like a browser that is set not to let a site keep any words on the computer.
export const blockStorage = (context) =>
  context.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Access is denied.', 'SecurityError'); } });
  });

// Like a connection that breaks whenever something is saved: before it has arrived, or after that, so that only the answer is lost.
export const breakSaving = (page, { isArriving }) =>
  page.addInitScript((arrives) => {
    const { fetch } = window;
    window.fetch = async (address, options) => {
      const isSaving = options?.method === 'PATCH';
      const answer = !isSaving || arrives ? await fetch(address, options) : null;
      if (isSaving) throw new TypeError('Failed to fetch');
      return answer;
    };
  }, isArriving);

// Like a connection that breaks now and stays broken, even for what is sent while the page is closing.
export const loseConnection = (page) => page.evaluate(() => { window.fetch = async () => { throw new TypeError('Failed to fetch'); }; });

// Like a slow connection: what the server answers about photos arrives only when the function is called that comes back from here.
export const holdPhotoAnswers = async (page) => {
  await page.evaluate(() => {
    const { fetch } = window;
    const isOver = new Promise((resolve) => { window.letAnswersIn = resolve; });
    window.fetch = async (address, options) => {
      const answer = await fetch(address, options);
      if (/\/photos\b/.test(address)) await isOver;
      return answer;
    };
  });
  return () => page.evaluate(() => window.letAnswersIn());
};

// Like coming back to a page from another window or another app, when it looks for news.
export const comeBack = (page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });

const request = async (page, method, path, data = {}) => {
  const response = await page.request.fetch(path, { method, data });
  expect(response.ok(), `${method} ${path}`).toBe(true);
  return response.json();
};

// The pages say which words they are replacing, and where the photos are in the text. The server refuses to replace anything else.
const changesTo = (record, fields) => {
  const names = [...Object.keys(fields), 'body', ...Object.keys(photoFields(record.photos || []))];
  return { fields, knows: Object.fromEntries(names.map((name) => [name, [fingerprintOf(record, name)]])) };
};

export const ROSA = { author: 'Rosa Lee', contact: 'rosa@example.com' };

// Puts an article on the site the way the writers' page does, for tests about what happens afterwards.
export async function sendArticle(page, fields) {
  const { article } = await request(page, 'POST', '/api/articles', { fields: { kind: 'article', body: '<p>Some words.</p>', ...ROSA, ...fields } });
  return (await request(page, 'POST', `/api/articles/${article.id}/send`)).article;
}

// What the server has, whatever a page shows.
export const readArticle = async (page, { id }) => (await request(page, 'GET', `/api/articles/${id}`)).article;

export const changeArticle = async (page, { id }, fields) => {
  const article = await readArticle(page, { id });
  return (await request(page, 'PATCH', `/api/articles/${id}`, changesTo(article, fields))).article;
};

export const signIn = (page) => request(page, 'POST', '/api/sign-in', { password: PASSWORD });

// Starts a newsletter with the given articles in it and opens it on the editor's page.
export async function openNewsletter(page, { title = 'January 2027', pieces = [] } = {}) {
  await signIn(page);
  const { issue } = await request(page, 'POST', '/api/issues', { title });
  if (pieces.length) {
    await request(page, 'POST', `/api/issues/${issue.id}/pieces`, { pieces: pieces.map(({ inside = false, ...fields }) => ({ fields, inside })) });
  }
  await page.goto(`/newsletter#${issue.id}`);
  await expect(page.getByRole('heading', { name: '1. Add articles' })).toBeVisible();
  return issue;
}

// Marks a newsletter holding these articles as sent, and answers with it. "meanwhile" is what happens between the approval and that.
export async function publish(page, articles, meanwhile = async () => {}) {
  await signIn(page);
  await Promise.all(articles.map(({ id, look }) => request(page, 'POST', `/api/articles/${id}/approve`, { look })));
  await meanwhile();
  const { issue } = await request(page, 'POST', '/api/issues', { title: 'January 2027' });
  await request(page, 'PATCH', `/api/issues/${issue.id}`, { ...changesTo(issue, { items: articles.map(({ id }) => ({ id })) }), sent: true });
  return issue;
}

// A photo in the newsletter is known by the caption below it.
export const photoIn = (frame, caption) => frame.locator('.photo').filter({ hasText: caption }).locator('img');

export const paste = (box, content) =>
  box.evaluate((element, data) => {
    element.focus();
    const clipboardData = new DataTransfer();
    Object.entries(data).forEach(([type, text]) => clipboardData.setData(type, text));
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, content);

export const selectText = (box, text) =>
  box.evaluate((element, wanted) => {
    element.focus();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const start = walker.currentNode.data.indexOf(wanted);
      if (start < 0) continue;
      getSelection().setBaseAndExtent(walker.currentNode, start, walker.currentNode, start + wanted.length);
      return;
    }
    throw new Error(`"${wanted}" is not in the text`);
  }, text);

// A test can run past midnight, and the page then gives a date.
export const SAVED = /^Saved (today|on \w+ \d+) at/;

export const writingBox = (page) => page.getByRole('textbox', { name: 'Text', exact: true });

// Whether the place where the next letter goes is on the screen, with nothing in front of it.
export const isCursorInView = (box) =>
  box.evaluate((element) => {
    const { left, top, bottom } = getSelection().getRangeAt(0).getBoundingClientRect();
    return element.contains(document.elementFromPoint(left + 1, (top + bottom) / 2));
  });

// A picture of one color, large enough to need shrinking.
export const createPhoto = async (page, name, { width = 1600, height = 1200, color = '#3b5621' } = {}) => {
  const base64 = await page.evaluate(([w, h, fill]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const context = canvas.getContext('2d');
    context.fillStyle = fill;
    context.fillRect(0, 0, w, h);
    return canvas.toDataURL('image/png').split(',')[1];
  }, [width, height, color]);
  return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
};

const zip = (files) => {
  const header = (signature, middle, name, data, end = []) => {
    const buffer = Buffer.alloc(4 + 2 * middle.length + 12);
    buffer.writeUInt32LE(signature, 0);
    middle.forEach((value, i) => buffer.writeUInt16LE(value, 4 + 2 * i));
    [crc32(data), data.length, data.length].forEach((value, i) => buffer.writeUInt32LE(value, 4 + 2 * middle.length + 4 * i));
    return Buffer.concat([buffer, Buffer.from(Uint16Array.from([name.length, 0]).buffer), ...end, Buffer.from(name)]);
  };
  const { parts, entries } = Object.entries(files).reduce(({ parts, entries, offset }, [name, content]) => {
    const data = Buffer.from(content);
    const part = Buffer.concat([header(0x04034b50, [20, 0, 0, 0, 0x21], name, data), data]);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    return {
      parts: [...parts, part],
      entries: [...entries, header(0x02014b50, [20, 20, 0, 0, 0, 0x21], name, data, [place])],
      offset: offset + part.length,
    };
  }, { parts: [], entries: [], offset: 0 });
  const list = Buffer.concat(entries);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(Buffer.concat(parts).length, 16);
  return Buffer.concat([...parts, list, end]);
};

const OFFICE = 'http://schemas.openxmlformats.org';

const wordText = (text, isBold) => `<w:r>${isBold ? '<w:rPr><w:b/></w:rPr>' : ''}${text.split('\n').map((line) => `<w:t xml:space="preserve">${line}</w:t>`).join('<w:br/>')}</w:r>`;

const wordPicture = (number) => `<w:r><w:drawing><wp:inline><a:graphic><a:graphicData uri="${OFFICE}/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="rPicture${number}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

// A Word file with the given paragraphs. Each can have a "text", which can take up several lines, and a "picture" behind it.
// Those with "isStep" are part of a numbered list.
export const createWordFile = (name, paragraphs) => {
  const pictures = paragraphs.map(({ picture }) => picture).filter(Boolean);
  const styles = [...new Set(paragraphs.map(({ style }) => style).filter(Boolean))];
  const idOf = (style) => style.replace(/\s/g, '');
  const body = paragraphs.map(({ text, style, isBold, picture, isStep }) => {
    const properties = `${style ? `<w:pStyle w:val="${idOf(style)}"/>` : ''}${isStep ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}`;
    const words = text === undefined ? '' : wordText(text, isBold);
    return `<w:p><w:pPr>${properties}</w:pPr>${words}${picture ? wordPicture(pictures.indexOf(picture)) : ''}</w:p>`;
  });
  return {
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: zip({
      '[Content_Types].xml': `<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
      '_rels/.rels': `<Relationships xmlns="${OFFICE}/package/2006/relationships"><Relationship Id="rDocument" Type="${OFFICE}/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
      'word/_rels/document.xml.rels': `<Relationships xmlns="${OFFICE}/package/2006/relationships"><Relationship Id="rStyles" Type="${OFFICE}/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rNumbering" Type="${OFFICE}/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${pictures.map((_, i) => `<Relationship Id="rPicture${i}" Type="${OFFICE}/officeDocument/2006/relationships/image" Target="media/picture${i}.png"/>`).join('')}</Relationships>`,
      'word/styles.xml': `<w:styles xmlns:w="${OFFICE}/wordprocessingml/2006/main">${styles.map((style) => `<w:style w:type="paragraph" w:styleId="${idOf(style)}"><w:name w:val="${style}"/></w:style>`).join('')}</w:styles>`,
      'word/numbering.xml': `<w:numbering xmlns:w="${OFFICE}/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
      'word/document.xml': `<w:document xmlns:w="${OFFICE}/wordprocessingml/2006/main" xmlns:r="${OFFICE}/officeDocument/2006/relationships" xmlns:wp="${OFFICE}/drawingml/2006/wordprocessingDrawing" xmlns:a="${OFFICE}/drawingml/2006/main" xmlns:pic="${OFFICE}/drawingml/2006/picture"><w:body>${body.join('')}</w:body></w:document>`,
      ...Object.fromEntries(pictures.map(({ buffer }, i) => [`word/media/picture${i}.png`, buffer])),
    }),
  };
};
