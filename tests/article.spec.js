import {
  blockStorage, changeArticle, createPhoto, createWordFile, expect, isCursorInView, openNewsletter, paste, photoIn, publish, refuseCookies, ROSA, SAVED,
  selectText, sendArticle, signIn, test, writingBox,
} from './helpers.js';

const preview = (page) => page.frameLocator('iframe').locator('.newsletter');

const openNewArticle = async (page) => {
  await page.goto('/article');
  await expect(page.getByRole('heading', { name: 'Send an article' })).toBeVisible();
};

const fillAboutYou = async (page) => {
  await page.getByLabel('Your name').fill(ROSA.author);
  await page.getByLabel('Your email or phone').fill(ROSA.contact);
};

const send = (page) => page.getByRole('button', { name: 'Send to the editor' }).click();

const finishLater = (page) => page.getByRole('button', { name: 'Save and finish later' }).first().click();

// The same button once the editor has the article.
const saveChanges = (page) => page.getByRole('button', { name: 'Save my changes' }).first().click();

const pasteParagraphs = (page, texts) => paste(writingBox(page), { 'text/html': texts.map((text) => `<p>${text}</p>`).join('') });

const addPhoto = async (page, number, caption) => {
  await page.getByLabel(/^Add (a|another) photo$/).setInputFiles(await createPhoto(page, `${caption}.png`, { color: `#${number}b5621` }));
  await page.getByLabel(`Caption for photo ${number}`).fill(caption);
};

test('a writer sends an article with a photo and gets a receipt', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Oaks & Friends');
  await writingBox(page).fill('Every fall the acorns come down.');
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'oak.png'));
  await page.getByLabel('Caption for photo 1').fill('A valley oak. Photo by Rosa Lee.');
  await fillAboutYou(page);
  await expect(preview(page)).toContainText('Every fall the acorns come down.');
  await expect(preview(page)).toContainText('A valley oak. Photo by Rosa Lee.');
  await send(page);
  await expect(page.getByRole('heading', { name: 'Your article has arrived' })).toBeVisible();
  await expect(page.getByText(/Thank you, Rosa Lee\. “Oaks & Friends”, with 1 photo, was sent (today|on)/)).toBeVisible();
  await expect(photoIn(preview(page), 'A valley oak. Photo by Rosa Lee.')).toHaveJSProperty('naturalWidth', 1120);
});

test('what is missing is explained, and nothing is sent until it is there', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).fill('Some words.');
  await send(page);
  await expect(page.getByText('Some things are still missing, so it was not sent yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Please give it a title.' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
  await page.getByLabel('Title', { exact: true }).fill('Oaks');
  await fillAboutYou(page);
  await send(page);
  await expect(page.getByRole('heading', { name: 'Your article has arrived' })).toBeVisible();
});

test('what looks like a slip is pointed out once, and the article is sent when it is meant that way', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Poetry');
  await writingBox(page).fill('Register here with your heart.');
  await fillAboutYou(page);
  await send(page);
  await expect(page.getByText('It was not sent yet. Please look at this once more:')).toBeVisible();
  await expect(page.getByText('It says “Register here”, but there is no link.')).toBeVisible();
  await send(page);
  await expect(page.getByRole('heading', { name: 'Your article has arrived' })).toBeVisible();
});

test('an unfinished article is waiting when the writer comes back', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Manzanitas');
  await writingBox(page).fill('Half a sentence');
  await finishLater(page);
  await expect(page.getByRole('heading', { name: 'Saved, but not sent yet' })).toBeVisible();
  await page.goto('/article');
  await expect(page.getByRole('heading', { name: 'Your articles' })).toBeVisible();
  await page.getByRole('link', { name: 'Carry on writing' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Manzanitas');
  await expect(writingBox(page)).toHaveText('Half a sentence');
});

test('words are saved while the writer types, without pressing anything', async ({ page, openDevice }) => {
  await page.clock.install({ time: new Date(2026, 11, 20, 9) });
  await openNewArticle(page);
  // Saving begins only when the clock goes on.
  await page.clock.pauseAt(new Date(2026, 11, 20, 10));
  await page.getByLabel('Title', { exact: true }).fill('Ferns');
  await expect(page.getByText('Saving…')).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(page.getByText(SAVED)).toBeVisible();
  const phone = await openDevice();
  await phone.goto(page.url());
  await expect(phone.getByLabel('Title', { exact: true })).toHaveValue('Ferns');
});

test('words typed without a connection are kept, even when the page is closed', async ({ page, context }) => {
  const article = await sendArticle(page, { title: 'Lichens' });
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
  await page.route('/api/**', (route) => route.abort());
  await writingBox(page).fill('Words typed on the train.');
  await saveChanges(page);
  await expect(page.getByText('Nothing is lost.')).toBeVisible();
  await page.close();
  const later = await context.newPage();
  await later.goto(`/article#${article.id}`);
  await expect(writingBox(later)).toHaveText('Words typed on the train.');
  await saveChanges(later);
  await expect(later.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
});

test('words kept by a window that was closed are not lost while a second window is open', async ({ page, context }) => {
  const article = await sendArticle(page, { title: 'Lichens' });
  const second = await context.newPage();
  for (const window of [page, second]) {
    await window.goto(`/article#${article.id}`);
    await expect(writingBox(window)).toHaveText('Some words.');
  }
  await page.route('/api/**', (route) => route.abort());
  await writingBox(page).fill('Words typed on the train.');
  await saveChanges(page);
  await expect(page.getByText('Nothing is lost.')).toBeVisible();
  await page.close();
  await second.reload();
  await expect(writingBox(second)).toHaveText('Words typed on the train.');
  await expect(second.getByText(SAVED)).toBeVisible();
});

test('the writer is told to keep the page open when words cannot be kept anywhere', async ({ page, context }) => {
  await blockStorage(context);
  await openNewArticle(page);
  await page.route('/api/**', (route) => route.abort());
  await writingBox(page).fill('Forty years on the mountain.');
  await expect(page.getByText('Keep this page open until your words are saved.')).toBeVisible();
  await page.unroute('/api/**');
  await finishLater(page);
  await expect(page.getByRole('heading', { name: 'Saved, but not sent yet' })).toBeVisible();
});

test('a writer whose browser remembers nothing is given the link that leads back', async ({ page, context }) => {
  await refuseCookies(context);
  await openNewArticle(page);
  await writingBox(page).fill('Forty years on the mountain.');
  await finishLater(page);
  await expect(page.getByText('This computer will not remember your article.')).toBeVisible();
  const [address] = (await page.getByText('Open this link to carry on with my article:').innerText()).match(/http\S+/);
  await page.goto('about:blank');
  await page.goto(address);
  await expect(writingBox(page)).toHaveText('Forty years on the mountain.');
});

test('a page that cannot open says so, and opens when it is tried again', async ({ page }) => {
  for (const [address, name] of [['/article', 'Send an article'], ['/newsletter', 'Editor’s page']]) {
    await page.route('**/js/dates.js', (route) => route.abort());
    await page.goto(address);
    await expect(page.getByText('This page has not opened. Check your internet connection')).toBeVisible();
    await page.unroute('**/js/dates.js');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }
});

test('an event is still an event when the writer comes back', async ({ page }) => {
  await openNewArticle(page);
  await page.getByText('A walk, talk or other event').click();
  await page.getByLabel('Date and time').fill('Saturday, January 16, 10 am');
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'A walk, talk or other event' })).toBeChecked();
  await expect(page.getByLabel('Date and time')).toHaveValue('Saturday, January 16, 10 am');
});

test('an answer that comes late leaves the next article alone', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  const address = `**/api/articles/${article.id}`;
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
  let letGo;
  const isHeld = new Promise((resolve) => {
    page.route(address, async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      resolve();
      await new Promise((go) => { letGo = go; });
      return route.continue();
    });
  });
  await writingBox(page).fill('The walk is canceled.');
  await isHeld;
  await publish(await openDevice(), [article]);
  await page.goto('/article#new');
  await expect(page.getByRole('heading', { name: 'Send an article' })).toBeVisible();
  await writingBox(page).fill('Another article.');
  const answer = page.waitForResponse(address);
  letGo();
  await (await answer).finished();
  await finishLater(page);
  await expect(page.getByRole('heading', { name: 'Saved, but not sent yet' })).toBeVisible();
  await page.getByRole('link', { name: 'Keep writing' }).click();
  await expect(writingBox(page)).toHaveText('Another article.');
});

test('a new article is made only once, even when the first answer does not come back', async ({ page }) => {
  await openNewArticle(page);
  let isLost = false;
  await page.route('**/api/articles', async (route) => {
    if (isLost) return route.continue();
    isLost = true;
    await route.fetch();
    return route.abort();
  });
  await page.getByLabel('Title', { exact: true }).fill('Manzanitas');
  await expect(page.getByText('Your words are safe on this computer, and will be saved later.')).toBeVisible();
  await page.goto('/article');
  await expect(page.getByRole('heading', { name: 'Your articles' })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('link', { name: 'Carry on writing' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Manzanitas');
  await finishLater(page);
  await expect(page.getByRole('heading', { name: 'Saved, but not sent yet' })).toBeVisible();
});

test('text pasted from Word keeps bold, italics and links but not its styling', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), {
    'text/html': `<html><head><style>p { color: red }</style></head><body><!--StartFragment-->
      <p class="MsoNormal" style="font-size:9pt;color:red"><b>Bold</b> and <i>slanted</i> and <a href="https://www.cnps.org">a link</a><o:p></o:p></p>
      <h1>A heading</h1><p class="MsoNormal">The end.</p><!--EndFragment--></body></html>`,
  });
  const text = preview(page).locator('.article-body');
  await expect(text.locator('strong')).toHaveText('Bold');
  await expect(text.locator('em')).toHaveText('slanted');
  await expect(text.getByRole('link', { name: 'a link' })).toHaveAttribute('href', 'https://www.cnps.org');
  await expect(text.getByRole('heading', { name: 'A heading' })).toBeVisible();
  await expect(text.getByText('The end.')).not.toHaveCSS('color', 'rgb(255, 0, 0)');
});

test('a list pasted from Word is a list, although Word sends it as separate lines', async ({ page }) => {
  await openNewArticle(page);
  const line = (level, mark, words) =>
    `<p class="MsoListParagraph" style="mso-list:l0 level${level} lfo1"><span style="mso-list:Ignore">${mark}<span>&nbsp;&nbsp;</span></span>${words}</p>`;
  await paste(writingBox(page), {
    'text/html': `<p class="MsoNormal">Bring:</p>${line(1, '1.', 'Water')}${line(2, '\u00b7', 'at least a quart')}${line(1, '2.', 'Lunch')}<p class="MsoNormal">See you there.</p>`,
  });
  const text = preview(page).locator('.article-body');
  await expect(text.locator('ol > li')).toHaveText([/^Water/, 'Lunch']);
  await expect(text.locator('ol > li > ul > li')).toHaveText(['at least a quart']);
});

test('pictures that cannot come along with pasted words are mentioned', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), { 'text/html': '<p>An oak.</p><p><img width="300" src="file:///C:/Users/rosa/AppData/clip_image001.png"></p>' });
  await expect(page.getByText('A picture did not come along with the words. Use “Add a photo” to add it.')).toBeVisible();
});

test('a Word file brings its title, words, photo and caption', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('Spring walk.docx', [
    { text: 'What we saw in spring', style: 'Title' },
    { text: 'First we walked.' },
    { isPicture: true },
    { text: 'Figure 1. Poppies near the gate', style: 'caption' },
    { text: 'Then we rested.', isBold: true },
  ], await createPhoto(page, 'poppies.png')));
  await expect(page.getByText('Your words from Spring walk.docx are here now.')).toBeVisible();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('What we saw in spring');
  await expect(page.getByLabel('Caption for photo 1')).toHaveValue('Poppies near the gate');
  await expect(preview(page).locator('.article-body > *')).toHaveText(['First we walked.', 'Poppies near the gate', 'Then we rested.']);
  await expect(photoIn(preview(page), 'Poppies near the gate')).toHaveJSProperty('naturalWidth', 1120);
});

test('a Word file is added after the words that are already there', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Oaks');
  await writingBox(page).fill('Typed first.');
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('More.docx', [{ text: 'From the file.' }]));
  await expect(preview(page).locator('.article-body > *')).toHaveText(['Typed first.', 'From the file.']);
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Oaks');
});

const BUCKEYES = 'The buckeyes lose their leaves long before the oaks do, and the creek keeps a little water in its deepest pools all summer.';

test('many words that disappear at once can be put back', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).fill(BUCKEYES);
  await writingBox(page).press('ControlOrMeta+a');
  await writingBox(page).press('Delete');
  await expect(page.getByText('Most of the words were just taken out.')).toBeVisible();
  await page.getByRole('button', { name: 'Put them back' }).click();
  await expect(writingBox(page)).toHaveText(BUCKEYES);
});

test('the question about words that were taken out goes away when an earlier version is back', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Buckeyes', body: `<p>${BUCKEYES}</p>` });
  await page.goto(`/article#${article.id}`);
  await writingBox(page).fill('Few words.');
  await expect(page.getByText('Most of the words were just taken out.')).toBeVisible();
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await page.getByRole('button', { name: 'Go back to this one' }).click();
  await expect(writingBox(page)).toHaveText(BUCKEYES);
  await expect(page.getByText('Most of the words were just taken out.')).toBeHidden();
});

test('words typed while the earlier versions are shown are kept when going back to one of them', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks', body: `<p>${'Many words about oaks. '.repeat(10)}</p>` });
  await changeArticle(page, article, { body: '<p>Few words.</p>' });
  await page.goto(`/article#${article.id}`);
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await writingBox(page).fill('My last words.');
  await page.getByRole('button', { name: 'Go back to this one' }).click();
  await expect(writingBox(page)).toContainText('Many words about oaks.');
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await expect(page.getByText('3 words: My last words.')).toBeVisible();
});

test('an article that is pasted a second time can take the place of the first', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), { 'text/html': `<p>${BUCKEYES}</p>` });
  await paste(writingBox(page), { 'text/html': `<p>${BUCKEYES} The jays know.</p>` });
  await expect(page.getByText('The article is in the box twice now.')).toBeVisible();
  await page.getByRole('button', { name: 'Keep only the new one' }).click();
  await expect(writingBox(page)).toHaveText(`${BUCKEYES} The jays know.`);
});

test('words that take the place of a heading are ordinary words', async ({ page }) => {
  await openNewArticle(page);
  const ways = {
    typed: () => page.keyboard.type('Buckeyes.'),
    pasted: () => pasteParagraphs(page, ['Buckeyes.']),
    'typed after deleting': async () => {
      await page.keyboard.press('Delete');
      await page.keyboard.type('Buckeyes.');
    },
  };
  for (const [name, replace] of Object.entries(ways)) {
    await writingBox(page).press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await paste(writingBox(page), { 'text/html': '<h2>Acorns</h2><p>They fall.</p>' });
    await expect(preview(page).getByRole('heading', { name: 'Acorns' })).toBeVisible();
    await writingBox(page).press('ControlOrMeta+a');
    await replace();
    await expect(preview(page).getByRole('paragraph'), name).toHaveText('Buckeyes.');
  }
});

test('what replaces a paragraph that was chosen with three clicks leaves the next one alone', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), { 'text/html': '<p>Acorns fall.</p><h2>Buckeyes</h2><p>They bloom.</p>' });
  const ways = [
    ['Acorns fall.', () => page.keyboard.type('Acorns ripen.'), ['Acorns ripen.', 'Buckeyes', 'They bloom.']],
    ['Acorns ripen.', () => pasteParagraphs(page, ['Acorns are green.', 'Then they are brown.']), ['Acorns are green.', 'Then they are brown.', 'Buckeyes', 'They bloom.']],
    ['Then they are brown.', () => page.keyboard.press('Delete'), ['Acorns are green.', 'Buckeyes', 'They bloom.']],
  ];
  for (const [words, replace, expected] of ways) {
    await writingBox(page).getByText(words).click({ clickCount: 3 });
    await replace();
    await expect(preview(page).locator('.article-body').locator('p, h3')).toHaveText(expected);
    await expect(preview(page).getByRole('heading', { name: 'Buckeyes' })).toBeVisible();
  }
});

test('Undo above the text takes back what was done in the text, and nothing else', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).click();
  await page.keyboard.type('Acorns fall.');
  await page.getByLabel('Title', { exact: true }).click();
  await page.keyboard.type('Oaks');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(writingBox(page)).toHaveText('');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Oaks');
});

test('Undo brings back a text that was replaced as a whole, in one step', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), { 'text/html': '<h2>Acorns</h2><p>They fall.</p>' });
  for (const replace of [() => page.keyboard.type('Buckeyes.'), () => pasteParagraphs(page, ['Buckeyes.', 'They bloom.'])]) {
    await writingBox(page).press('ControlOrMeta+a');
    await replace();
    await expect(writingBox(page).locator('h3')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(writingBox(page).locator('h3, p')).toHaveText(['Acorns', 'They fall.']);
  }
});

test('the cursor is never behind the buttons above a long text', async ({ page }) => {
  await openNewArticle(page);
  await pasteParagraphs(page, Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}.`));
  for (let i = 39; i > 0; i -= 1) {
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => isCursorInView(writingBox(page)), `paragraph ${i}`).toBe(true);
  }
});

test('the lines of a poem stay together as they are typed', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).click();
  await page.keyboard.type('First the rain,\nthen the oaks.\n\nFirst the acorns,\nthen the jays.');
  await expect(preview(page).getByRole('paragraph')).toHaveText(
    ['First the rain, then the oaks.', 'First the acorns, then the jays.'], { useInnerText: true });
});

test('a title that is also in the text is printed only once', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Oaks of Marin');
  await paste(writingBox(page), { 'text/html': '<p><b>OAKS OF MARIN</b></p><p>Acorns.</p>' });
  await expect(preview(page)).toContainText('Acorns.');
  await expect(preview(page).getByText('Oaks of Marin')).toHaveCount(1);
});

test('pressing on something in the preview leads to the place where it is changed', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Oaks');
  await writingBox(page).fill('Acorns.');
  await preview(page).getByText('Acorns.').click();
  await expect(writingBox(page)).toBeFocused();
  await preview(page).getByRole('heading', { name: 'Oaks' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
});

test('on a phone a long article does not push the button for sending far down', async ({ openDevice }) => {
  const phone = await openDevice({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const { id } = await sendArticle(phone, { title: 'Oaks', body: `<p>${BUCKEYES}</p>`.repeat(20) });
  await phone.goto(`/article#${id}`);
  const preview = phone.getByRole('region', { name: 'How it will look' });
  await expect(phone.getByRole('button', { name: 'Show all of it' })).toBeVisible();
  const { height: short } = await preview.boundingBox();
  await phone.getByRole('button', { name: 'Show all of it' }).click();
  await expect(phone.getByRole('button', { name: 'Show less of it' })).toBeVisible();
  const { height: long } = await preview.boundingBox();
  expect(short).toBeLessThan(1000);
  expect(long).toBeGreaterThan(3000);
});

test('on a phone the last button of a long article can be reached', async ({ openDevice }) => {
  const phone = await openDevice({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const { id } = await sendArticle(phone, { title: 'Oaks', body: `<p>${BUCKEYES}</p>`.repeat(20) });
  await phone.goto(`/article#${id}`);
  await expect(phone.getByRole('button', { name: 'Show all of it' })).toBeVisible();
  await phone.mouse.move(200, 400);
  await phone.mouse.wheel(0, 20_000);
  await expect(phone.getByRole('button', { name: 'Remove this article' })).toBeInViewport({ ratio: 1 });
});

test('a file that cannot be read is explained, with another way to go on', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Use a Word file').setInputFiles({ name: 'Oaks.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') });
  await expect(page.getByText('This page cannot read Oaks.pdf. Open it yourself, copy the words, and paste them here.')).toBeVisible();
});

test('a link copied from an email leads to the page itself, not to the email service', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), {
    'text/html': '<p>See <a href="https://nam02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fwww.cnps.org%2Fmarin&data=05">our page</a>.</p>',
  });
  await expect(preview(page).getByRole('link', { name: 'our page' })).toHaveAttribute('href', 'https://www.cnps.org/marin');
});

test('chosen words become a link', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).fill('Look at our page for more.');
  await selectText(writingBox(page), 'our page');
  await page.getByRole('button', { name: 'Add a link' }).click();
  await page.getByLabel('Web or email address').fill('not an address');
  await page.getByRole('button', { name: 'Add the link' }).click();
  await expect(page.getByText('We could not use that address.')).toBeVisible();
  await page.getByLabel('Web or email address').fill('www.cnps.org');
  await page.getByRole('button', { name: 'Add the link' }).click();
  await expect(preview(page).getByRole('link', { name: 'our page' })).toHaveAttribute('href', 'https://www.cnps.org');
});

test('a weekday that does not fit the date is pointed out', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 20));
  await openNewArticle(page);
  await page.getByText('A walk, talk or other event').click();
  await page.getByLabel('Date and time').fill('Saturday, January 14, 10 am');
  await page.getByLabel('Place').click();
  await expect(page.getByText('January 14, 2027 is a Thursday, not a Saturday.')).toBeVisible();
  await page.getByLabel('Date and time').fill('Saturday, January 16, 10 am');
  await page.getByLabel('Place').click();
  await expect(page.getByText('That is Saturday, January 16, 2027.')).toBeVisible();
});

test('dates are understood the way people write them', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 20));
  await openNewArticle(page);
  await page.getByText('A walk, talk or other event').click();
  const when = page.getByLabel('Date and time');
  const answer = page.locator('.field', { has: when }).locator('.message');
  for (const [text, expected] of [
    ['Sat 1/9 at noon', 'That is Saturday, January 9, 2027.'],
    ['January 9, 1 to 3 pm', 'That is Saturday, January 9, 2027.'],
    ['1-9-2027 at 10', 'That is Saturday, January 9, 2027.'],
    ['Saturday and Sunday, January 9 and 10', ''],
    ['Saturday, January 9-10', ''],
    ['Sunday, January 9', 'January 9, 2027 is a Saturday, not a Sunday.'],
    ['Tuesdays, January 5, 12 and 20', 'January 20, 2027 is a Wednesday, not a Tuesday.'],
    ['We march 5 miles', 'Please give the month and the day, such as January 9.'],
  ]) {
    await when.fill(text);
    await when.blur();
    await expect(answer, text).toHaveText(expected);
  }
});

test('a photo that was taken out can be put back with its caption', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Oaks');
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'oak.png'));
  await page.getByLabel('Caption for photo 1').fill('A valley oak');
  await expect(photoIn(preview(page), 'A valley oak')).toHaveCount(1);
  await page.getByRole('button', { name: 'Take out photo 1' }).click();
  await expect(page.getByText('This photo has been taken out.')).toBeVisible();
  await expect(preview(page).locator('img')).toHaveCount(0);
  await page.getByRole('button', { name: 'Put the photo back' }).click();
  await expect(page.getByLabel('Caption for photo 1')).toHaveValue('A valley oak');
  await expect(photoIn(preview(page), 'A valley oak')).toHaveJSProperty('naturalWidth', 1120);
});

test('a photo stays beside its paragraph while the text around it changes', async ({ page }) => {
  await openNewArticle(page);
  await pasteParagraphs(page, ['The oak at the gate:', 'Then the way back.']);
  await addPhoto(page, 1, 'The old oak');
  await page.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
  await expect(page.getByText('The photo is now after paragraph 1 of 2.')).toBeVisible();
  await writingBox(page).press('ControlOrMeta+Home');
  await page.keyboard.type('We met at ten.\n');
  await expect(preview(page).locator('.article-body p')).toHaveText(['We met at ten.', 'The oak at the gate:', 'The old oak', 'Then the way back.']);
});

test('two photos after the same paragraph can change places', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).fill('Trees of Marin.');
  await addPhoto(page, 1, 'An oak');
  await addPhoto(page, 2, 'A bay');
  await page.getByRole('button', { name: 'Move up photo 2 in the text' }).click();
  await expect(page.getByText('The photo is now above photo 1.')).toBeVisible();
  await expect(preview(page).locator('.article-body p')).toHaveText(['Trees of Marin.', 'A bay', 'An oak']);
  await page.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
  await expect(page.getByText(/^The photo is now/)).toHaveText(['The photo is now above photo 2.']);
  await expect(preview(page).locator('.article-body p')).toHaveText(['Trees of Marin.', 'An oak', 'A bay']);
});

test('the same photo is not added twice, and the page says so', async ({ page }) => {
  await openNewArticle(page);
  const photo = await createPhoto(page, 'oak.png');
  await page.getByLabel('Add a photo').setInputFiles(photo);
  await expect(page.getByText('1 photo added.')).toBeVisible();
  await page.getByLabel('Add another photo').setInputFiles(photo);
  await expect(page.getByText('oak.png is here already, so it was not added again.')).toBeVisible();
  await expect(page.getByLabel(/^Caption for photo/)).toHaveCount(1);
});

test('a file that is not a photo is explained by name', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Add a photo').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('words') });
  await expect(page.getByText('notes.txt is not a photo we can use.')).toBeVisible();
});

test('photos added on a phone go with the article that is open on the computer', async ({ page, openDevice }) => {
  await page.clock.install();
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Oaks');
  await page.getByRole('button', { name: 'Add photos from my phone' }).click();
  await expect(page.getByRole('img', { name: 'Square code for your phone' })).toBeVisible();
  const phone = await openDevice({ viewport: { width: 375, height: 812 }, hasTouch: true });
  await phone.goto(`${page.url()}/photos`);
  await expect(phone.getByText('These go with “Oaks”.')).toBeVisible();
  await phone.getByLabel('Add a photo').setInputFiles(await createPhoto(phone, 'IMG_1.png'));
  await expect(phone.getByText('1 photo added.')).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(page.getByLabel('Caption for photo 1')).toBeVisible();
});

test('words that are changed back while they are being saved stay that way, even when the page is closed at once', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  const title = page.getByLabel('Title', { exact: true });
  await expect(title).toHaveValue('Oaks');
  // The first words that are saved reach the server, but its answer does not come back.
  let isLost = false;
  const arrived = new Promise((resolve) => {
    page.route(`**/api/articles/${article.id}`, async (route) => {
      if (isLost || route.request().method() !== 'PATCH') return route.continue();
      isLost = true;
      await route.fetch();
      return resolve();
    });
  });
  await title.fill('Oak');
  await arrived;
  await title.fill('Oaks');
  await page.reload();
  await expect(title).toHaveValue('Oaks');
  await saveChanges(page);
  await expect(page.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
  const phone = await openDevice();
  await phone.goto(`/article#${article.id}`);
  await expect(phone.getByLabel('Title', { exact: true })).toHaveValue('Oaks');
});

test('the same words changed in two places are never lost without asking', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
  await changeArticle(page, article, { body: '<p>Words from the other computer.</p>' });
  await writingBox(page).fill('Words from this computer.');
  await saveChanges(page);
  await expect(page.getByText('This article was also changed in another place')).toBeVisible();
  await page.getByRole('button', { name: 'Keep what is on this page' }).click();
  await saveChanges(page);
  await expect(page.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
  await page.getByRole('link', { name: 'Keep writing' }).click();
  await expect(writingBox(page)).toHaveText('Words from this computer.');
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await page.getByRole('listitem').filter({ hasText: 'Words from the other computer.' }).getByRole('button', { name: 'Go back to this one' }).click();
  await expect(writingBox(page)).toHaveText('Words from the other computer.');
});

test('a question about two versions leaves the words that are being typed in view', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks', body: '<p>Many words about oaks.</p>'.repeat(30) });
  await page.goto(`/article#${article.id}`);
  await writingBox(page).press('ControlOrMeta+End');
  await changeArticle(page, article, { body: '<p>Words from the other computer.</p>' });
  await page.keyboard.type(' Acorns fall');
  await expect(page.getByText('This article was also changed in another place')).toBeVisible();
  await expect.poll(() => isCursorInView(writingBox(page))).toBe(true);
  await page.keyboard.type(' in October.');
  await expect(writingBox(page).getByRole('paragraph').last()).toHaveText('Many words about oaks. Acorns fall in October.');
});

test('the keyboard goes on from the button that opened a panel when the panel is closed', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  const opener = page.getByRole('button', { name: 'Go back to an earlier version' });
  await opener.press('Enter');
  await expect(page.getByRole('heading', { name: 'Earlier versions' })).toBeFocused();
  await page.getByRole('button', { name: 'Close' }).press('Enter');
  await expect(opener).toBeFocused();
});

test('a removed article can be put back', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Manzanitas');
  await finishLater(page);
  await page.getByRole('link', { name: 'Keep writing' }).click();
  await page.getByRole('button', { name: 'Remove this article' }).click();
  await expect(page.getByRole('heading', { name: 'Removed articles' })).toBeVisible();
  await page.getByRole('button', { name: 'Put it back' }).click();
  await expect(page.getByRole('link', { name: 'Carry on writing' })).toBeVisible();
});

test('the editor’s question is shown to the writer, and the answer comes back to the editor', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  const editor = await openDevice();
  await openNewsletter(editor);
  await editor.getByRole('link', { name: 'Read it' }).click();
  await editor.getByRole('link', { name: 'Ask the writer a question' }).click();
  await editor.getByLabel('Your question').fill('Which oak do you mean?');
  await editor.getByRole('button', { name: 'Ask this question' }).click();
  await expect(editor.getByRole('heading', { name: 'Your question is with the article' })).toBeVisible();
  const mail = editor.getByRole('link', { name: 'Put them in an email' });
  await expect(mail).toHaveAttribute('href', new RegExp(`^mailto:rosa@example\\.com\\?.*Which%20oak.*${article.id}$`));
  await page.goto('/article');
  await expect(page.getByText('The editor has a question for you')).toBeVisible();
  await page.getByRole('link', { name: 'Read and answer' }).click();
  await expect(page.getByText('Which oak do you mean?')).toBeVisible();
  await page.getByLabel('Your answer').fill('The valley oak.');
  await send(page);
  await expect(page.getByRole('heading', { name: 'Your article has arrived' })).toBeVisible();
  await editor.getByRole('link', { name: 'Back to the newsletter' }).last().click();
  await expect(editor.getByText('From Rosa Lee. You asked a question')).toBeVisible();
  await editor.reload();
  await editor.getByRole('link', { name: 'Read it' }).click();
  await expect(editor.getByText('Rosa Lee answered:')).toBeVisible();
  await expect(editor.getByText('The valley oak.')).toBeVisible();
});

test('a second question that comes while the writer types leaves the typing alone, and the first answer in view', async ({ page, openDevice }) => {
  const { id } = await sendArticle(page, { title: 'Oaks' });
  const editor = await openDevice();
  await signIn(editor);
  const ask = (question) => editor.request.post(`/api/articles/${id}/ask`, { data: { question } });
  await ask('Which oak do you mean?');
  await page.goto(`/article#${id}`);
  await page.getByLabel('Your answer').fill('The valley oak.');
  await expect(page.getByText(SAVED)).toBeVisible();
  await ask('Where does it stand?');
  await writingBox(page).click();
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.type(' And more');
  await expect(page.getByText('Where does it stand?')).toBeVisible();
  await page.keyboard.type(' about oaks.');
  await expect(writingBox(page)).toHaveText('Some words. And more about oaks.');
  await expect(page.getByLabel('Your answer')).toHaveValue('');
  await expect(page.getByText('What you answered before:')).toBeVisible();
  await expect(page.getByText('The valley oak.')).toBeVisible();
});

test('words that come after the newsletter has gone out are shown, and can begin a new article', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
  await publish(await openDevice(), [article]);
  await writingBox(page).fill('The walk is canceled.');
  await expect(page.getByText('This was published in January 2027, so it can no longer be changed.')).toBeVisible();
  await expect(page.getByText('Your last words came after the newsletter had gone out, so they are not in it.')).toBeVisible();
  await page.getByRole('button', { name: 'Start a new article with them' }).click();
  await expect(writingBox(page)).toHaveText('The walk is canceled.');
  await expect(page.getByText(/^Saved .* Not sent yet\.$/)).toBeVisible();
});

test('the words of an article that the editor has deleted can begin a new one', async ({ page, openDevice }) => {
  const { id } = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
  const editor = await openDevice();
  await signIn(editor);
  await editor.request.delete(`/api/articles/${id}`);
  await writingBox(page).fill('My best words.');
  await expect(page.getByText('The editor has deleted this article, so your words can no longer be saved in it.')).toBeVisible();
  await page.getByRole('button', { name: 'Start a new article with them' }).click();
  await expect(page.getByText(/^Saved .* Not sent yet\.$/)).toBeVisible();
  await expect(writingBox(page)).toHaveText('My best words.');
  await page.goto('/article');
  await expect(page.getByRole('listitem').filter({ hasText: 'Not sent yet' })).toHaveCount(1);
});

test('an article stays open to changes until its newsletter has gone out', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  const editor = await openDevice();
  await openNewsletter(editor);
  await editor.getByRole('link', { name: 'Read it' }).click();
  await editor.getByRole('button', { name: 'Add to the newsletter' }).click();
  await expect(editor.getByText('This has been added.')).toBeVisible();
  await page.goto('/article');
  await expect(page.getByText('Approved for January 2027')).toBeVisible();
  await page.getByRole('link', { name: 'Open', exact: true }).click();
  await writingBox(page).fill('Better words.');
  await saveChanges(page);
  await expect(page.getByText('The editor will see your changes.')).toBeVisible();
  await editor.reload();
  await expect(editor.frameLocator('iframe').getByText('Some words.')).toBeVisible();
  await editor.getByRole('button', { name: 'It has gone out' }).click();
  await expect(editor.getByText('This newsletter has gone out.', { exact: true })).toBeVisible();
  await page.goto(`/article#${article.id}`);
  await page.reload();
  await expect(page.getByText('This was published in January 2027, so it can no longer be changed.')).toBeVisible();
  await expect(preview(page)).toContainText('Some words.');
});

test('a published article is shown as it was printed', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await publish(await openDevice(), [article]);
  await page.goto('/article');
  await expect(page.getByText('Published in January 2027')).toBeVisible();
  await page.getByRole('link', { name: 'Read it' }).click();
  await expect(preview(page)).toContainText('Some words.');
  await expect(writingBox(page)).toHaveCount(0);
});

test('a new article starts from one that was published before', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { kind: 'event', title: 'Nursery Day', when: 'Tuesday, January 12, 9 am', where: 'Greenhouse' });
  await publish(await openDevice(), [article]);
  await page.goto(`/article#${article.id}`);
  await page.getByRole('button', { name: 'Start a new article from this one' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Nursery Day');
  await expect(page.getByText(/^Saved .* Not sent yet\.$/)).toBeVisible();
  await page.clock.setFixedTime(new Date(2026, 11, 20));
  await page.getByLabel('Date and time').fill('Tuesday, February 9, 9 am');
  await send(page);
  await expect(page.getByRole('heading', { name: 'Your article has arrived' })).toBeVisible();
  await page.getByRole('link', { name: 'See your articles' }).click();
  await page.getByRole('link', { name: 'Read it' }).click();
  await expect(preview(page)).toContainText('Tuesday, January 12, 9 am');
});

test('only the article itself is printed', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks', body: '<p>Acorns.</p>' });
  await publish(await openDevice(), [article]);
  await page.goto(`/article#${article.id}`);
  await page.evaluate(() => { window.print = () => {}; });
  await page.getByRole('button', { name: 'Print a copy' }).click();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-sheet .newsletter')).toContainText('Acorns.');
  await expect(page.locator('main')).toBeHidden();
  await expect(page.locator('header')).toBeHidden();
});

test('a link that leads nowhere is explained', async ({ page }) => {
  await page.goto('/article#aaaaaaaaaaaaaaaaaaaa');
  await expect(page.getByText('That link does not lead to an article.')).toBeVisible();
});
