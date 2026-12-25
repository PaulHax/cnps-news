import { test, expect } from '@playwright/test';

const paste = (page, type, content) =>
  page.locator('#editor-body').evaluate(
    (editor, [mime, data]) => {
      editor.focus();
      const clipboardData = new DataTransfer();
      clipboardData.setData(mime, data);
      editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    },
    [type, content]
  );

const selectText = (page, text) =>
  page.locator('#editor-body').evaluate((editor, wanted) => {
    editor.focus();
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const start = walker.currentNode.data.indexOf(wanted);
      if (start < 0) continue;
      getSelection().setBaseAndExtent(walker.currentNode, start, walker.currentNode, start + wanted.length);
      return;
    }
    throw new Error(`"${wanted}" is not in the editor`);
  }, text);

const preview = (page) => page.frameLocator('#preview').locator('.article-body');

const openAuthorPage = async (page) => {
  await page.goto('/article.html');
  await expect(preview(page)).toContainText('Your article will appear here.');
};

const fillDetails = async (page, title = 'Oaks & Friends') => {
  await page.getByLabel('Your name').fill('Rosa Lee');
  await page.getByLabel('Your email').fill('rosa@example.com');
  await page.getByLabel('Article title').fill(title);
};

const acceptSubmissions = async (page) => {
  const submissions = [];
  await page.route('/', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    submissions.push(route.request().postDataBuffer().toString('utf8'));
    return route.fulfill({ status: 200, body: 'ok' });
  });
  return submissions;
};

const submitArticle = async (page, html) => {
  await acceptSubmissions(page);
  await openAuthorPage(page);
  await fillDetails(page);
  await paste(page, 'text/html', html);
  await page.getByRole('button', { name: 'Send article' }).click();
  await expect(page.locator('#practice-link')).toBeVisible();
  return page.locator('#practice-link').getAttribute('href');
};

test('pasting from Word keeps bold, italics and links but not styling', async ({ page }) => {
  await openAuthorPage(page);
  await paste(
    page,
    'text/html',
    `<p class="MsoNormal" style="font-family:Papyrus;color:red"><b>Bold</b> and <i>slanted</i> and
     <a href="https://www.cnps.org/marin">our site</a></p><p class="MsoNormal"><o:p>&nbsp;</o:p></p><h1>Section</h1>`
  );
  await expect(preview(page).locator('strong')).toHaveText('Bold');
  await expect(preview(page).locator('em')).toHaveText('slanted');
  await expect(preview(page).getByRole('link', { name: 'our site' })).toHaveAttribute('href', 'https://www.cnps.org/marin');
  await expect(preview(page).locator('h3')).toHaveText('Section');
  await expect(preview(page).locator('p')).toHaveCount(1);
  await expect(preview(page).locator('p')).not.toHaveCSS('color', 'rgb(255, 0, 0)');
});

test('email lines stay separate paragraphs', async ({ page }) => {
  await openAuthorPage(page);
  await paste(page, 'text/html', '<div><div>First line</div><div><br></div><div>Second <b>line</b></div></div>');
  await expect(preview(page).locator('p')).toHaveText(['First line', 'Second line']);
});

test('divider lines from Word and email are kept', async ({ page }) => {
  await openAuthorPage(page);
  await paste(
    page,
    'text/html',
    '<p style="border:none;border-bottom:solid windowtext 1pt">One</p><p>Two</p><hr><div style="border-bottom:1px solid">Three</div><p>Four</p>'
  );
  await expect(preview(page).locator('p')).toHaveText(['One', 'Two', 'Three', 'Four']);
  await expect(preview(page).locator('hr')).toHaveCount(3);
});

test('plain text paste keeps paragraphs and symbols', async ({ page }) => {
  await openAuthorPage(page);
  await paste(page, 'text/plain', 'Plants <1m tall\r\n\r\nSecond & last');
  await expect(preview(page).locator('p')).toHaveText(['Plants <1m tall', 'Second & last']);
});

test('pasting a phrase stays inside its sentence', async ({ page }) => {
  await openAuthorPage(page);
  await paste(page, 'text/html', '<p>We saw poppies today</p>');
  await selectText(page, 'poppies');
  await paste(page, 'text/html', '<p><i>Lupinus</i></p>');
  await expect(preview(page).locator('p')).toHaveText(['We saw Lupinus today']);
});

test('authors can add, check and remove a link', async ({ page }) => {
  await openAuthorPage(page);
  await paste(page, 'text/html', '<p>Join the spring walk</p>');
  await selectText(page, 'spring walk');
  await page.getByRole('button', { name: 'Link', exact: true }).click();
  await page.getByLabel('Web or email address').fill('www.cnps.org/walk');
  await page.getByLabel('Web or email address').press('Enter');
  await expect(preview(page).getByRole('link', { name: 'spring walk' })).toHaveAttribute('href', 'https://www.cnps.org/walk');
  await expect(page.locator('#link-list')).toHaveText('spring walk: https://www.cnps.org/walk');

  await selectText(page, 'walk');
  await page.getByRole('button', { name: 'Remove link' }).click();
  await expect(preview(page).getByRole('link')).toHaveCount(0);
  await expect(page.locator('#links')).toBeHidden();
});

test('toolbar bold and italic appear in the preview', async ({ page }) => {
  await openAuthorPage(page);
  await paste(page, 'text/html', '<p>Quercus agrifolia is evergreen</p>');
  await selectText(page, 'Quercus agrifolia');
  await page.getByRole('button', { name: 'Italic' }).click();
  await selectText(page, 'evergreen');
  await page.getByRole('button', { name: 'Bold' }).click();
  await expect(preview(page).locator('em')).toHaveText('Quercus agrifolia');
  await expect(preview(page).locator('strong')).toHaveText('evergreen');
});

for (const { width, layout } of [{ width: 900, layout: 'beside' }, { width: 899, layout: 'below' }]) {
  test(`at ${width}px the preview is ${layout} the form`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openAuthorPage(page);
    const form = await page.locator('#article-form').boundingBox();
    const preview = await page.locator('.preview').boundingBox();
    if (layout === 'beside') expect(preview.x).toBeGreaterThanOrEqual(form.x + form.width);
    else expect(preview.y).toBeGreaterThanOrEqual(form.y + form.height);
  });
}

test('a draft survives a reload', async ({ page }) => {
  await openAuthorPage(page);
  await fillDetails(page);
  await paste(page, 'text/html', '<p>Half <b>written</b></p>');
  await page.reload();
  await expect(page.getByLabel('Article title')).toHaveValue('Oaks & Friends');
  await expect(preview(page).locator('strong')).toHaveText('written');
});

const pngFiles = async (page, names) => {
  const png = await page.evaluate(() =>
    Object.assign(document.createElement('canvas'), { width: 40, height: 30 }).toDataURL('image/png').split(',')[1]
  );
  return names.map((name) => ({ name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }));
};

test('sending submits the fields, readable text and captioned photos', async ({ page }) => {
  const submissions = await acceptSubmissions(page);
  await openAuthorPage(page);
  await fillDetails(page);
  await paste(page, 'text/html', '<p>See <a href="https://www.cnps.org/">CNPS</a></p>');
  await page.getByLabel('Add photos').setInputFiles(await pngFiles(page, ['oak.png', 'blurry.png']));
  await page.getByLabel('Caption for oak.jpg').fill('Coast live oak. Photo: Rosa Lee');
  await page.getByLabel('Add another photo').setInputFiles(await pngFiles(page, ['lupine.png']));
  await page.getByLabel('Caption for lupine.jpg').fill('Lupine in bloom');
  await page.getByRole('button', { name: 'Remove photo blurry.jpg' }).click();
  await expect(page.locator('#photo-list img')).toHaveCount(2);
  await page.getByRole('button', { name: 'Send article' }).click();
  await expect(page.locator('#sent-heading')).toBeVisible();

  expect(submissions).toHaveLength(1);
  const field = (name) => submissions[0].match(new RegExp(`name="${name}"\r\n\r\n([^]*?)\r\n--`))?.[1];
  expect(field('form-name')).toBe('article');
  expect(field('name')).toBe('Rosa Lee');
  expect(field('title')).toBe('Oaks & Friends');
  expect(field('article')).toBe('See CNPS (https://www.cnps.org/)');
  expect(field('open-in-builder')).toContain('/#article=');
  expect(submissions[0]).toContain('name="photo-1"; filename="oak.jpg"');
  expect(field('caption-1')).toBe('Coast live oak. Photo: Rosa Lee');
  expect(submissions[0]).toContain('name="photo-2"; filename="lupine.jpg"');
  expect(field('caption-2')).toBe('Lupine in bloom');
  expect(submissions[0]).not.toContain('blurry');

  await page.getByRole('button', { name: 'Send another article' }).click();
  await expect(page.locator('#photo-list img')).toHaveCount(0);
});

test('photos past the limit or unreadable are reported and the rest are kept', async ({ page }) => {
  await openAuthorPage(page);
  const files = await pngFiles(page, ['1.png', '2.png', '3.png', '4.png', '5.png', '6.png', '7.png']);
  const broken = { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a photo') };
  await page.getByLabel('Add photos').setInputFiles([broken, ...files]);
  await expect(page.locator('#photo-message')).toContainText('broken.png could not be read');
  await expect(page.locator('#photo-message')).toContainText('7.png was not added');
  await expect(page.locator('#photo-list img')).toHaveCount(6);
  await expect(page.getByText('Add another photo')).toBeHidden();
  await page.getByRole('button', { name: 'Remove photo 6.jpg' }).click();
  await expect(page.getByText('Add another photo')).toBeVisible();
});

test('photos too large to send together are reported', async ({ page }) => {
  await openAuthorPage(page);
  const noise = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 2400 });
    const context = canvas.getContext('2d');
    const image = context.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < image.data.length; i += 65536) crypto.getRandomValues(image.data.subarray(i, i + 65536));
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
    context.putImageData(image, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  const file = (name) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from(noise, 'base64') });
  await page.getByLabel('Add photos').setInputFiles(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'].map(file));
  await expect(page.locator('#photo-message')).toContainText('f.jpg was not added because the photos together are too large');
  await expect(page.locator('#photo-list img').first()).toBeVisible();
});

test('a failed send keeps the article', async ({ page }) => {
  await page.route('/', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 500 }) : route.continue()
  );
  await openAuthorPage(page);
  await fillDetails(page);
  await paste(page, 'text/html', '<p>Do not lose me</p>');
  await page.getByRole('button', { name: 'Send article' }).click();
  await expect(page.locator('#send-message')).toContainText('was not sent');
  await expect(page.locator('#editor-body')).toHaveText('Do not lose me');
});

test('an empty article is not sent', async ({ page }) => {
  const submissions = await acceptSubmissions(page);
  await openAuthorPage(page);
  await fillDetails(page);
  await page.getByRole('button', { name: 'Send article' }).click();
  await expect(page.locator('#editor-message')).toHaveText('Please add your article before sending.');
  expect(submissions).toHaveLength(0);
});

test('the editor adds a submitted article after the existing ones', async ({ page, context }) => {
  const link = await submitArticle(page, '<p>Oaks are <b>great</b>. <a href="https://www.cnps.org/">More</a></p>');

  const openBuilder = await context.newPage();
  await openBuilder.goto('/');
  await expect(openBuilder.locator('#newsletter-picker')).toHaveValue('Untitled Newsletter');
  await openBuilder.locator('#paste-area').fill('Already here');
  await openBuilder.locator('#newsletter-title').click();

  const builder = await context.newPage();
  await builder.goto(link);
  await expect(builder.locator('.incoming-message')).toContainText('“Oaks & Friends” by Rosa Lee');
  const article = builder.frameLocator('#preview-iframe').locator('.article');
  await expect(article).toHaveCount(1);
  await builder.getByRole('button', { name: 'Add article' }).click();

  await expect(article).toHaveCount(2);
  await expect(article.nth(0)).toContainText('Already here');
  await expect(article.nth(1).locator('h2')).toHaveText('Oaks & Friends');
  await expect(article.nth(1).locator('strong')).toHaveText('great');
  await expect(article.nth(1).getByRole('link')).toHaveAttribute('href', 'https://www.cnps.org/');
  await expect(builder.locator('#incoming')).toBeHidden();
  await expect(openBuilder.frameLocator('#preview-iframe').locator('.article')).toHaveCount(2);

  await builder.reload();
  await expect(article).toHaveCount(2);
  await expect(builder.locator('#incoming')).toBeHidden();
});

test('a cut-off article link is reported and changes nothing', async ({ page }) => {
  const link = await submitArticle(page, '<p>Oaks are great</p>');
  await page.goto(link.slice(0, -12));
  await expect(page.locator('#toast')).toContainText('incomplete');
  await expect(page.locator('#incoming')).toBeHidden();
  await expect(page.frameLocator('#preview-iframe').locator('.article')).toHaveCount(0);
});

test('a hostile article link cannot run code in the builder', async ({ page }) => {
  await page.goto('/article.html');
  const attack = '<img src=x onerror="parent.document.title=document.title=\'hacked\'">';
  const link = await page.evaluate(async (html) => {
    const { createArticleLink } = await import('/js/article-link.js');
    const escaped = html.replace(/</g, '&lt;');
    return createArticleLink({ title: html, author: html, body: `${html}${escaped}<p>Safe</p>` }, location.href);
  }, attack);
  await page.goto(link);
  await page.getByRole('button', { name: 'Add article' }).click();
  const article = page.frameLocator('#preview-iframe').locator('.article');
  await expect(article.locator('h2')).toHaveText(attack);
  await expect(article).toContainText('Safe');
  await expect(article.locator('img')).toHaveCount(0);
  await expect(page).toHaveTitle('CNPS Marin Newsletter Builder');
});
