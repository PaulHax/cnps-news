import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/original');
  await page.evaluate(() => {
    localStorage.clear();
    indexedDB.deleteDatabase('cnps-newsletter');
  });
  await page.reload();
  await page.waitForLoadState('networkidle');
});

test('page loads with correct title', async ({ page }) => {
  await expect(page).toHaveTitle('CNPS Marin Newsletter Builder');
  await expect(page.locator('.toolbar h1')).toHaveText('CNPS Marin');
});

test('shows empty state initially', async ({ page }) => {
  await expect(page.locator('#empty-state')).toBeVisible();
  await expect(page.locator('#empty-state')).toContainText('No articles yet');
});

test('add an article via toolbar button', async ({ page }) => {
  await page.click('#add-article-btn');
  await expect(page.locator('.article-card')).toHaveCount(1);
  await expect(page.locator('#empty-state')).toBeHidden();
});

test('add an article via bottom button', async ({ page }) => {
  await page.click('#add-article-btn');
  await expect(page.locator('.article-card')).toHaveCount(1);
});

test('edit article title', async ({ page }) => {
  await page.click('#add-article-btn');
  const titleInput = page.locator('.article-title-input');
  await titleInput.fill('My Test Article');
  await titleInput.blur();
  await expect(page.locator('.article-title-display')).toContainText('My Test Article');
});

test('remove an article', async ({ page }) => {
  await page.click('#add-article-btn');
  await expect(page.locator('.article-card')).toHaveCount(1);
  await page.click('.remove-btn');
  await expect(page.locator('.article-card')).toHaveCount(0);
  await expect(page.locator('#empty-state')).toBeVisible();
});

test('collapse and expand article', async ({ page }) => {
  await page.click('#add-article-btn');
  await expect(page.locator('.article-card-body')).toBeVisible();
  await page.click('.collapse-toggle');
  await expect(page.locator('.article-card-body')).toBeHidden();
  await page.click('.collapse-toggle');
  await expect(page.locator('.article-card-body')).toBeVisible();
});

test('paste plain text into article body', async ({ page }) => {
  await page.click('#add-article-btn');
  const pasteArea = page.locator('.paste-area');
  await pasteArea.click();
  await page.evaluate(() => {
    const area = document.querySelector('.paste-area');
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Hello world\n\nSecond paragraph');
    area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  });
  await expect(pasteArea).toContainText('Hello world');
  await expect(pasteArea).toContainText('Second paragraph');
});

test('paste HTML cleans formatting', async ({ page }) => {
  await page.click('#add-article-btn');
  const pasteArea = page.locator('.paste-area');
  await pasteArea.click();
  await page.evaluate(() => {
    const area = document.querySelector('.paste-area');
    const dt = new DataTransfer();
    dt.setData('text/html', '<div style="font-family: Comic Sans"><b>Bold</b> and <span class="weird">normal</span><script>alert("xss")</script></div>');
    area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  });
  const html = await pasteArea.innerHTML();
  expect(html).toContain('<strong>Bold</strong>');
  expect(html).not.toContain('script');
  expect(html).not.toContain('Comic Sans');
  expect(html).not.toContain('class=');
});

test('edit newsletter title', async ({ page }) => {
  const titleInput = page.locator('#newsletter-title');
  await titleInput.fill('March 2026 Newsletter');
  await expect(titleInput).toHaveValue('March 2026 Newsletter');
});

test('preview iframe renders', async ({ page }) => {
  await page.click('#add-article-btn');
  await page.locator('.article-title-input').fill('Preview Test');
  await page.locator('.article-title-input').blur();
  const iframe = page.frameLocator('#preview-iframe');
  await expect(iframe.locator('h2')).toContainText('Preview Test');
});

test('copy full HTML to clipboard', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('#add-article-btn');
  await page.locator('.article-title-input').fill('Copy Test');
  await page.locator('.article-title-input').blur();
  await page.click('#copy-full-btn');
  const clipText = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipText).toContain('Copy Test');
  expect(clipText).toContain('class="newsletter"');
  expect(clipText).toContain('9bba77');
});

test('copy articles-only HTML to clipboard', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('#add-article-btn');
  await page.locator('.article-title-input').fill('Articles Only');
  await page.locator('.article-title-input').blur();
  await page.click('#copy-articles-btn');
  const clipText = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipText).toContain('Articles Only');
  expect(clipText).not.toContain('<!DOCTYPE');
});

test('add multiple articles and reorder via state', async ({ page }) => {
  await page.click('#add-article-btn');
  await page.locator('.article-title-input').first().fill('First');
  await page.locator('.article-title-input').first().blur();
  await page.click('#add-article-btn');
  await page.locator('.article-title-input').last().fill('Second');
  await page.locator('.article-title-input').last().blur();
  const titles = await page.locator('.article-title-display').allInnerTexts();
  expect(titles).toEqual(['First', 'Second']);
});

test('newsletter persists across reload', async ({ page }) => {
  await page.locator('#newsletter-title').fill('Persistent NL');
  await page.click('#add-article-btn');
  await page.locator('.article-title-input').fill('Saved Article');
  await page.locator('.article-title-input').blur();
  await page.reload();
  await expect(page.locator('#newsletter-title')).toHaveValue('Persistent NL');
  await expect(page.locator('.article-title-display')).toContainText('Saved Article');
});

const createNewsletter = async (page, name) => {
  await page.click('#new-newsletter-btn');
  await page.getByRole('dialog').getByLabel('Name').fill(name);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
};

test('create new newsletter and switch', async ({ page }) => {
  await pasteHTML(page, '<h2>Article in First</h2><p>Body</p>');
  const firstName = await page.locator('#newsletter-picker').inputValue();

  await createNewsletter(page, 'Second NL');
  await expect(page.locator('#newsletter-title')).toHaveValue('Second NL');
  await expect(page.locator('#paste-area')).toBeEmpty();

  await page.locator('#newsletter-picker').selectOption(firstName);
  await expect(page.locator('#paste-area')).toContainText('Article in First');
});

test('new newsletter cannot reuse an existing name', async ({ page }) => {
  await createNewsletter(page, 'Spring');
  await pasteHTML(page, '<h2>Keep me</h2><p>Body</p>');

  await page.click('#new-newsletter-btn');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(' Spring ');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toContainText('You already have a newsletter with this name.');

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#paste-area')).toContainText('Keep me');
});

test('delete newsletter asks first', async ({ page }) => {
  await createNewsletter(page, 'To Delete');
  const names = page.locator('#newsletter-picker option');
  const dialog = page.getByRole('dialog');

  await page.click('#delete-newsletter-btn');
  await expect(dialog).toContainText('To Delete');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(names.filter({ hasText: 'To Delete' })).toHaveCount(1);

  await page.click('#delete-newsletter-btn');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(dialog).toBeHidden();
  await expect(names.filter({ hasText: 'To Delete' })).toHaveCount(0);
});

test('image upload creates thumbnail', async ({ page }) => {
  await page.click('#add-article-btn');
  const fileInput = page.locator('.image-drop-zone input[type="file"]');
  const buffer = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'green';
    ctx.fillRect(0, 0, 400, 300);
    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        blob.arrayBuffer().then((ab) => resolve(Array.from(new Uint8Array(ab))));
      }, 'image/png');
    });
  });
  await fileInput.setInputFiles({
    name: 'test-image.png',
    mimeType: 'image/png',
    buffer: Buffer.from(buffer),
  });
  await expect(page.locator('.image-thumb')).toHaveCount(1);
  await expect(page.locator('.image-thumb img')).toBeVisible();
});

test('remove image from article', async ({ page }) => {
  await page.click('#add-article-btn');
  const fileInput = page.locator('.image-drop-zone input[type="file"]');
  const buffer = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 100;
    canvas.height = 100;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'red';
    ctx.fillRect(0, 0, 100, 100);
    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        blob.arrayBuffer().then((ab) => resolve(Array.from(new Uint8Array(ab))));
      }, 'image/png');
    });
  });
  await fileInput.setInputFiles({
    name: 'remove-me.png',
    mimeType: 'image/png',
    buffer: Buffer.from(buffer),
  });
  await expect(page.locator('.image-thumb')).toHaveCount(1);
  await page.click('.remove-image-btn');
  await expect(page.locator('.image-thumb')).toHaveCount(0);
});

test('toast appears on copy', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('#copy-full-btn');
  await expect(page.locator('#toast')).toHaveClass(/visible/);
  await expect(page.locator('#toast')).toContainText('Copied');
});

const pasteHTML = (page, html) =>
  page.locator('#paste-area').evaluate((area, html) => {
    const dt = new DataTransfer();
    dt.setData('text/html', html);
    area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  }, html);

const articleEndings = {
  'a paragraph': '<p>Last line</p>',
  'an empty Word paragraph': '<p>Last line</p><p><o:p>&nbsp;</o:p></p>',
  'line breaks inside the paragraph': '<p>Last line<br><br></p>',
  'a list of paragraphs': '<ul><li><p>Last line</p></li></ul>',
  'a blank heading': '<p>Last line</p><h2>&nbsp;</h2>',
};

for (const [ending, body] of Object.entries(articleEndings)) {
  test(`no blank line after an article ending with ${ending}`, async ({ page }) => {
    await pasteHTML(page, `<h2>First</h2>${body}<h2>Second</h2><p>Other</p>`);
    const articles = page.frameLocator('#preview-iframe').locator('.article');
    await expect(articles).toHaveCount(2);
    const spaceBelowText = await articles.first().evaluate((cell) => {
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      const bottoms = [];
      while (walker.nextNode()) {
        if (!walker.currentNode.data.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        bottoms.push(range.getBoundingClientRect().bottom);
      }
      const padding = parseFloat(getComputedStyle(cell).paddingBottom);
      return cell.getBoundingClientRect().bottom - padding - Math.max(...bottoms);
    });
    expect(spaceBelowText).toBeLessThan(12);
  });
}

test('paragraph text is 140% of the default size', async ({ page }) => {
  await pasteHTML(page, '<h2>First</h2><p>Body text</p>');
  const preview = page.frameLocator('#preview-iframe');
  await expect(preview.locator('.article-body p')).toHaveCSS('font-size', '22.4px');
  await page.click('.preview-tab[data-tab="html"]');
  await expect(page.locator('#html-output')).toHaveValue(/\.article-body p \{ font-size: 140%; line-height: 1\.5; \}/);
});

const paragraphSizeWithoutStylesheet = (page, html) =>
  page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('style').forEach((el) => el.remove());
    const host = document.createElement('div');
    host.style.fontSize = '20px';
    host.innerHTML = doc.body.innerHTML || html;
    document.body.append(host);
    const size = getComputedStyle(host.querySelector('p')).fontSize;
    host.remove();
    return size;
  }, html);

for (const button of ['#copy-full-btn', '#copy-articles-btn']) {
  test(`${button} paragraphs stay at 140% without the stylesheet`, async ({ context, page }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await pasteHTML(page, '<h2>First</h2><p>Body text</p>');
    await page.click(button);
    await expect(page.locator('#toast')).toContainText('Copied');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const html = button === '#copy-articles-btn' ? `<table>${copied}</table>` : copied;
    expect(await paragraphSizeWithoutStylesheet(page, html)).toBe('28px');
  });
}

test('paragraph size edited in the newsletter CSS is used', async ({ page }) => {
  await pasteHTML(page, '<h2>First</h2><p>Body text</p>');
  await page.click('.css-editor summary');
  await page.locator('#css-editor').fill('.article-body p { font-size: 30px; }');
  await expect(page.frameLocator('#preview-iframe').locator('.article-body p')).toHaveCSS('font-size', '30px');
});

test('editing box shows paragraphs at the newsletter size', async ({ page }) => {
  await pasteHTML(page, '<h2>First</h2><p>Body text</p>');
  await expect(page.locator('#paste-area p')).toHaveCSS('font-size', '22.4px');
  const heading = page.frameLocator('#preview-iframe').locator('.article h2');
  const headingSize = await heading.evaluate((el) => getComputedStyle(el).fontSize);
  await expect(page.locator('#paste-area h2')).toHaveCSS('font-size', headingSize);
});

for (const { layout, viewport, axis, side } of [
  { layout: 'stacked', viewport: { width: 700, height: 900 }, axis: 'y', side: 'height' },
  { layout: 'side by side', viewport: { width: 1400, height: 800 }, axis: 'x', side: 'width' },
]) {
  test(`divider resizes the ${layout} preview and is remembered`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await pasteHTML(page, '<h2>First</h2><p>Body text</p>');
    const preview = page.locator('#preview-iframe');
    const divider = page.getByRole('separator');
    await expect(preview).toBeInViewport();
    await expect(page.locator('#paste-area')).toBeInViewport();

    const before = await preview.boundingBox();
    const bar = await divider.boundingBox();
    const start = { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 };
    const end = { ...start, [axis]: start[axis] + 100 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 4 });
    await page.mouse.up();
    const after = await preview.boundingBox();
    expect(Math.abs(before[side] - after[side] - 100)).toBeLessThan(8);

    await page.reload();
    await expect
      .poll(async () => Math.abs((await preview.boundingBox())[side] - after[side]))
      .toBeLessThan(2);
  });
}

for (const { space, viewport, width } of [
  { space: 'narrow', viewport: { width: 400, height: 800 }, width: 400 },
  { space: 'wide', viewport: { width: 1000, height: 800 }, width: 600 },
]) {
  test(`newsletter is ${width}px wide in a ${space} preview`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await pasteHTML(page, '<h2>First</h2><p>Body text that is long enough to wrap onto more than one line in the newsletter preview</p>');
    await expect(page.frameLocator('#preview-iframe').locator('.newsletter')).toHaveCSS('width', `${width}px`);
  });
}

for (const [kind, list] of Object.entries({
  'a plain list': '<ul><li>Item</li></ul>',
  'a Google Docs list': '<ul><li><p>Item</p></li></ul>',
  'a nested list': '<ol><li>Outer<ul><li>Item</li></ul></li></ol>',
})) {
  test(`${kind} is the same size and spacing as paragraphs`, async ({ page }) => {
    await pasteHTML(page, `<h2>First</h2><p>Body text</p>${list}`);
    const preview = page.frameLocator('#preview-iframe');
    const item = preview.locator('.article-body').getByText('Item', { exact: true });
    await expect(preview.getByText('Body text')).toHaveCSS('line-height', '33.6px');
    await expect(item).toHaveCSS('font-size', '22.4px');
    await expect(item).toHaveCSS('line-height', '33.6px');
  });
}

test('large text and long links do not scroll sideways in a narrow preview', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const url = `https://example.org/${'long-path-segment'.repeat(6)}`;
  await page.locator('#newsletter-title').fill('Extraordinarily-Comprehensive Newsletter');
  await pasteHTML(page, `<h2>Intergovernmental-Responsibilities</h2><p>Environmental ${url}</p><ul><li>${url}</li></ul>`);
  await page.click('.css-editor summary');
  const css = await page.locator('#css-editor').inputValue();
  await page.locator('#css-editor').fill(css.replaceAll('140%', '300%'));
  const preview = page.frameLocator('#preview-iframe');
  await expect(preview.locator('.article-body p')).toHaveCSS('font-size', '48px');
  const sidewaysScroll = await preview.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(sidewaysScroll).toBe(0);
});

for (const [source, separator] of Object.entries({
  'a row of asterisks': '<p>*********************</p>',
  'spaced asterisks': '<p><b>* * *</b></p>',
  'a pasted horizontal line': '<hr>',
  'a Word horizontal line':
    '<div class=MsoNormal align=center style="text-align:center"><hr size=2 width="100%" align=center></div><p class=MsoNormal><o:p>&nbsp;</o:p></p>',
})) {
  test(`${source} becomes a straight line between items`, async ({ page }) => {
    await pasteHTML(page, `<h2>Events</h2><p>Walk</p>${separator}<p>Talk * bring a friend</p>`);
    const body = page.frameLocator('#preview-iframe').locator('.article-body');
    await expect(body.locator('hr')).toHaveCount(1);
    await expect(body.locator('hr')).toHaveCSS('border-top-width', '2px');
    await expect(body.locator('p')).toHaveText(['Walk', 'Talk * bring a friend']);
  });
}

test('typing three asterisks on a new line adds a straight line', async ({ page }) => {
  await pasteHTML(page, '<h2>Events</h2><p>Walk</p>');
  await page.locator('#paste-area p').click();
  await page.keyboard.press('End');
  await page.keyboard.type('\n***\nTalk');
  await page.locator('#newsletter-title').click();
  const body = page.frameLocator('#preview-iframe').locator('.article-body');
  await expect(body.locator('hr')).toHaveCount(1);
  await expect(body).toHaveText('WalkTalk');
});

test('dividers Word draws as paragraph borders become straight lines', async ({ page }) => {
  const bordered = (style, text) =>
    `<div style='mso-element:para-border-div;border:none;border-bottom:${style};padding:0in 0in 1.0pt 0in'>
     <p class=MsoNormal style='border:none;mso-border-bottom-alt:dotted windowtext .5pt;padding:0in'>${text}</p></div>`;
  await pasteHTML(page, `<h2>Events</h2><div class=WordSection1>${bordered('dotted windowtext 1.0pt', 'Walk')}${bordered('double windowtext 1.5pt', 'Talk')}<p class=MsoNormal>Picnic</p></div>`);
  const body = page.frameLocator('#preview-iframe').locator('.article-body');
  await expect(body.locator('> *')).toHaveCount(5);
  expect(await body.locator('> *').evaluateAll((els) => els.map((el) => el.textContent || el.tagName))).toEqual(['Walk', 'HR', 'Talk', 'HR', 'Picnic']);
});

test('boxed text does not gain a straight line', async ({ page }) => {
  await pasteHTML(page, '<h2>Events</h2><div style="border:solid windowtext 1.0pt"><p>Boxed</p></div><div style="border:0px solid"><p>Plain</p></div>');
  const body = page.frameLocator('#preview-iframe').locator('.article-body');
  await expect(body.locator('p')).toHaveText(['Boxed', 'Plain']);
  await expect(body.locator('hr')).toHaveCount(0);
});

test('Heading 3 starts a subsection with a line between subsections', async ({ page }) => {
  await pasteHTML(page, `<h2>Events</h2><p>&nbsp;</p><h3>Walk</h3><p>Monday</p><p>&nbsp;</p><h3>Talk</h3><p>Tuesday</p>
    <p>*****</p><h3>Picnic</h3><p>Friday</p><h3>&nbsp;</h3><h2>Poetry</h2><h3>Winter</h3><p>Snow</p>`);
  const articles = page.frameLocator('#preview-iframe').locator('.article-body');
  const contents = (article) => article.locator('> *').evaluateAll((els) => els.map((el) => el.textContent || el.tagName));
  await expect(articles).toHaveCount(2);
  expect(await contents(articles.first())).toEqual(['Walk', 'Monday', 'HR', 'Talk', 'Tuesday', 'HR', 'Picnic', 'Friday']);
  expect(await contents(articles.last())).toEqual(['Winter', 'Snow']);
});

test('heading sizes step down from article to subsection to text', async ({ page }) => {
  await pasteHTML(page, '<h2>Events</h2><h3>Walk</h3><p>Monday</p>');
  const preview = page.frameLocator('#preview-iframe');
  const size = (selector) => preview.locator(selector).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const [article, subsection, text] = [await size('.article h2'), await size('.article h3'), await size('.article p')];
  expect(article).toBeGreaterThan(subsection);
  expect(subsection).toBeGreaterThan(text);
});

test('text above the first heading is not labelled Untitled', async ({ page }) => {
  await pasteHTML(page, '<h1>January Newsletter</h1><p>Welcome</p><h2>Events</h2><p>Walk</p>');
  const preview = page.frameLocator('#preview-iframe');
  await expect(preview.locator('.article')).toHaveCount(2);
  await expect(preview.locator('.article').first()).toHaveText(/^\s*January Newsletter\s*Welcome\s*$/);
  await expect(preview.locator('.article h2')).toHaveText(['Events']);
});

test('links and italics in headings are kept', async ({ page }) => {
  await pasteHTML(page, '<h2>Talk: <a href="https://example.org/talk"><i>Remember</i></a></h2><p>Join us</p>');
  const heading = page.frameLocator('#preview-iframe').locator('.article h2');
  await expect(heading).toHaveText('Talk: Remember');
  await expect(heading.locator('a')).toHaveAttribute('href', 'https://example.org/talk');
  await expect(heading.locator('em')).toHaveText('Remember');
});

test('pasting warns about pictures and empty articles', async ({ page }) => {
  const checks = page.locator('#checks');
  await expect(checks).toBeHidden();
  await pasteHTML(page, `<h2>Annual Meeting</h2><h2>Talk</h2><p>Join us<img src="https://example.org/pixel.gif" width="1" height="1"></p>
    <h2>Poetry</h2><p>A poem</p><p><img src="file:///C:/poem.png" width="300"></p>`);
  await expect(checks.getByRole('listitem')).toHaveText([/picture under "Poetry" was left out/, /"Annual Meeting" has nothing under it/]);

  await pasteHTML(page, '<h2>Talk</h2><p>Join us</p>');
  await expect(checks).toBeHidden();
});

for (const [style, heading] of Object.entries({
  'Heading 4': '<h4>Talk</h4>',
  'Word Subtitle': '<p class=MsoSubtitle>Talk<o:p></o:p></p>',
})) {
  test(`${style} also starts a subsection`, async ({ page }) => {
    await pasteHTML(page, `<h2>Events</h2><p>Walk</p>${heading}<p>Tuesday</p>`);
    const body = page.frameLocator('#preview-iframe').locator('.article-body');
    await expect(body.locator('h3')).toHaveText(['Talk']);
    await expect(body.locator('hr')).toHaveCount(1);
  });
}

test('bold text in headings is no heavier than the heading', async ({ page }) => {
  await pasteHTML(page, '<h2><b>Events</b></h2><h3><b>Walk</b></h3><p>Monday</p>');
  const preview = page.frameLocator('#preview-iframe');
  for (const text of ['Events', 'Walk']) {
    await expect(preview.getByText(text, { exact: true })).toHaveCSS('font-weight', '700');
  }
});

const LONG_LINE = 'Come and help us plant native grasses and wildflowers along the creek for the whole morning.';

test('line breaks in running text become paragraphs', async ({ page }) => {
  await pasteHTML(page, `<h2>Events</h2><p><b>Planting Day<br>Tuesday</b><br><br>${LONG_LINE} <a href="https://example.org">Sign up</a></p>`);
  const paragraphs = page.frameLocator('#preview-iframe').locator('.article-body p');
  await expect(paragraphs).toHaveText(['Planting Day', 'Tuesday', `${LONG_LINE} Sign up`]);
  await expect(paragraphs.locator('strong')).toHaveText(['Planting Day', 'Tuesday']);
  await expect(paragraphs.locator('a')).toHaveAttribute('href', 'https://example.org');
  await expect(page.locator('#paste-area p')).toHaveCount(3);
});

test('blocks of short lines keep their line breaks', async ({ page }) => {
  await pasteHTML(page, '<h2>Board</h2><p>President: Ana<br>Treasurer: Ben<br>Cy</p>');
  const paragraphs = page.frameLocator('#preview-iframe').locator('.article-body p');
  await expect(paragraphs).toHaveCount(1);
  await expect(paragraphs.locator('br')).toHaveCount(2);
});

test('line breaks in headings and list items are kept', async ({ page }) => {
  await pasteHTML(page, `<h2>Events<br>${LONG_LINE}</h2><ul><li>Bring<br>${LONG_LINE}</li></ul>`);
  const article = page.frameLocator('#preview-iframe').locator('.article');
  await expect(article).toHaveCount(1);
  await expect(article.locator('h2 br')).toHaveCount(1);
  await expect(article.locator('li')).toHaveCount(1);
  await expect(article.locator('li br')).toHaveCount(1);
});
