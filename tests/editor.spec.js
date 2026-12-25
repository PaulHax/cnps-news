import { readFile } from 'node:fs/promises';
import { changeArticle, createPhoto, createWordFile, expect, openNewsletter, paste, sendArticle, signIn, test, writingBox } from './helpers.js';

const newsletter = (page) => page.frameLocator('iframe').locator('.newsletter');

const headings = (page) => newsletter(page).getByRole('heading');

const outline = (page) => page.locator('.outline li');

const PIECES = [
  { title: 'Welcome', body: '<p>Hello all.</p>' },
  { title: 'Field Trips' },
  { title: 'Ring Mountain', body: '<p>Bring water.</p>', inside: true },
  { title: 'Mount Burdell', body: '<p>Bring lunch.</p>', inside: true },
  { title: 'Poetry', body: '<p>A poem.</p>' },
];

test('the editor’s page needs the password, once', async ({ page }) => {
  await page.goto('/newsletter');
  await page.getByLabel('Password', { exact: true }).fill('Practice');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByText('That is not the password.')).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill('practice');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: 'Start a newsletter' })).toBeVisible();
  await page.goto('/newsletter');
  await expect(page.getByRole('heading', { name: 'Start a newsletter' })).toBeVisible();
});

test('an article that was sent is read, then added at a chosen place', async ({ page, openDevice }) => {
  await sendArticle(await openDevice(), { title: 'Oaks of Marin', body: '<p>Acorns.</p>', note: 'Please check the Latin.' });
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Read it' }).click();
  await expect(page.getByText('Please check the Latin.')).toBeVisible();
  await expect(newsletter(page)).toContainText('Acorns.');
  await page.getByRole('link', { name: 'Add to the newsletter' }).click();
  await expect(page.getByRole('heading', { name: 'Where should “Oaks of Marin” go?' })).toBeVisible();
  await page.getByRole('button', { name: 'Put it here, under “Field Trips”' }).last().click();
  await expect(page.getByText('This has been added.')).toBeVisible();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Oaks of Marin', 'Poetry']);
  await expect(page.getByText('Nothing new has been sent to you.')).toBeVisible();
});

test('the editor writes an article and sees it in the newsletter while typing', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Write an article' }).click();
  await page.getByRole('button', { name: 'Put it here', exact: true }).first().click();
  await page.getByLabel('Title', { exact: true }).fill('From the President');
  await writingBox(page).fill('It was a good year.');
  await expect(newsletter(page)).toContainText('It was a good year.');
  await page.getByRole('button', { name: 'Done' }).first().click();
  await expect(outline(page).first()).toContainText('From the President');
  await page.reload();
  await expect(newsletter(page)).toContainText('It was a good year.');
});

test('pressing everything twice does everything once', async ({ page }) => {
  await signIn(page);
  await page.goto('/newsletter');
  await page.getByRole('button', { name: 'Start this newsletter' }).dblclick();
  await page.getByRole('link', { name: 'Write an article' }).dblclick();
  await page.getByLabel('Title', { exact: true }).fill('Oaks');
  await page.getByRole('button', { name: 'Done' }).first().dblclick();
  await page.getByRole('link', { name: 'Write an article' }).dblclick();
  await expect(page.getByRole('heading', { name: 'Where should your article go?' })).toBeVisible();
  await page.getByRole('button', { name: 'Put it at the end' }).dblclick();
  await page.getByLabel('Title', { exact: true }).fill('Ferns');
  await page.getByRole('button', { name: 'Done' }).first().dblclick();
  await expect(outline(page)).toHaveText([/^Oaks/, /^Ferns/]);
  await page.getByRole('link', { name: 'All newsletters' }).dblclick();
  await expect(page.getByRole('link', { name: 'Open' })).toHaveCount(1);
});

test('a button that fails says so, and works when pressed again', async ({ page }) => {
  await signIn(page);
  await page.goto('/newsletter');
  await page.route('/api/issues', (route) => route.abort());
  await page.getByRole('button', { name: 'Start this newsletter' }).click();
  await expect(page.getByText('That did not work. Check your internet connection, then press “Start this newsletter” again.')).toBeVisible();
  await page.unroute('/api/issues');
  await page.getByRole('button', { name: 'Start this newsletter' }).click();
  await expect(page.getByRole('heading', { name: '1. Add articles' })).toBeVisible();
});

test('an article that was started by mistake leaves nothing behind', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Write an article' }).click();
  await page.getByRole('button', { name: 'Put it at the end' }).click();
  await expect(page.getByRole('heading', { name: 'Write an article' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).first().click();
  await expect(outline(page)).toHaveCount(PIECES.length);
});

test('a whole newsletter is pasted in as separate articles', async ({ page }) => {
  await openNewsletter(page, { title: '' });
  await page.getByRole('link', { name: 'Paste in several articles' }).click();
  await paste(page.getByRole('textbox', { name: 'Paste here' }), {
    'text/html': `<h1>January 2027 Newsletter</h1><h2>Welcome</h2><p class="MsoNormal">Hello all.</p>
      <h2>Field Trips</h2><h3>Ring Mountain</h3><p>Bring water.</p><h2>Not this one</h2><p>Old news.</p>`,
  });
  await expect(page.getByRole('heading', { name: 'This has 4 articles in it' })).toBeVisible();
  await page.getByLabel('Not this one').uncheck();
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain']);
  await expect(newsletter(page)).toContainText('January 2027 Newsletter');
});

test('a whole newsletter in a Word file is added as separate articles', async ({ page }) => {
  await openNewsletter(page);
  await page.getByRole('link', { name: 'Paste in several articles' }).click();
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('January.docx', [
    { text: 'Welcome', style: 'heading 1' },
    { text: 'Hello all.' },
    { text: 'Field Trips', style: 'heading 1' },
    { text: 'Ring Mountain', style: 'heading 3' },
    { text: 'Bring water.' },
  ]));
  await expect(page.getByRole('heading', { name: 'This has 3 articles in it' })).toBeVisible();
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain']);
});

test('a section moves with everything under it, and the move can be undone', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Move “Field Trips”' }).click();
  await page.getByRole('button', { name: 'Put it at the end' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Poetry', 'Field Trips', 'Ring Mountain', 'Mount Burdell']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry']);
});

test('an article is taken out and put back', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await newsletter(page).getByText('Bring water.').click();
  await expect(page.getByRole('heading', { name: 'Edit “Ring Mountain”' })).toBeVisible();
  await page.getByRole('button', { name: 'Take it out of the newsletter' }).click();
  await expect(page.getByText('“Ring Mountain” was taken out.')).toBeVisible();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Mount Burdell', 'Poetry']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry']);
});

test('a mistake is pointed out, shown, and gone once it is corrected', async ({ page }) => {
  await openNewsletter(page, { pieces: [{ title: 'Walk', body: '<p>Join us on Saturday, January 14, 2027.</p>' }] });
  const problem = page.getByText('January 14, 2027 is a Thursday, not a Saturday.');
  await expect(problem).toBeVisible();
  await page.getByRole('link', { name: 'Show me' }).click();
  await expect(problem).toBeVisible();
  await writingBox(page).fill('Join us on Saturday, January 16, 2027.');
  await page.getByRole('button', { name: 'Done' }).first().click();
  await expect(page.getByText('Nothing was found that needs checking.')).toBeVisible();
});

test('a warning that is fine does not come back', async ({ page }) => {
  await openNewsletter(page, { pieces: [{ title: 'Poetry', body: '<p>Register here with your heart.</p>' }] });
  await expect(page.getByText('It says “Register here”, but there is no link.')).toBeVisible();
  await page.getByRole('button', { name: 'It is fine' }).click();
  await expect(page.getByText('Nothing was found that needs checking.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Nothing was found that needs checking.')).toBeVisible();
});

const addSentArticle = async (page) => {
  await page.getByRole('link', { name: 'Read it' }).click();
  await page.getByRole('link', { name: 'Add to the newsletter' }).click();
  await expect(page.getByText('This has been added.')).toBeVisible();
};

for (const { choice, printed } of [
  { choice: 'Use the new version', printed: 'Acorns fall in October.' },
  { choice: 'Keep the version I approved', printed: 'Acorns fall in May.' },
]) {
  test(`a writer’s later change waits for the editor, who can choose “${choice}”`, async ({ page, openDevice }) => {
    const writer = await openDevice();
    const article = await sendArticle(writer, { title: 'Oaks', body: '<p>Acorns fall in May.</p>' });
    await openNewsletter(page);
    await addSentArticle(page);
    await changeArticle(writer, article, { body: '<p>Acorns fall in October.</p>' });
    await page.reload();
    await expect(newsletter(page)).toContainText('Acorns fall in May.');
    await page.getByRole('link', { name: 'See the change' }).click();
    await expect(page.locator('del', { hasText: 'May.' })).toBeVisible();
    await expect(page.locator('ins', { hasText: 'October.' })).toBeVisible();
    await page.getByRole('button', { name: choice }).click();
    await expect(page.getByText('Nothing was found that needs checking.')).toBeVisible();
    await expect(newsletter(page)).toContainText(printed);
    await page.reload();
    await expect(newsletter(page)).toContainText(printed);
  });
}

test('the list of upcoming events makes itself, in order of date', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 20));
  await openNewsletter(page, {
    pieces: [
      { kind: 'event', title: 'Seed swap', when: 'Sunday, February 7, 2 pm', where: 'Library', readMore: 'www.cnps.org/seeds' },
      { kind: 'event', title: 'Ring Mountain', when: 'Saturday, January 9, 10 am', where: 'Trailhead' },
    ],
  });
  await page.getByRole('link', { name: 'Add a list of upcoming events' }).click();
  await page.getByRole('button', { name: 'Put it here', exact: true }).first().click();
  await page.getByRole('button', { name: 'Done' }).first().click();
  const list = newsletter(page).locator('.article').filter({ hasText: 'Upcoming Events' });
  await expect(list.locator('p')).toHaveText([/Saturday, January 9, 10 am\s*Ring Mountain/, /Sunday, February 7, 2 pm\s*Seed swap/]);
  await expect(list.getByRole('link', { name: 'Seed swap' })).toHaveAttribute('href', 'https://www.cnps.org/seeds');
});

test('the copied newsletter is the one that is shown, with photos that open anywhere', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Edit “Poetry”' }).click();
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'poppy.png'));
  await page.getByLabel('Caption for photo 1').fill('A poppy');
  await page.getByRole('button', { name: 'Done' }).first().click();
  await page.getByRole('button', { name: 'Copy the newsletter' }).click();
  await expect(page.getByText('The newsletter is copied.')).toBeVisible();
  // The photo is stored on this test's own site, which the server recognizes by a cookie that only pages of the site send.
  const reader = await context.newPage();
  await reader.goto('/any-page');
  await reader.setContent(await page.evaluate(() => navigator.clipboard.readText()));
  await expect(reader.getByRole('heading')).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry']);
  const photo = reader.getByRole('img', { name: 'A poppy' });
  await expect(photo).toHaveAttribute('src', new RegExp(`^${baseURL}/photos/`));
  await expect(photo).toHaveJSProperty('naturalWidth', 1120);
});

test('the next newsletter starts with the parts that were kept, and suggests them again', async ({ page }) => {
  await openNewsletter(page, { title: 'CNPS Marin, December 2026', pieces: PIECES });
  await page.getByRole('button', { name: 'It has gone out' }).click();
  await page.getByRole('link', { name: 'Start the next newsletter' }).click();
  await expect(page.getByLabel('Name of the newsletter')).toHaveValue('CNPS Marin, January 2027');
  await page.getByLabel('Welcome').check();
  await page.getByLabel('Field Trips').check();
  await page.getByRole('button', { name: 'Start this newsletter' }).click();
  await expect(outline(page)).toHaveText([/^Welcome/, /^Field Trips/]);
  await page.getByRole('link', { name: 'All newsletters' }).click();
  await page.getByRole('link', { name: 'Start the next newsletter' }).click();
  await expect(page.getByLabel('Name of the newsletter')).toHaveValue('CNPS Marin, February 2027');
  await expect(page.getByLabel('Welcome')).toBeChecked();
});

test('a newsletter from the old page is brought over', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New' }).click();
  await page.getByLabel('Name').fill('December 2026');
  await page.getByRole('button', { name: 'Create' }).click();
  await paste(page.locator('#paste-area'), { 'text/html': '<h2>Welcome</h2><p>Hello all.</p><h2>Poetry</h2><p>A poem.</p>' });
  await signIn(page);
  await page.goto('/newsletter');
  await page.getByRole('listitem').filter({ hasText: 'December 2026' }).getByRole('button', { name: 'Bring it here' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Poetry']);
});

test('a removed newsletter can be put back', async ({ page }) => {
  await openNewsletter(page, { title: 'January 2027', pieces: PIECES });
  await page.getByRole('button', { name: 'Remove this newsletter' }).click();
  await expect(page.getByRole('heading', { name: 'Removed newsletters' })).toBeVisible();
  await page.getByRole('button', { name: 'Put it back' }).click();
  await page.getByRole('link', { name: 'Open' }).click();
  await expect(outline(page)).toHaveCount(PIECES.length);
});

test('writers see who to ask for help and when articles are due', async ({ page, openDevice }) => {
  await openNewsletter(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Who writers can ask for help').fill('Pat Jones');
  await page.getByLabel('Phone number').fill('415 555 0100');
  await page.getByLabel('When articles are due').fill('Articles are due by January 20.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Writers see this on their page.')).toBeVisible();
  const writer = await openDevice();
  await writer.goto('/article');
  await expect(writer.getByText('Need help? Ask Pat Jones: call 415 555 0100.')).toBeVisible();
  await expect(writer.getByText('Articles are due by January 20.')).toBeVisible();
});

test('the saved copy of everything can be read without the site', async ({ page, context }) => {
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Edit “Poetry”' }).click();
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'poppy.png'));
  await page.getByLabel('Caption for photo 1').fill('A poppy');
  await page.getByRole('button', { name: 'Done' }).first().click();
  await page.getByRole('link', { name: 'Settings' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save a copy of everything' }).click(),
  ]);
  const reader = await context.newPage();
  await reader.route(/^http/, (route) => route.abort());
  await reader.setContent(await readFile(await download.path(), 'utf8'));
  await expect(reader.getByText('Bring lunch.')).toBeVisible();
  await expect(reader.getByRole('img', { name: 'A poppy' })).toHaveJSProperty('naturalWidth', 1120);
});
