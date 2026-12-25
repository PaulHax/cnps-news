import { changeArticle, createPhoto, createWordFile, expect, openNewsletter, paste, publish, ROSA, selectText, sendArticle, signIn, test, writingBox } from './helpers.js';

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
  await expect(page.getByText(/Thank you, Rosa\. “Oaks & Friends” was sent today at/)).toBeVisible();
  await expect(preview(page).getByRole('img', { name: 'A valley oak. Photo by Rosa Lee.' })).toBeVisible();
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

test('an unfinished article is waiting when the writer comes back', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Manzanitas');
  await writingBox(page).fill('Half a sentence');
  await finishLater(page);
  await expect(page.getByRole('heading', { name: 'Your article is saved' })).toBeVisible();
  await page.goto('/article');
  await expect(page.getByRole('heading', { name: 'Your articles' })).toBeVisible();
  await page.getByRole('link', { name: 'Carry on writing' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Manzanitas');
  await expect(writingBox(page)).toHaveText('Half a sentence');
});

test('words are saved while the writer types, without pressing anything', async ({ page, openDevice }) => {
  await page.clock.install();
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Ferns');
  await expect(page.getByText('Saving…')).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(page.getByText(/^Saved today at/)).toBeVisible();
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
  await finishLater(page);
  await expect(page.getByText('Nothing is lost.')).toBeVisible();
  await page.close();
  const later = await context.newPage();
  await later.goto(`/article#${article.id}`);
  await expect(writingBox(later)).toHaveText('Words typed on the train.');
  await finishLater(later);
  await expect(later.getByRole('heading', { name: 'Your article is saved' })).toBeVisible();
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
  await expect(preview(page).getByRole('img', { name: 'Poppies near the gate' })).toBeVisible();
});

test('a Word file is added after the words that are already there', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Oaks');
  await writingBox(page).fill('Typed first.');
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('More.docx', [{ text: 'From the file.' }]));
  await expect(preview(page).locator('.article-body > *')).toHaveText(['Typed first.', 'From the file.']);
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Oaks');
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
  await page.getByRole('button', { name: 'Take out photo 1' }).click();
  await expect(page.getByText('This photo has been taken out.')).toBeVisible();
  await expect(preview(page).getByRole('img')).toHaveCount(0);
  await page.getByRole('button', { name: 'Put the photo back' }).click();
  await expect(page.getByLabel('Caption for photo 1')).toHaveValue('A valley oak');
  await expect(preview(page).getByRole('img', { name: 'A valley oak' })).toBeVisible();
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

test('the same words changed in two places are never lost without asking', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
  await changeArticle(page, article, { body: '<p>Words from the other computer.</p>' });
  await writingBox(page).fill('Words from this computer.');
  await finishLater(page);
  await expect(page.getByText('This article was also changed in another place')).toBeVisible();
  await page.getByRole('button', { name: 'Keep what is on this page' }).click();
  await finishLater(page);
  await expect(page.getByRole('heading', { name: 'Your article is saved' })).toBeVisible();
  await page.getByRole('link', { name: 'Keep writing' }).click();
  await expect(writingBox(page)).toHaveText('Words from this computer.');
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await page.getByRole('listitem').filter({ hasText: 'Words from the other computer.' }).getByRole('button', { name: 'Go back to this one' }).click();
  await expect(writingBox(page)).toHaveText('Words from the other computer.');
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

test('the editor’s question is shown to the writer, who can answer by sending the article again', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  const editor = await openDevice();
  await signIn(editor);
  await editor.request.post(`/api/articles/${article.id}/ask`, { data: { question: 'Which oak do you mean?' } });
  await page.goto('/article');
  await expect(page.getByText('The editor has a question for you')).toBeVisible();
  await page.getByRole('link', { name: 'Read and answer' }).click();
  await expect(page.getByText('Which oak do you mean?')).toBeVisible();
  await writingBox(page).fill('The valley oak.');
  await send(page);
  await expect(page.getByRole('heading', { name: 'Your article has arrived' })).toBeVisible();
});

test('an article stays open to changes until its newsletter has gone out', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  const editor = await openDevice();
  await openNewsletter(editor);
  await editor.getByRole('link', { name: 'Read it' }).click();
  await editor.getByRole('link', { name: 'Add to the newsletter' }).click();
  await expect(editor.getByText('This has been added.')).toBeVisible();
  await page.goto('/article');
  await expect(page.getByText('Approved for January 2027')).toBeVisible();
  await page.getByRole('link', { name: 'Open', exact: true }).click();
  await writingBox(page).fill('Better words.');
  await page.getByRole('button', { name: 'I have finished' }).click();
  await expect(page.getByText('The editor will see your changes.')).toBeVisible();
  await expect(editor.frameLocator('iframe').getByText('Some words.')).toBeVisible();
  await editor.getByRole('button', { name: 'It has gone out' }).click();
  await expect(editor.getByRole('link', { name: 'Start the next newsletter' })).toBeVisible();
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
