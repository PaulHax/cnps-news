import { readFile } from 'node:fs/promises';
import {
  blockStorage, breakSaving, changeArticle, comeBack, createPhoto, createWordFile, expect, holdPhotoAnswers, loseConnection, openNewsletter, paste,
  photoIn, publish, readArticle, refuseCookies, SAVED, sendArticle, signIn, test, writingBox,
} from './helpers.js';

const newsletter = (page) => page.frameLocator('iframe').locator('.newsletter');

const headings = (page) => newsletter(page).getByRole('heading');

const paragraphs = (page) => newsletter(page).locator('.article-body p').filter({ hasNotText: 'By Rosa Lee' });

const outline = (page) => page.locator('.outline li');

const finish = (page) => page.getByRole('button', { name: 'Done' }).first().click();

const PIECES = [
  { title: 'Welcome', body: '<p>Hello all.</p>' },
  { title: 'Field Trips' },
  { title: 'Ring Mountain', body: '<p>Bring water.</p>', inside: true },
  { title: 'Mount Burdell', body: '<p>Bring lunch.</p>', inside: true },
  { title: 'Poetry', body: '<p>A poem.</p>' },
];

const WALK = ['The oak at the gate:', 'Then the way back.', 'We met at ten.'];

const toBody = (lines) => lines.map((line) => `<p>${line}</p>`).join('');

const pasteSeveral = async (page, html) => {
  await page.getByRole('link', { name: 'Paste in several articles' }).click();
  await paste(page.getByRole('textbox', { name: 'Paste here' }), { 'text/html': html });
};

const openSettings = async (page) => {
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
};

const saveCopy = async (page) => {
  await openSettings(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save a copy of everything' }).click(),
  ]);
  return download.path();
};

test('the editor’s page needs the password, once', async ({ page }) => {
  await page.goto('/newsletter');
  await page.getByLabel('Password', { exact: true }).fill('Practice');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByText('That is not the password.')).toBeVisible();
  await page.getByRole('button', { name: 'Show the password' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByLabel('Password', { exact: true }).fill('practice');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: 'Start a newsletter' })).toBeVisible();
  await page.goto('/newsletter');
  await expect(page.getByRole('heading', { name: 'Start a newsletter' })).toBeVisible();
});

test('the editor is told when the computer does not remember the password', async ({ page, context }) => {
  await refuseCookies(context);
  await page.goto('/newsletter');
  await page.getByLabel('Password', { exact: true }).fill('practice');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByText('That is the password, but this computer does not remember it.')).toBeVisible();
});

test('the editor’s page also opens where a site cannot keep anything on the computer', async ({ page, context }) => {
  await blockStorage(context);
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'All newsletters' }).click();
  await expect(page.getByRole('heading', { name: 'All newsletters' })).toBeVisible();
});

test('without the password nothing of the editor’s page can be read or changed', async ({ page, openDevice }) => {
  const { id } = await openNewsletter(page, { pieces: PIECES });
  const stranger = await openDevice();
  await stranger.goto(`/newsletter#${id}`);
  await expect(stranger.getByLabel('Password', { exact: true })).toBeVisible();
  for (const [method, path] of [
    ['GET', '/api/editor'], ['GET', `/api/issues/${id}`], ['PATCH', `/api/issues/${id}`], ['POST', '/api/issues'], ['PUT', '/api/settings'],
    ['GET', '/api/backup'], ['POST', '/api/backup'],
  ]) {
    const response = await stranger.request.fetch(path, { method, ...(method === 'GET' ? {} : { data: {} }) });
    expect(response.status(), `${method} ${path}`).toBe(401);
  }
});

test('the password cannot be found by trying again and again', async ({ page }) => {
  await page.goto('/newsletter');
  const tryPassword = async (password, answer) => {
    await page.getByLabel('Password', { exact: true }).fill(password);
    await Promise.all([page.waitForResponse('**/api/sign-in'), page.getByRole('button', { name: 'Open' }).click()]);
    await expect(page.getByText(answer)).toBeVisible();
  };
  for (let i = 1; i <= 10; i += 1) await tryPassword(`guess ${i}`, 'That is not the password.');
  await tryPassword('practice', 'Wait 15 minutes, then try again.');
});

test('on a shared computer the editor’s page can be closed', async ({ page }) => {
  await openNewsletter(page);
  await openSettings(page);
  await page.getByRole('button', { name: 'Close the editor’s page on this computer' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await page.goto('/newsletter');
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
});

test('whoever has to give the password again in the middle of an article goes on with every word', async ({ page, context }) => {
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Edit “Welcome”' }).click();
  await expect(writingBox(page)).toHaveText('Hello all.');
  await context.clearCookies({ name: 'editor' });
  await writingBox(page).fill('Hello from the terrace.');
  await page.getByLabel('Password', { exact: true }).fill('practice');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(writingBox(page)).toHaveText('Hello from the terrace.');
  await expect(page.getByText(SAVED)).toBeVisible();
  await finish(page);
  await expect(newsletter(page)).toContainText('Hello from the terrace.');
});

test('an article that was sent is read, then added at a chosen place', async ({ page, openDevice }) => {
  await sendArticle(await openDevice(), { title: 'Oaks of Marin', body: '<p>Acorns.</p>', note: 'Please check the Latin.' });
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Read it' }).click();
  await expect(page.getByText('Please check the Latin.')).toBeVisible();
  await expect(newsletter(page)).toContainText('Acorns.');
  await page.getByRole('link', { name: 'Add to the newsletter' }).click();
  await expect(page.getByRole('heading', { name: 'Where should “Oaks of Marin” go?' })).toBeVisible();
  await page.getByRole('button', { name: 'Put it here, under “Field Trips”, before “Poetry”' }).click();
  await expect(page.getByText('This has been added.')).toBeVisible();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Oaks of Marin', 'Poetry']);
  await expect(page.getByText('Nothing new has been sent to you.')).toBeVisible();
});

test('the editor sees every way to reach a writer that was given', async ({ page, openDevice }) => {
  await sendArticle(await openDevice(), { title: 'Oaks', contact: '415-555-0100 after 6 pm, or rosa@example.com' });
  await openNewsletter(page);
  await page.getByRole('link', { name: 'Read it' }).click();
  await expect(page.getByText('From Rosa Lee, 415-555-0100 after 6 pm, or rosa@example.com. Sent')).toBeVisible();
  await expect(page.getByRole('link', { name: '415-555-0100' })).toHaveAttribute('href', 'tel:4155550100');
  await expect(page.getByRole('link', { name: 'rosa@example.com' })).toHaveAttribute('href', 'mailto:rosa@example.com');
});

test('an article that is changed while the editor reads it has to be read once more', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const article = await sendArticle(writer, { title: 'Oaks', body: '<p>Acorns fall in May.</p>' });
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Read it' }).click();
  await expect(newsletter(page)).toContainText('Acorns fall in May.');
  await changeArticle(writer, article, { body: '<p>Acorns fall in October.</p>' });
  const add = async () => {
    await page.getByRole('link', { name: 'Add to the newsletter' }).click();
    await page.getByRole('button', { name: 'Put it at the end' }).click();
  };
  await add();
  await expect(page.getByText('Rosa Lee changed this just now. Please read it once more.')).toBeVisible();
  await expect(newsletter(page)).toContainText('Acorns fall in October.');
  await add();
  await expect(page.getByText('This has been added.')).toBeVisible();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry', 'Oaks']);
});

test('the editor writes an article and sees it in the newsletter while typing', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Write an article' }).click();
  await page.getByRole('button', { name: 'Put it here, before “Welcome”' }).click();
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
  await page.getByRole('button', { name: 'Write an article' }).dblclick();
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
  await page.getByRole('link', { name: 'Move “Welcome”' }).click();
  await page.getByRole('button', { name: 'Put it at the end' }).click();
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.getByRole('link', { name: 'Write an article' }).click();
  await page.getByRole('button', { name: 'Put it at the end' }).click();
  await expect(page.getByRole('heading', { name: 'Write an article' })).toBeVisible();
  await finish(page);
  await expect(outline(page)).toHaveText([/^Field Trips/, /^Poetry/, /^Welcome/]);
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.reload();
  await expect(outline(page)).toHaveText([/^Field Trips/, /^Poetry/, /^Welcome/]);
});

test('words typed without a connection are kept, even when the page is closed', async ({ page, context }) => {
  await breakSaving(page, { isArriving: false });
  const { id } = await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Edit “Welcome”' }).click();
  await expect(writingBox(page)).toHaveText('Hello all.');
  await writingBox(page).fill('Hello from the train.');
  await finish(page);
  await expect(page.getByText('Your words are safe on this computer, and will be saved later.')).toBeVisible();
  await page.close();
  const later = await context.newPage();
  await later.goto(`/newsletter#${id}`);
  await expect(newsletter(later)).toContainText('Hello from the train.');
  await expect(later.getByText(SAVED)).toBeVisible();
  await later.reload();
  await expect(newsletter(later)).toContainText('Hello from the train.');
  await expect(later.getByText(SAVED)).toBeVisible();
});

test('a text that is too long to be saved is pointed out until it is shorter', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Edit “Welcome”' }).click();
  await paste(writingBox(page), { 'text/plain': 'Acorns fall. '.repeat(10_000) });
  const message = page.getByText('This text is too long to be saved.');
  await expect(message).toBeVisible();
  await finish(page);
  await expect(page.getByText('Your last words in “Welcome” are not saved yet, because the text is too long.')).toBeVisible();
  await page.getByRole('link', { name: 'Open it to make it shorter' }).click();
  await expect(message).toBeVisible();
  await writingBox(page).fill('Acorns fall.');
  await expect(page.getByText(SAVED)).toBeVisible();
  await expect(message).toBeHidden();
});

test('an order that was made without a connection is kept, even when the page is closed', async ({ page, context }) => {
  await breakSaving(page, { isArriving: false });
  const { id } = await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Move “Welcome”' }).click();
  await page.getByRole('button', { name: 'Put it at the end' }).click();
  await expect(page.getByText('Your words are safe on this computer, and will be saved later.')).toBeVisible();
  await page.close();
  const later = await context.newPage();
  await later.goto(`/newsletter#${id}`);
  const order = ['Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry', 'Welcome'];
  await expect(headings(later)).toHaveText(order);
  await expect(later.getByText(SAVED)).toBeVisible();
  await later.reload();
  await expect(headings(later)).toHaveText(order);
});

test('the newsletter carries the name that is typed for it', async ({ page }) => {
  await openNewsletter(page, { title: 'January', pieces: PIECES });
  await page.getByLabel('Name at the top of the newsletter').fill('CNPS Marin, January 2027');
  await expect(newsletter(page).getByText('CNPS Marin, January 2027')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'CNPS Marin, January 2027' })).toBeVisible();
  await expect(newsletter(page).getByText('CNPS Marin, January 2027')).toBeVisible();
});

test('a whole newsletter is pasted in as separate articles', async ({ page }) => {
  await openNewsletter(page, { title: '' });
  await pasteSeveral(page, `<h1>January 2027 Newsletter</h1><h2>Welcome</h2><p class="MsoNormal">Hello all.</p>
    <h3>${'A whole paragraph can look like a heading. '.repeat(5)}</h3>
    <h2>Field Trips</h2><h3>Ring Mountain</h3><p>Bring water.</p><h2>Not this one</h2><p>Old news.</p>`);
  await expect(page.getByRole('heading', { name: 'This has 4 articles in it' })).toBeVisible();
  await page.getByLabel('Not this one').uncheck();
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain']);
  await expect(newsletter(page)).toContainText('January 2027 Newsletter');
  await expect(newsletter(page)).toContainText('A whole paragraph can look like a heading.');
});

test('smaller headings go under the larger ones above them, whichever sizes they have', async ({ page }) => {
  await openNewsletter(page, { title: '' });
  await pasteSeveral(page, `<h1>Winter 2027 Newsletter</h1><h1>Welcome</h1><p>Hello all.</p><h1>Field Trips</h1>
    <h2>Ring Mountain</h2><p>Bring water.</p><h2>Mount Burdell</h2><p>Bring lunch.</p><h1>Book Corner</h1><p>A book.</p>`);
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await expect(newsletter(page).getByRole('heading', { level: 2 })).toHaveText(['Welcome', 'Field Trips', 'Book Corner']);
  await expect(newsletter(page).getByRole('heading', { level: 3 })).toHaveText(['Ring Mountain', 'Mount Burdell']);
});

test('articles stand on their own when the heading above them is not wanted', async ({ page }) => {
  await openNewsletter(page);
  await pasteSeveral(page, '<h2>Welcome</h2><p>Hello all.</p><h2>Field Trips</h2><h3>Ring Mountain</h3><p>Bring water.</p>');
  await page.getByLabel('Field Trips').uncheck();
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await expect(newsletter(page).getByRole('heading', { level: 2 })).toHaveText(['Welcome', 'Ring Mountain']);
});

test('an email in which the titles are only in bold is split at them', async ({ page }) => {
  await openNewsletter(page);
  await pasteSeveral(page, `<div dir="ltr"><div><b>Broom Pull</b></div><div>Bring gloves, and <b>water</b>.</div><div><br></div>
    <div><b>Ring Mountain</b></div><div><b>Saturday, January 9, 10 am</b></div><div>Bring lunch.</div></div>`);
  await expect(page.getByRole('heading', { name: 'This has 2 articles in it' })).toBeVisible();
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await expect(headings(page)).toHaveText(['Broom Pull', 'Ring Mountain']);
  await expect(newsletter(page).getByText('Saturday, January 9, 10 am')).toBeVisible();
});

for (const { what, lines, title = '', found } of [
  {
    what: 'a title in bold right below another one',
    lines: [{ title: 'Welcome' }, 'Hello all.', '', { title: 'Field Trips' }, { title: 'Ring Mountain' }, 'Saturday, January 9, 10 am', '', { title: 'Deer Park' }, 'Sunday, January 17, 10 am'],
    found: ['Welcome', 'Field Trips', 'Ring Mountain', 'Deer Park'],
  },
  {
    what: 'titles in bold right below the article before them',
    lines: [{ title: 'Ring Mountain' }, 'Saturday, January 9, 10 am', { title: 'Deer Park' }, 'Sunday, January 17, 10 am', '', { title: 'Book Corner' }, 'A book about oaks.'],
    found: ['Ring Mountain', 'Deer Park', 'Book Corner'],
  },
  {
    what: 'titles in bold below the name of the newsletter, which alone is a heading',
    lines: [{ name: 'CNPS Marin, January 2027' }, { title: 'Welcome' }, 'Hello all.', '', { title: 'Book Corner' }, 'A book about oaks.'],
    title: 'CNPS Marin, January 2027',
    found: ['Welcome', 'Book Corner'],
  },
]) {
  test(`in what was pasted from Word, ${what}, are found`, async ({ page }) => {
    await openNewsletter(page, { title: '' });
    const toHTML = (line) =>
      line.name ? `<p class=MsoTitle>${line.name}</p>` : `<p class=MsoNormal>${line.title ? `<b>${line.title}<o:p></o:p></b>` : line || '<o:p>&nbsp;</o:p>'}</p>`;
    await pasteSeveral(page, lines.map(toHTML).join('\n'));
    await expect(page.getByRole('heading', { name: `This has ${found.length} articles in it` })).toBeVisible();
    await page.getByRole('button', { name: 'Add these articles' }).click();
    await expect(headings(page)).toHaveText(found);
    await expect(page.getByLabel('Name at the top of the newsletter')).toHaveValue(title);
  });
}

test('a title and the line right below it stay apart, whether the line break between them is bold or not', async ({ page }) => {
  await openNewsletter(page);
  await pasteSeveral(page, `<p><b>Ring Mountain<br></b>Saturday, January 9, 10 am<br>Leader: Rosa Lee</p>
    <p><b><i>Deer Park<br>Sunday, January 17, 9 am</i></b><br>Leader: Pat Jones</p>`);
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await expect(headings(page)).toHaveText(['Ring Mountain', 'Deer Park']);
  await expect(paragraphs(page)).toHaveText(['Saturday, January 9, 10 am Leader: Rosa Lee', 'Sunday, January 17, 9 am Leader: Pat Jones'], { useInnerText: true });
  await pasteSeveral(page, '<h1>Marin Chapter<br>January 2027</h1><h2>Chapter Meeting<br>Wednesday, January 13</h2><p>Doors open at seven.</p>');
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await page.getByRole('button', { name: 'Put it at the end' }).click();
  await expect(headings(page)).toHaveText(['Ring Mountain', 'Deer Park', 'Chapter Meeting Wednesday, January 13']);
});

test('the paragraphs of a pasted newsletter stay apart where there are only line breaks between them', async ({ page }) => {
  await openNewsletter(page);
  await pasteSeveral(page, `<table><tbody>
    <tr><td><h2>Ring Mountain</h2>Meet at the gate at ten.<br><br>Bring water and a hat.<br><br>We will be back at noon.</td></tr>
    <tr><td><h2>Oak count</h2><p>We count in May.</p></td></tr>
  </tbody></table>`);
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await expect(headings(page)).toHaveText(['Ring Mountain', 'Oak count']);
  await expect(paragraphs(page)).toHaveText(['Meet at the gate at ten.', 'Bring water and a hat.', 'We will be back at noon.', 'We count in May.']);
});

test('events that are large links on a web page become articles of their own', async ({ page }) => {
  await openNewsletter(page);
  const events = [['Oak walk', 'Saturday, January 9, 10 am'], ['Fern walk', 'Saturday, January 16, 10 am']];
  await pasteSeveral(page, `<h2>Field Trips</h2>${events.map(([name, when], i) => `<a href="https://example.com/${i}"><h3>${name}</h3><p>${when}</p></a>`).join('')}`);
  await expect(page.getByRole('heading', { name: 'This has 3 articles in it' })).toBeVisible();
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await expect(headings(page)).toHaveText(['Field Trips', 'Oak walk', 'Fern walk']);
  await expect(newsletter(page).getByRole('link', { name: 'Saturday, January 16, 10 am' })).toHaveAttribute('href', 'https://example.com/1');
});

test('a corrected newsletter that is pasted again brings only what has changed', async ({ page }) => {
  await openNewsletter(page);
  await pasteSeveral(page, `<h2>Welcome</h2><p>Hello all.</p><h2>Field Trips</h2><h3>Ring Mountain</h3><p>Bring water.</p>
    <h3>Mount Burdell</h3><p>Bring lunch.</p><h2>Poetry</h2><p>A poem.</p>`);
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await page.getByRole('link', { name: 'Edit “Welcome”' }).click();
  await writingBox(page).fill('Hello all, and happy new year.');
  await page.getByRole('button', { name: 'Done' }).first().click();

  await pasteSeveral(page, `<h2>Welcome</h2><p>Hello everybody.</p><h2>Field Trips</h2><h3>Ring Mountain</h3><p>Bring
    water.</p><h3>Deer Park</h3><p>Bring a friend.</p><h3>CANCELED: Mount Burdell</h3><p>Bring lunch.</p>`);
  await expect(page.getByText('1 is new, 2 are different from the ones in the newsletter, and 2 are the same as before.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Welcome/ })).not.toBeChecked();
  await expect(page.getByText('You have changed this one here since you pasted it.')).toBeVisible();
  await expect(page.getByText('“Poetry” is not in what you pasted this time. It stays in the newsletter.')).toBeVisible();
  await page.getByRole('button', { name: 'See what is different in “Welcome”' }).click();
  await expect(page.locator('ins', { hasText: 'everybody.' })).toBeVisible();
  await expect(page.locator('del', { hasText: 'happy new year.' })).toBeVisible();
  await page.getByRole('button', { name: 'Put these in the newsletter' }).click();
  await expect(page.getByText('1 article was added, and 1 article was replaced.')).toBeVisible();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Deer Park', 'CANCELED: Mount Burdell', 'Poetry']);
  await expect(newsletter(page)).toContainText('Hello all, and happy new year.');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry']);
});

test('a photo stays beside its paragraph when a corrected article is pasted again', async ({ page }) => {
  await openNewsletter(page, { pieces: [{ title: 'Oaks', body: '<p>The oak at\nthe gate:</p><p>Then the way back.</p>' }] });
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'oak.png'));
  await page.getByLabel('Caption for photo 1').fill('The old oak');
  await page.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
  await finish(page);
  // Every program breaks the lines at other places.
  await pasteSeveral(page, '<h2>Oaks</h2><p>We met at ten.</p><p>It was warm.</p><p>The oak\nat the gate:</p><p>Then the way home.</p>');
  await page.getByRole('checkbox', { name: /^Oaks/ }).check();
  await page.getByRole('button', { name: 'Put these in the newsletter' }).click();
  await expect(page.getByText('1 article was replaced.')).toBeVisible();
  await expect(newsletter(page).locator('.article-body p')).toHaveText(
    ['We met at ten.', 'It was warm.', 'The oak at the gate:', 'The old oak', 'Then the way home.']);
});

test('a photo is back beside its paragraph when a shorter text that was pasted is taken back', async ({ page }) => {
  const text = [...WALK, 'Bring water.'];
  await openNewsletter(page, { pieces: [{ title: 'Oaks', body: toBody(text) }] });
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'oak.png'));
  await page.getByLabel('Caption for photo 1').fill('The old oak');
  for (let i = 0; i < 2; i += 1) await page.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
  await finish(page);
  const before = [...text.slice(0, 2), 'The old oak', ...text.slice(2)];
  await expect(paragraphs(page)).toHaveText(before);
  await pasteSeveral(page, `<h2>Oaks</h2>${toBody([text[0], 'Bring water and a hat.'])}`);
  await page.getByRole('checkbox', { name: /^Oaks/ }).check();
  await page.getByRole('button', { name: 'Put these in the newsletter' }).click();
  await expect(page.getByText('1 article was replaced.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('The old words are back.')).toBeVisible();
  await expect(paragraphs(page)).toHaveText(before);
});

test('the newsletter says which words are back when somebody goes back and forth', async ({ page }) => {
  await openNewsletter(page, { pieces: [{ title: 'Oaks', body: '<p>We count in May.</p>' }] });
  await pasteSeveral(page, '<h2>Oaks</h2><p>We count in June.</p>');
  await page.getByRole('checkbox', { name: /^Oaks/ }).check();
  await page.getByRole('button', { name: 'Put these in the newsletter' }).click();
  await expect(page.getByText('1 article was replaced.')).toBeVisible();
  for (const [note, words] of [['The old words are back.', 'We count in May.'], ['The new words are back.', 'We count in June.'], ['The old words are back.', 'We count in May.']]) {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText(note)).toBeVisible();
    await expect(paragraphs(page)).toHaveText([words]);
  }
});

test('taking back what was pasted leaves alone what has been changed since', async ({ page }) => {
  await openNewsletter(page);
  await pasteSeveral(page, '<h2>Welcome</h2><p>Hello all.</p>');
  await page.getByRole('button', { name: 'Add these articles' }).click();
  await pasteSeveral(page, '<h2>Welcome</h2><p>Hello everybody.</p>');
  await page.getByRole('button', { name: 'Put these in the newsletter' }).click();
  await expect(page.getByText('1 article was replaced.')).toBeVisible();
  await page.getByRole('link', { name: 'Edit “Welcome”' }).click();
  await writingBox(page).fill('My own words.');
  await page.getByRole('button', { name: 'Done' }).first().click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('“Welcome” has been changed since, so its words stay as they are.')).toBeVisible();
  await expect(newsletter(page)).toContainText('My own words.');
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

test('the articles under a heading take one row until they are asked for', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await expect(outline(page)).toHaveText([/^Welcome/, /^Field Trips.*2 articles under it/, /^Poetry/]);
  await page.getByRole('button', { name: 'Show them: 2 articles under “Field Trips”' }).click();
  await expect(outline(page)).toHaveText([/^Welcome/, /^Field Trips/, /^Ring Mountain/, /^Mount Burdell/, /^Poetry/]);
  // The whole row can be pressed, and not only its buttons.
  await outline(page).filter({ hasText: 'Mount Burdell' }).click({ position: { x: 20, y: 20 } });
  await expect(page.getByRole('heading', { name: 'Edit “Mount Burdell”' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).first().click();
  await expect(outline(page)).toHaveCount(PIECES.length);
});

test('pressing in the newsletter leads to the words that were pressed', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await newsletter(page).getByRole('heading', { name: 'Poetry' }).click();
  await expect(page.getByRole('heading', { name: 'Edit “Poetry”' })).toBeVisible();
  await newsletter(page).getByText('A poem.').click();
  await expect(writingBox(page)).toBeFocused();
  await newsletter(page).getByText('Bring lunch.').click();
  await expect(page.getByRole('heading', { name: 'Edit “Mount Burdell”' })).toBeVisible();
  // The colored band belongs to the title under it.
  await newsletter(page).locator('.divider').nth(1).click();
  await expect(page.getByRole('heading', { name: 'Edit “Field Trips”' })).toBeVisible();
});

test('an article goes under a heading, and out from under it', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Edit “Poetry”' }).click();
  await page.getByRole('button', { name: 'Put it under “Field Trips”' }).click();
  await expect(newsletter(page).getByRole('heading', { level: 3 })).toHaveText(['Ring Mountain', 'Mount Burdell', 'Poetry']);
  await page.getByRole('link', { name: 'Edit “Ring Mountain”' }).click();
  await page.getByRole('button', { name: 'Move it out from under “Field Trips”' }).click();
  await expect(newsletter(page).getByRole('heading', { level: 2 })).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain']);
});

test('a heading is added above the articles that belong under it', async ({ page }) => {
  await openNewsletter(page, { pieces: [{ title: 'Broom Pull', body: '<p>Bring gloves.</p>' }] });
  await page.getByRole('link', { name: 'Add a heading' }).click();
  await page.getByLabel('Heading', { exact: true }).fill('Volunteers');
  await page.getByRole('button', { name: 'Add this heading' }).click();
  await page.getByRole('button', { name: 'Put it here, before “Broom Pull”' }).click();
  await page.getByRole('link', { name: 'Move “Broom Pull”' }).click();
  await page.getByRole('button', { name: 'Put it here, under “Volunteers”, at the end' }).click();
  await expect(headings(page)).toHaveText(['Volunteers', 'Broom Pull']);
  await expect(newsletter(page).getByRole('heading', { level: 3 })).toHaveText('Broom Pull');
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

test('the list for moving an article shows where it is now', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Move “Poetry”' }).click();
  await expect(page.getByRole('button', { name: 'Put it at the end' })).toHaveCount(0);
  await page.getByRole('listitem').filter({ hasText: '“Poetry” is here now' }).getByRole('button', { name: 'Take it out of the newsletter' }).click();
  await expect(page.getByText('“Poetry” was taken out.')).toBeVisible();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell']);
});

test('Undo takes back what was done here, and not what came from another computer', async ({ page, openDevice }) => {
  const { id } = await openNewsletter(page, { pieces: [{ title: 'Welcome', body: '<p>Hello all.</p>' }] });
  const other = await openDevice();
  await signIn(other);
  await other.goto(`/newsletter#${id}`);
  await other.getByRole('link', { name: 'Write an article' }).click();
  await other.getByRole('button', { name: 'Put it at the end' }).click();
  await other.getByLabel('Title', { exact: true }).fill('Nursery Day');
  await finish(other);
  await expect(other.getByText(SAVED)).toBeVisible();
  await page.getByRole('link', { name: 'Add a heading' }).click();
  await page.getByLabel('Heading', { exact: true }).fill('Field Trips');
  await page.getByRole('button', { name: 'Add this heading' }).click();
  await page.getByRole('button', { name: 'Put it at the end' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Nursery Day', 'Field Trips']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Nursery Day']);
});

test('words changed on two computers at once are asked about, even after the article was left', async ({ page, openDevice }) => {
  const { id } = await openNewsletter(page, { pieces: PIECES });
  const other = await openDevice();
  await signIn(other);
  await other.goto(`/newsletter#${id}`);
  await other.getByRole('link', { name: 'Edit “Welcome”' }).click();
  await expect(writingBox(other)).toHaveText('Hello all.');
  await page.getByRole('link', { name: 'Edit “Welcome”' }).click();
  await writingBox(page).fill('Hello from the office.');
  await finish(page);
  await expect(page.getByText(SAVED)).toBeVisible();
  await writingBox(other).fill('Hello from home.');
  await finish(other);
  await expect(other.getByText('Your last words in “Welcome” are not saved yet')).toBeInViewport();
  await other.getByRole('link', { name: 'Open it to choose' }).click();
  await other.getByRole('button', { name: 'Keep what is on this page' }).click();
  await finish(other);
  await expect(other.getByText(SAVED)).toBeVisible();
  await expect(other.getByText('are not saved yet')).toBeHidden();
  await page.reload();
  await expect(newsletter(page)).toContainText('Hello from home.');
});

test('nothing more is said about the last words in an article once it is deleted', async ({ page, openDevice }) => {
  const { id } = await openNewsletter(page, { pieces: PIECES });
  const other = await openDevice();
  await signIn(other);
  await other.goto(`/newsletter#${id}`);
  await other.getByRole('link', { name: 'Edit “Welcome”' }).click();
  await expect(writingBox(other)).toHaveText('Hello all.');
  await page.getByRole('link', { name: 'Edit “Welcome”' }).click();
  await writingBox(page).fill('Hello from the office.');
  await finish(page);
  await expect(page.getByText(SAVED)).toBeVisible();
  await writingBox(other).fill('Hello from home.');
  await other.getByRole('button', { name: 'Take it out of the newsletter' }).click();
  await expect(other.getByText('Your last words in “Welcome” are not saved yet')).toBeVisible();
  await other.getByRole('link', { name: 'See other articles (1)' }).click();
  await other.getByRole('link', { name: 'Read it' }).click();
  await other.getByRole('button', { name: 'Delete it', exact: true }).click();
  await other.getByRole('button', { name: 'Delete it for good' }).click();
  await expect(other.getByText('“Welcome” has been deleted.')).toBeVisible();
  await expect(other.getByText('are not saved yet')).toBeHidden();
  await expect(other.getByText(SAVED)).toBeVisible();
});

test('what was found to be fine on one computer or the other is fine', async ({ page, openDevice }) => {
  const { id } = await openNewsletter(page, {
    pieces: [{ title: 'Poetry', body: '<p>Register here with your heart.</p>' }, { title: 'Oaks', body: '<p>Click here with your beak.</p>' }],
  });
  const other = await openDevice();
  await signIn(other);
  await other.goto(`/newsletter#${id}`);
  for (const [device, name] of [[page, 'Poetry'], [other, 'Oaks']]) {
    await device.locator('.card', { hasText: name }).getByRole('button', { name: 'It is fine' }).click();
    await expect(device.getByText(SAVED)).toBeVisible();
  }
  await page.reload();
  await expect(page.getByText('Nothing was found that needs checking.')).toBeVisible();
});

test('an article goes into the newsletter as another computer has left it', async ({ page, openDevice }) => {
  await sendArticle(await openDevice(), { title: 'Oaks of Marin' });
  const { id } = await openNewsletter(page, { pieces: PIECES });
  const other = await openDevice();
  await signIn(other);
  await other.goto(`/newsletter#${id}`);
  await expect(headings(other)).toHaveCount(PIECES.length);
  await page.getByRole('link', { name: 'Move “Welcome”' }).click();
  await page.getByRole('button', { name: 'Put it at the end' }).click();
  await expect(page.getByText(SAVED)).toBeVisible();
  await other.getByRole('link', { name: 'Read it' }).click();
  await other.getByRole('link', { name: 'Add to the newsletter' }).click();
  await other.getByRole('button', { name: 'Put it here, before “Welcome”' }).click();
  await expect(other.getByText('This has been added.')).toBeVisible();
  await expect(headings(other)).toHaveText(['Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry', 'Oaks of Marin', 'Welcome']);
});

test('nothing is added to a newsletter once another computer has said that it has gone out', async ({ page, openDevice }) => {
  await sendArticle(await openDevice(), { title: 'Oaks of Marin' });
  const { id } = await openNewsletter(page, { pieces: PIECES });
  const other = await openDevice();
  await signIn(other);
  await other.goto(`/newsletter#${id}`);
  await other.getByRole('link', { name: 'Read it' }).click();
  await other.getByRole('link', { name: 'Add to the newsletter' }).click();
  await expect(other.getByRole('heading', { name: 'Where should “Oaks of Marin” go?' })).toBeVisible();
  await page.getByRole('button', { name: 'It has gone out' }).click();
  await expect(page.getByText('You said', { exact: false })).toBeVisible();
  await other.getByRole('button', { name: 'Put it at the end' }).click();
  await expect(other.getByText('This newsletter has gone out in the meantime, so nothing was added to it.')).toBeVisible();
  await expect(other.getByText('This newsletter has gone out. 1 new article is waiting for the next newsletter.')).toBeVisible();
  await expect(headings(other)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry']);
});

test('a newsletter changed on two computers at once keeps the first change, and says so', async ({ page, openDevice }) => {
  const { id } = await openNewsletter(page, { pieces: PIECES });
  const other = await openDevice();
  await signIn(other);
  await other.goto(`/newsletter#${id}`);
  await expect(headings(other)).toHaveCount(PIECES.length);
  await page.getByRole('link', { name: 'Move “Welcome”' }).click();
  await page.getByRole('button', { name: 'Put it at the end' }).click();
  await expect(page.getByText(SAVED)).toBeVisible();
  await other.getByRole('link', { name: 'Move “Poetry”' }).click();
  await other.getByRole('button', { name: 'Put it here, before “Welcome”' }).click();
  await expect(other.getByText('This newsletter was changed in another place at the same time')).toBeVisible();
  await expect(headings(other)).toHaveText(['Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry', 'Welcome']);
});

test('an article that is set aside is found again among the others', async ({ page, openDevice }) => {
  await sendArticle(await openDevice(), { title: 'Oaks of Marin' });
  await openNewsletter(page);
  await page.getByRole('link', { name: 'Read it' }).click();
  await page.getByRole('button', { name: 'Set it aside for later' }).click();
  await expect(page.getByText('Nothing new has been sent to you.')).toBeVisible();
  await page.getByRole('link', { name: 'See other articles (1)' }).click();
  await expect(page.getByRole('heading', { name: 'Set aside or taken out' })).toBeVisible();
  await expect(page.getByRole('listitem')).toContainText('Oaks of Marin');
});

test('a mistake is pointed out, shown, and gone once it is corrected', async ({ page }) => {
  await openNewsletter(page, { pieces: [{ title: 'Walk', body: '<p>Join us on Saturday, January 14, 2027.</p>' }] });
  await expect(page.getByText('January 14, 2027 is a Thursday, not a Saturday.')).toBeVisible();
  await page.getByRole('link', { name: 'Show me' }).click();
  await expect(page.getByText('To check: January 14, 2027 is a Thursday, not a Saturday.')).toBeInViewport();
  // The date itself is chosen, so that it can be typed over.
  await page.keyboard.type('Thursday, January 14, 2027');
  await expect(writingBox(page)).toHaveText('Join us on Thursday, January 14, 2027.');
  await expect(page.getByText('That is corrected.')).toBeInViewport();
  await page.getByRole('button', { name: 'Done' }).first().click();
  await expect(page.getByText('Nothing was found that needs checking.')).toBeInViewport();
});

test('a walk without a meeting place is pointed out, and “Show me” leads to the box for it', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 20));
  await openNewsletter(page, { pieces: [{ kind: 'event', title: 'Ring Mountain', when: 'Saturday, January 9, 2027' }] });
  await expect(page.getByText('No place has been given.')).toBeVisible();
  await page.getByRole('link', { name: 'Show me' }).click();
  await expect(page.getByLabel('Place')).toBeFocused();
  await page.keyboard.type('At the gate');
  await expect(page.getByText('That is corrected.')).toBeVisible();
  await finish(page);
  await expect(page.getByText('Nothing was found that needs checking.')).toBeVisible();
});

test('a warning that is fine does not come back, unless that was a slip', async ({ page }) => {
  await openNewsletter(page, { pieces: [{ title: 'Poetry', body: '<p>Register here with your heart.</p>' }] });
  const warning = page.getByText('It says “Register here”, but there is no link.', { exact: true });
  await page.getByRole('button', { name: 'It is fine' }).click();
  await expect(warning).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(warning).toBeVisible();
  await page.getByRole('button', { name: 'It is fine' }).click();
  await page.reload();
  await expect(page.getByText('Nothing was found that needs checking.')).toBeVisible();
});

test('an article that is in the newsletter twice is pointed out', async ({ page }) => {
  const body = '<p>The buckeyes lose their leaves long before the oaks do, and the creek keeps a little water in its pools all summer.</p>';
  await openNewsletter(page, { pieces: [{ title: 'Buckeyes', body }, { title: 'Trees in summer', body: `${body}<p>By Rosa Lee</p>` }] });
  await expect(page.getByText('This seems to be in the newsletter twice. Compare it with “Buckeyes”.')).toBeVisible();
});

test('a photo without a caption is pointed out, and can stand beside the text', async ({ page }) => {
  await openNewsletter(page, { pieces: [{ title: 'Poppies', body: `<p>${'Poppies close at night. '.repeat(20)}</p>` }] });
  await page.getByRole('link', { name: 'Edit “Poppies”' }).click();
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'poppy.png'));
  await expect(page.getByText('1 photo added.')).toBeVisible();
  await finish(page);
  await expect(page.getByText('A photo has no caption.')).toBeVisible();
  await page.getByRole('link', { name: 'Show me' }).click();
  await expect(page.getByLabel('Caption for photo 1')).toBeFocused();
  await page.keyboard.type('A poppy');
  const isBesideText = async () => {
    const [photo, text] = await Promise.all([photoIn(newsletter(page), 'A poppy'), newsletter(page).getByText('Poppies close')].map((el) => el.boundingBox()));
    return photo.y < text.y + text.height && photo.x > text.x + text.width / 2;
  };
  await expect(photoIn(newsletter(page), 'A poppy')).toBeVisible();
  expect(await isBesideText()).toBe(false);
  await page.getByText('300px, beside the text').click();
  await expect.poll(isBesideText).toBe(true);
  await expect(photoIn(newsletter(page), 'A poppy')).toHaveAttribute('width', '300');
  await page.getByText('200px, beside the text').click();
  await expect.poll(isBesideText).toBe(true);
  await expect(photoIn(newsletter(page), 'A poppy')).toHaveAttribute('width', '200');
});

const addSentArticle = async (page) => {
  await page.getByRole('link', { name: 'Read it' }).click();
  await page.getByRole('button', { name: 'Add to the newsletter' }).click();
  await expect(page.getByText('This has been added.')).toBeVisible();
};

for (const { choice, printed } of [
  { choice: 'Use the new version', printed: 'Acorns fall in October.' },
  { choice: 'Keep the one in the newsletter', printed: 'Acorns fall in May.' },
]) {
  test(`a writer’s later change waits for the editor, who can choose “${choice}”`, async ({ page, openDevice }) => {
    const writer = await openDevice();
    const article = await sendArticle(writer, { title: 'Oaks', body: '<p>Acorns fall in May.</p>' });
    await openNewsletter(page);
    await addSentArticle(page);
    await changeArticle(writer, article, { body: '<p>Acorns fall in October.</p>' });
    await page.reload();
    await expect(newsletter(page)).toContainText('Acorns fall in May.');
    await page.getByRole('link', { name: 'See what changed' }).click();
    await expect(page.locator('del', { hasText: 'May.' })).toBeVisible();
    await expect(page.locator('ins', { hasText: 'October.' })).toBeVisible();
    await page.getByRole('button', { name: choice }).click();
    await expect(page.getByText('Nothing was found that needs checking.')).toBeVisible();
    await expect(newsletter(page)).toContainText(printed);
    await page.reload();
    await expect(newsletter(page)).toContainText(printed);
    await expect(page.getByText('Nothing was found that needs checking.')).toBeVisible();
  });

  test(`“${choice}” can be taken back`, async ({ page, openDevice }) => {
    const writer = await openDevice();
    const article = await sendArticle(writer, { title: 'Oaks', body: '<p>Acorns fall in May.</p>' });
    await openNewsletter(page);
    await addSentArticle(page);
    await changeArticle(writer, article, { body: '<p>Acorns fall in October.</p>' });
    await page.reload();
    await page.getByRole('link', { name: 'See what changed' }).click();
    await page.getByRole('button', { name: choice }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('What Rosa Lee changed is waiting for you again.')).toBeVisible();
    await expect(newsletter(page)).toContainText('Acorns fall in May.');
    await page.getByRole('link', { name: 'See what changed' }).click();
    await expect(page.locator('ins', { hasText: 'October.' })).toBeVisible();
  });
}

test('what has stayed the same between two changes is not marked', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const gate = 'We meet at the gate at 10 am, and are back at the cars by noon.';
  const article = await sendArticle(writer, { title: 'Oaks', body: toBody([gate, 'It rained. We went home early.']) });
  await openNewsletter(page);
  await addSentArticle(page);
  const added = {
    top: 'Please note that dogs have to stay at home, because of the ground nests.',
    before: 'Fourteen people had come, some of them from Sonoma.',
    after: 'Nobody minded that at all, as far as anyone could tell.',
  };
  await changeArticle(writer, article, { body: toBody([added.top, gate, `${added.before} It rained. ${added.after} We went home early.`]) });
  await page.reload();
  await page.getByRole('link', { name: 'See what changed' }).click();
  await expect(page.locator('.comparison ins')).toHaveText([added.top, added.before, added.after]);
  await expect(page.locator('.comparison del')).toHaveCount(0);
});

test('once the newsletter has gone out, a late change is shown but leaves nothing to decide', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const article = await sendArticle(writer, { title: 'Oaks', body: '<p>Join us on Saturday, January 14, 2027.</p>' });
  const { id } = await publish(page, [article], () => changeArticle(writer, article, { body: '<p>The walk is canceled.</p>' }));
  await page.goto(`/newsletter#${id}`);
  await expect(page.getByText('January 14, 2027 is a Thursday, not a Saturday.')).toBeVisible();
  const late = page.getByRole('listitem').filter({ hasText: 'Rosa Lee changed this too late for this newsletter.' });
  await late.getByRole('link', { name: 'See what changed' }).click();
  await expect(page.getByText('This newsletter has gone out, so the change came too late for it.')).toBeVisible();
  await expect(page.locator('ins', { hasText: 'The walk is canceled.' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Use the new version|Keep the one in the newsletter)$/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Ask the writer a question' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to the newsletter' }).click();
  await late.getByRole('button', { name: 'It is fine' }).click();
  await expect(page.getByText('You said this is fine: Rosa Lee changed this too late for this newsletter.')).toBeVisible();
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await expect(page.getByRole('heading', { name: 'Other things you can do' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ask the writer a question' })).toHaveCount(0);
});

test('a choice between two versions only counts for the words that were shown', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const article = await sendArticle(writer, { title: 'Oaks', body: '<p>Acorns fall in May.</p>' });
  await openNewsletter(page);
  await addSentArticle(page);
  await changeArticle(writer, article, { body: '<p>Acorns fall in October.</p>' });
  await page.reload();
  await page.getByRole('link', { name: 'See what changed' }).click();
  await expect(page.locator('ins', { hasText: 'October.' })).toBeVisible();
  await changeArticle(writer, article, { body: '<p>Acorns fall in November.</p>' });
  await page.getByRole('button', { name: 'Use the new version' }).click();
  await expect(page.getByText('Rosa Lee has changed it again just now. This is the latest version.')).toBeVisible();
  await expect(page.locator('ins', { hasText: 'November.' })).toBeVisible();
  await page.getByRole('button', { name: 'Use the new version' }).click();
  await expect(page.getByText('The new version is in the newsletter now.')).toBeVisible();
  await expect(newsletter(page)).toContainText('Acorns fall in November.');
});

test('the editor’s own last words are saved before the writer’s changes are shown', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const article = await sendArticle(writer, { title: 'Oaks', body: '<p>Acorns fall in May.</p>' });
  await openNewsletter(page);
  await addSentArticle(page);
  await changeArticle(writer, article, { body: '<p>Acorns fall in October.</p>' });
  await page.reload();
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  let goOn;
  const isWaiting = new Promise((resolve) => { goOn = resolve; });
  await page.route('**/approved', async (route) => {
    await isWaiting;
    await route.continue();
  });
  await page.getByLabel('Title', { exact: true }).fill('Oaks of Marin');
  await finish(page);
  await page.getByRole('link', { name: 'See what changed' }).click();
  await expect(page.getByText('One moment…')).toBeVisible();
  goOn();
  await page.getByRole('button', { name: 'Use the new version' }).click();
  await expect(page.getByText('The new version is in the newsletter now.')).toBeVisible();
  await expect(headings(page)).toHaveText(['Oaks of Marin']);
  await expect(newsletter(page)).toContainText('Acorns fall in October.');
});

test('photos that the writer adds or takes out later are shown among the changes', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const { id } = await sendArticle(writer, { title: 'Oaks' });
  await openNewsletter(page);
  await addSentArticle(page);
  const save = async () => {
    await writer.getByRole('button', { name: 'Save my changes' }).first().click();
    await expect(writer.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
    await page.goto('/newsletter');
    await page.getByRole('link', { name: 'See what changed' }).click();
  };
  await writer.goto(`/article#${id}`);
  await writer.getByLabel('Add a photo').setInputFiles(await createPhoto(writer, 'oak.png'));
  await writer.getByLabel('Caption for photo 1').fill('The old oak');
  await save();
  await expect(page.getByText('Photo 1 is new.')).toBeVisible();
  await page.getByRole('button', { name: 'Use the new version' }).click();
  await expect(page.getByText('The new version is in the newsletter now.')).toBeVisible();
  await expect(photoIn(newsletter(page), 'The old oak')).toHaveJSProperty('naturalWidth', 1120);
  await writer.getByRole('link', { name: 'Keep writing' }).click();
  await writer.getByLabel('Caption for photo 1').fill('The oldest oak');
  await save();
  await expect(page.getByText('Photo 1 has a different caption.')).toBeVisible();
  await writer.getByRole('link', { name: 'Keep writing' }).click();
  await writer.getByRole('button', { name: 'Take out photo 1' }).click();
  await expect(writer.getByText('This photo has been taken out.')).toBeVisible();
  await save();
  await expect(page.getByText('This photo was taken out.')).toBeVisible();
  await page.getByRole('button', { name: 'Keep the one in the newsletter' }).click();
  await expect(page.getByText('This stays as it was.')).toBeVisible();
  await expect(photoIn(newsletter(page), 'The old oak')).toHaveJSProperty('naturalWidth', 1120);
});

test('a photo that the writer moves later is shown among the changes, until it is moved back', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const { id } = await sendArticle(writer, { title: 'Oaks', body: toBody(WALK) });
  await writer.goto(`/article#${id}`);
  await writer.getByLabel('Add a photo').setInputFiles(await createPhoto(writer, 'oak.png'));
  await writer.getByLabel('Caption for photo 1').fill('The old oak');
  const save = async () => {
    await writer.getByRole('button', { name: 'Save my changes' }).first().click();
    await expect(writer.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
  };
  await save();
  await openNewsletter(page);
  await addSentArticle(page);
  await writer.getByRole('link', { name: 'Keep writing' }).click();
  await writer.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
  await save();
  await page.reload();
  await page.getByRole('link', { name: 'See what changed' }).click();
  await expect(page.getByText('Photo 1 stands in another place now.')).toBeVisible();
  await writer.getByRole('link', { name: 'Keep writing' }).click();
  await writer.getByRole('button', { name: 'Move down photo 1 in the text' }).click();
  await save();
  await page.goto('/newsletter');
  await expect(page.getByText('Nothing was found that needs checking.')).toBeVisible();
});

test('the editor goes back to an earlier version of an article', async ({ page }) => {
  await openNewsletter(page, { pieces: [{ title: 'Oaks', body: `<p>${'Many words about oaks. '.repeat(10)}</p>` }] });
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await writingBox(page).fill('Few words.');
  await expect(newsletter(page)).toContainText('Few words.');
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await page.getByRole('listitem').filter({ hasText: 'Many words' }).getByRole('button', { name: 'Go back to this one' }).click();
  await expect(writingBox(page)).toContainText('Many words about oaks.');
  await expect(newsletter(page)).toContainText('Many words about oaks.');
});

test('a paragraph added by the editor leaves the photo in the writer’s own version where it was', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const article = await sendArticle(writer, { title: 'Oaks', body: '<p>The oak at the gate:</p><p>Then the way back.</p><p>We met at ten.</p>' });
  await writer.goto(`/article#${article.id}`);
  await writer.getByLabel('Add a photo').setInputFiles(await createPhoto(writer, 'oak.png'));
  await writer.getByLabel('Caption for photo 1').fill('The old oak');
  for (const number of [2, 1]) {
    await writer.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
    await expect(writer.getByText(`The photo is now after paragraph ${number} of 3.`)).toBeVisible();
  }
  await writer.getByRole('button', { name: 'Save my changes' }).first().click();
  await expect(writer.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
  await openNewsletter(page);
  await addSentArticle(page);
  await changeArticle(writer, article, { body: '<p>The oak at the gate:</p><p>Then the way back.</p><p>We met at nine.</p>' });
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await writingBox(page).press('ControlOrMeta+Home');
  await page.keyboard.type('A walk in May.\n');
  await finish(page);
  await expect(page.getByText(SAVED)).toBeVisible();
  await expect(newsletter(page).locator('.article-body p')).toHaveText(
    ['By Rosa Lee', 'A walk in May.', 'The oak at the gate:', 'The old oak', 'Then the way back.', 'We met at ten.']);
  await writer.goto(`/article#${article.id}`);
  await expect(newsletter(writer).locator('.article-body p')).toHaveText(
    ['By Rosa Lee', 'The oak at the gate:', 'The old oak', 'Then the way back.', 'We met at nine.']);
});

// An article with a photo that stands behind the first of its paragraphs, already in the newsletter. Answers with the photo's own name for its place.
const addWalkWithPhoto = async (page, writer) => {
  const article = await sendArticle(writer, { title: 'Oaks', body: toBody(WALK) });
  await writer.goto(`/article#${article.id}`);
  await writer.getByLabel('Add a photo').setInputFiles(await createPhoto(writer, 'oak.png'));
  await writer.getByLabel('Caption for photo 1').fill('The old oak');
  await writer.getByRole('button', { name: 'Save my changes' }).first().click();
  await expect(writer.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
  const { photos: [photo] } = await readArticle(writer, article);
  const place = `place ${photo.id}`;
  await changeArticle(writer, article, { [place]: 1 });
  await openNewsletter(page);
  await addSentArticle(page);
  return { article, place };
};

test('a photo that the writer has moved stays where the writer wants it when the editor adds a paragraph', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const { article, place } = await addWalkWithPhoto(page, writer);
  await changeArticle(writer, article, { [place]: 2 });
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await writingBox(page).press('ControlOrMeta+Home');
  await page.keyboard.type('A walk in May.\n');
  await finish(page);
  await expect(paragraphs(page)).toHaveText(['A walk in May.', WALK[0], 'The old oak', WALK[1], WALK[2]]);
  await page.getByRole('link', { name: 'See what changed' }).click();
  await expect(paragraphs(page)).toHaveText(['A walk in May.', WALK[0], WALK[1], 'The old oak', WALK[2]]);
});

test('a photo that the editor has moved stands beside the same words in the writer’s new version', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const { article, place } = await addWalkWithPhoto(page, writer);
  await changeArticle(writer, article, { body: toBody(['A walk in May.', 'It was warm.', ...WALK]), [place]: 3 });
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await page.getByRole('button', { name: 'Move down photo 1 in the text' }).click();
  await expect(page.getByText('The photo is now after paragraph 2 of 3.')).toBeVisible();
  await finish(page);
  await page.getByRole('link', { name: 'See what changed' }).click();
  await page.getByRole('button', { name: 'Use the new version' }).click();
  await expect(page.getByText('The new version is in the newsletter now.')).toBeVisible();
  await expect(paragraphs(page)).toHaveText(['A walk in May.', 'It was warm.', WALK[0], WALK[1], 'The old oak', WALK[2]]);
});

test('a photo that the editor has moved stays there when the writer has added words right beside it', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const { article } = await addWalkWithPhoto(page, writer);
  const changed = ['The oak at the gate is the largest one.', 'It was warm.', ...WALK.slice(1)];
  await changeArticle(writer, article, { body: toBody(changed) });
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await page.getByRole('button', { name: 'Move down photo 1 in the text' }).click();
  await expect(page.getByText('The photo is now after paragraph 2 of 3.')).toBeVisible();
  await finish(page);
  await page.getByRole('link', { name: 'See what changed' }).click();
  await page.getByRole('button', { name: 'Use the new version' }).click();
  await expect(page.getByText('The new version is in the newsletter now.')).toBeVisible();
  await expect(paragraphs(page)).toHaveText([...changed.slice(0, 3), 'The old oak', changed[3]]);
});

test('a newsletter that is only looked at leaves alone where another computer has put a photo', async ({ page, context, openDevice }) => {
  await addWalkWithPhoto(page, await openDevice());
  const address = page.url();
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await loseConnection(page);
  await writingBox(page).press('ControlOrMeta+Home');
  await page.keyboard.type('A walk in May.\n');
  await finish(page);
  await expect(page.getByText('Your words are safe on this computer, and will be saved later.')).toBeVisible();
  await page.close();
  const later = await context.newPage();
  await later.goto(address);
  const saved = ['A walk in May.', WALK[0], 'The old oak', ...WALK.slice(1)];
  await expect(paragraphs(later)).toHaveText(saved);
  await expect(later.getByText(SAVED)).toBeVisible();
  const other = await openDevice();
  await signIn(other);
  await other.goto(address);
  await other.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await expect(paragraphs(other)).toHaveText(saved);
  await writingBox(other).press('ControlOrMeta+Home');
  await other.keyboard.type('Bring water.\n');
  await finish(other);
  await expect(other.getByText(SAVED)).toBeVisible();
  await comeBack(later);
  await expect(paragraphs(later)).toHaveText(['Bring water.', ...saved]);
  await later.goto('/instructions');
  await other.reload();
  await expect(paragraphs(other)).toHaveText(['Bring water.', ...saved]);
});

test('an article is saved, and opens again, when a photo was taken out right before it was left', async ({ page, openDevice }) => {
  await addWalkWithPhoto(page, await openDevice());
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  const letIn = await holdPhotoAnswers(page);
  await page.getByRole('button', { name: 'Take out photo 1' }).click();
  await finish(page);
  await expect(page.getByRole('heading', { name: '1. Add articles' })).toBeVisible();
  await letIn();
  await expect(paragraphs(page)).toHaveText(WALK);
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.reload();
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  await expect(page.getByRole('heading', { name: 'Edit “Oaks”' })).toBeVisible();
});

for (const { what, name } of [{ what: 'taken out', name: 'Take out photo 1' }, { what: 'moved', name: 'Move down photo 1 in the text' }]) {
  for (const opened of ['newsletter', 'article']) {
    test(`words kept on one computer are saved when the ${opened} is opened, although a photo was ${what} on another`, async ({ page, context, openDevice }) => {
      const { article } = await addWalkWithPhoto(page, await openDevice());
      const listAddress = page.url();
      await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
      await expect(page.getByRole('heading', { name: 'Edit “Oaks”' })).toBeVisible();
      const articleAddress = page.url();
      await loseConnection(page);
      await writingBox(page).press('ControlOrMeta+Home');
      await page.keyboard.type('A walk in May.\n');
      await finish(page);
      await expect(page.getByText('Your words are safe on this computer, and will be saved later.')).toBeVisible();
      await page.close();
      const other = await openDevice();
      await signIn(other);
      const readApproved = async () => (await readArticle(other, article)).approved;
      const { photos } = await readApproved();
      await other.goto(articleAddress);
      await other.getByRole('button', { name }).click();
      await expect.poll(async () => (await readApproved()).photos).not.toEqual(photos);
      const later = await context.newPage();
      await later.goto(opened === 'newsletter' ? listAddress : articleAddress);
      await expect.poll(async () => (await readApproved()).body).toBe(toBody(['A walk in May.', ...WALK]));
      if (opened === 'newsletter') await later.getByRole('link', { name: 'Edit “Oaks”' }).click();
      await expect(later.getByRole('heading', { name: 'Edit “Oaks”' })).toBeVisible();
      await expect(later.getByText(SAVED)).toBeVisible();
    });
  }
}

test('words typed while a photo is on its way are saved when another article is opened meanwhile', async ({ page, openDevice }) => {
  await openNewsletter(page, { pieces: [{ title: 'Oaks', body: '<p>Acorns fall.</p>' }, { title: 'Ferns', body: '<p>Ferns unroll.</p>' }] });
  const address = page.url();
  await page.getByRole('link', { name: 'Edit “Oaks”' }).click();
  const letIn = await holdPhotoAnswers(page);
  const hasArrived = page.waitForResponse(/\/photos\?/);
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'oak.png'));
  await hasArrived;
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.type(' We looked up.');
  await newsletter(page).getByText('Ferns unroll.').click();
  await expect(page.getByRole('heading', { name: 'Edit “Ferns”' })).toBeVisible();
  await expect(page.getByText(SAVED)).toBeVisible();
  await letIn();
  const other = await openDevice();
  await signIn(other);
  await other.goto(address);
  await expect(paragraphs(other)).toHaveText(['Acorns fall. We looked up.', 'Ferns unroll.']);
  await expect(newsletter(other).locator('.photo')).toHaveCount(1);
});

test('an answer about an article that is already in the newsletter is pointed out', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const article = await sendArticle(writer, { title: 'Oaks', body: '<p>Acorns fall in May.</p>' });
  await openNewsletter(page);
  await addSentArticle(page);
  await page.request.post(`/api/articles/${article.id}/ask`, { data: { question: 'Is that the right month?' } });
  await changeArticle(writer, article, { answer: 'No, it is October.' });
  await writer.request.post(`/api/articles/${article.id}/send`);
  await page.reload();
  await expect(page.getByText('has answered your question: “No, it is October.”')).toBeVisible();
});

test('the list of upcoming events makes itself, in order of date', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 20));
  await openNewsletter(page, {
    pieces: [
      { kind: 'event', title: 'Seed swap', when: 'Sunday, February 7, 2 pm', where: 'Library', readMore: 'www.cnps.org/seeds' },
      { kind: 'event', title: 'Ring Mountain', when: 'Saturday, January 9, 10 am', where: 'Trailhead' },
    ],
  });
  await page.getByRole('link', { name: 'Add a list of upcoming events' }).click();
  await page.getByRole('button', { name: 'Put it here, before “Seed swap”' }).click();
  await page.getByRole('button', { name: 'Done' }).first().click();
  const list = newsletter(page).locator('.article').filter({ hasText: 'Upcoming Events' });
  await expect(list.locator('p')).toHaveText([/Saturday, January 9, 10 am\s*Ring Mountain/, /Sunday, February 7, 2 pm\s*Seed swap/]);
  await expect(list.getByRole('link', { name: 'Seed swap' })).toHaveAttribute('href', 'https://www.cnps.org/seeds');
});

test('the list of upcoming events can be turned into words that stay as they are typed', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 20));
  await openNewsletter(page, {
    pieces: [{ kind: 'event', title: 'Ring Mountain', when: 'Saturday, January 9, 10 am' }, { kind: 'dates', title: 'Upcoming Events' }],
  });
  await page.getByRole('link', { name: 'Edit “Upcoming Events”' }).click();
  await expect(writingBox(page)).toBeHidden();
  await page.getByRole('button', { name: 'Turn it into ordinary text' }).click();
  await expect(writingBox(page)).toContainText('Saturday, January 9, 10 am');
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.type(' (bring water)');
  await finish(page);
  await expect(newsletter(page)).toContainText('Ring Mountain (bring water)');
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.reload();
  await expect(newsletter(page)).toContainText('Ring Mountain (bring water)');
});

test('only the newsletter itself is printed', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await page.evaluate(() => { window.print = () => {}; });
  await page.getByRole('button', { name: 'Print the newsletter' }).click();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-sheet .newsletter')).toContainText('Bring lunch.');
  await expect(page.locator('main')).toBeHidden();
});

test('the copied newsletter is the one that is shown, with photos that open anywhere', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('link', { name: 'Edit “Poetry”' }).click();
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'poppy.png'));
  await page.getByLabel('Caption for photo 1').fill('A poppy');
  await page.getByRole('button', { name: 'Done' }).first().click();
  await page.getByRole('button', { name: 'Copy the newsletter' }).click();
  await expect(page.getByText('Now go to Luminate and paste it there.')).toBeVisible();
  // The photo is stored on this test's own site, which the server recognizes by a cookie that only pages of the site send.
  const reader = await context.newPage();
  await reader.goto('/any-page');
  await reader.setContent(await page.evaluate(() => navigator.clipboard.readText()));
  await expect(reader.getByRole('heading')).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry']);
  const photo = photoIn(reader, 'A poppy');
  await expect(photo).toHaveAttribute('src', new RegExp(`^${baseURL}/photos/`));
  await expect(photo).toHaveJSProperty('naturalWidth', 1120);
});

test('a copy that is out of date is noticed, even another day', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('button', { name: 'Copy the newsletter' }).click();
  await expect(page.getByText(/^Copied .* Now go to Luminate and paste it there\.$/)).toBeVisible();
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^You copied it .*, and nothing has changed since then\. To paste it now, copy it again\.$/)).toBeVisible();
  await page.getByRole('link', { name: 'Edit “Welcome”' }).click();
  await writingBox(page).fill('Hello again.');
  await page.getByRole('button', { name: 'Done' }).first().click();
  await expect(page.getByText(/^You copied it .*, and it has changed since then\. Copy it again\.$/)).toBeVisible();
});

test('the next newsletter starts with the parts that were kept, and suggests them again', async ({ page }) => {
  await openNewsletter(page, { title: 'CNPS Marin, December 2026', pieces: PIECES });
  await page.getByRole('button', { name: 'It has gone out' }).click();
  await page.getByRole('link', { name: 'Start the next newsletter' }).first().click();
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

test('once a newsletter has gone out, new articles are led to the next one', async ({ page, openDevice }) => {
  await openNewsletter(page, { title: 'January 2027', pieces: PIECES });
  await page.getByRole('button', { name: 'It has gone out' }).click();
  await expect(page.getByText('You said', { exact: false })).toBeVisible();
  await sendArticle(await openDevice(), { title: 'Oaks of Marin' });
  await page.reload();
  await expect(page.getByText('This newsletter has gone out. 1 new article is waiting for the next newsletter.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Write an article' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Start the next newsletter' }).first().click();
  await page.getByRole('button', { name: 'Start this newsletter' }).click();
  await page.getByRole('link', { name: 'Read it' }).click();
  await page.getByRole('button', { name: 'Add to the newsletter' }).click();
  await expect(headings(page)).toHaveText(['Oaks of Marin']);
});

test('the address of the site leads to the writers’ page, and from there to the editor’s page and the original editor', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Send an article' })).toBeVisible();
  const go = (name) => page.getByRole('navigation', { name: 'Other pages' }).getByRole('link', { name }).click();
  await go('Editor’s page');
  await expect(page.getByLabel('Password')).toBeVisible();
  await go('Original editor');
  await expect(page.getByPlaceholder(/^Newsletter Title/)).toBeVisible();
  await page.getByRole('link', { name: 'Editor’s page' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await go('Writers’ page');
  await expect(page.getByRole('heading', { name: 'Send an article' })).toBeVisible();
});

test('a newsletter from the original editor is brought over', async ({ page }) => {
  await page.route(/^https:\/\/fonts\./, (route) => route.abort());
  await page.goto('/original');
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
  await page.getByRole('listitem').getByRole('button', { name: 'Put it back' }).click();
  await page.getByRole('link', { name: 'Open' }).click();
  await expect(headings(page)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry']);
});

test('a newsletter that is put back says how many articles are in another one by now', async ({ page, openDevice }) => {
  await sendArticle(await openDevice(), { title: 'Oaks of Marin' });
  await openNewsletter(page, { title: 'January 2027' });
  await addSentArticle(page);
  await page.getByRole('button', { name: 'Remove this newsletter' }).click();
  await expect(page.getByRole('heading', { name: 'Removed newsletters' })).toBeVisible();
  await openNewsletter(page, { title: 'February 2027' });
  await page.getByRole('link', { name: 'See other articles (1)' }).click();
  await addSentArticle(page);
  await page.getByRole('link', { name: 'All newsletters' }).click();
  await page.getByRole('button', { name: 'Put it back' }).click();
  await expect(page.getByText('“January 2027” is back. 1 article is missing from it, because it is in another newsletter now.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Removed newsletters' })).toBeHidden();
});

test('writers see when articles are due', async ({ page, openDevice }) => {
  await openNewsletter(page);
  await openSettings(page);
  await page.getByLabel('When articles are due').fill('Articles are due by January 20.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Writers see this on their page.')).toBeVisible();
  const writer = await openDevice();
  await writer.goto('/article');
  await expect(writer.getByText('Articles are due by January 20.')).toBeVisible();
});

test('the address of the writers’ page can be copied', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await openNewsletter(page);
  await openSettings(page);
  await page.getByRole('button', { name: 'Copy the address' }).click();
  await expect(page.getByText('The address is copied.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/article`);
});

const openLook = async (page) => {
  await openSettings(page);
  await page.getByRole('link', { name: 'Change the look' }).click();
  await expect(page.getByRole('heading', { name: 'Look of the newsletter', level: 1 })).toBeVisible();
};

const SAVED_LOOK = /^Saved today/;
const GOLD = 'rgb(220, 178, 76)';
const GREEN = 'rgb(155, 186, 119)';

const bars = (page) => newsletter(page).locator('.divider');

const expectBars = (page, color) => expect(bars(page).first()).toHaveCSS('background-color', color);

test('the look is chosen beside the newsletter, and the newsletter is copied with it', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  const { id } = await openNewsletter(page, { pieces: PIECES });
  await openLook(page);
  await expectBars(page, GREEN);
  await page.getByRole('radio', { name: 'Gold' }).check();
  await page.getByRole('group', { name: 'Size of the words' }).getByRole('radio', { name: 'Larger' }).check();
  await page.getByRole('group', { name: 'Size of the titles' }).getByRole('radio', { name: 'Largest' }).check();
  await expectBars(page, GOLD);
  await expect(newsletter(page).getByText('Hello all.')).toHaveCSS('font-size', '24px');
  await expect(page.getByText(SAVED_LOOK)).toBeVisible();
  await page.goto(`/newsletter#${id}`);
  await expectBars(page, GOLD);
  await page.getByRole('button', { name: 'Copy the newsletter' }).click();
  await expect(page.getByText(/^Copied/).first()).toBeVisible();
  const reader = await context.newPage();
  // Email programs can leave out the stylesheet, so the look has to stand on the elements as well.
  await reader.setContent((await page.evaluate(() => navigator.clipboard.readText())).replace(/<style>[^]*<\/style>/, ''));
  await expect(reader.locator('.divider').first()).toHaveCSS('background-color', GOLD);
  await expect(reader.getByText('Hello all.')).toHaveCSS('font-size', '24px');
});

test('words in a list are as large as all others', async ({ page }) => {
  await openNewsletter(page, { pieces: [{ title: 'Bring', body: '<p>For the walk:</p><ul><li><p>Water</p></li></ul>' }] });
  await openLook(page);
  await page.getByRole('group', { name: 'Size of the words' }).getByRole('radio', { name: 'Larger' }).check();
  await expect(newsletter(page).getByText('For the walk:')).toHaveCSS('font-size', '24px');
  await expect(newsletter(page).getByText('Water')).toHaveCSS('font-size', '24px');
});

test('own CSS changes the newsletter, and cannot break out of its place', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await openLook(page);
  await page.getByRole('button', { name: 'Write your own CSS' }).click();
  await page.getByLabel('CSS to add').fill('.divider { background-color: #123456; }\n/* </style><h1>Outside</h1> */\n.newsletter-title { color: #654321; }');
  await expectBars(page, 'rgb(18, 52, 86)');
  await expect(newsletter(page).locator('.newsletter-title')).toHaveCSS('color', 'rgb(101, 67, 33)');
  await expect(page.frameLocator('iframe').getByText('Outside')).toHaveCount(0);
  await page.getByLabel('CSS to add').blur();
  await expect(page.getByText(SAVED_LOOK)).toBeVisible();
  await page.reload();
  await expectBars(page, 'rgb(18, 52, 86)');
  await expect(page.getByText('Your own CSS is in use as well.')).toBeVisible();
});

test('the standard look comes back with one press, and so does the look before it', async ({ page }) => {
  await openNewsletter(page, { pieces: PIECES });
  await openLook(page);
  await page.getByRole('radio', { name: 'Gold' }).check();
  await page.getByRole('button', { name: 'Go back to the standard look' }).click();
  await expectBars(page, GREEN);
  await expect(page.getByRole('radio', { name: 'Green', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expectBars(page, GOLD);
  await expect(page.getByText(SAVED_LOOK)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Gold' })).toBeChecked();
});

test('a newsletter that has gone out keeps its look', async ({ page }) => {
  const { id } = await openNewsletter(page, { pieces: PIECES });
  await page.getByRole('button', { name: 'It has gone out' }).click();
  await expect(page.getByText('This newsletter has gone out.', { exact: true })).toBeVisible();
  await openLook(page);
  await page.getByRole('radio', { name: 'Gold' }).check();
  await expectBars(page, GOLD);
  await expect(page.getByText(SAVED_LOOK)).toBeVisible();
  await page.goto(`/newsletter#${id}`);
  await expect(headings(page).first()).toHaveText('Welcome');
  await expectBars(page, GREEN);
});

test('the look stays when the due date is changed, and writers see it', async ({ page, openDevice }) => {
  await openNewsletter(page);
  await openLook(page);
  await page.getByRole('group', { name: 'Size of the titles' }).getByRole('radio', { name: 'Largest' }).check();
  await expect(page.getByText(SAVED_LOOK)).toBeVisible();
  await page.getByRole('link', { name: 'Back to Settings' }).click();
  await page.getByLabel('When articles are due').fill('Articles are due by January 20.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Writers see this on their page.')).toBeVisible();
  const writer = await openDevice();
  await writer.goto('/article');
  await expect(writer.getByText('Articles are due by January 20.')).toBeVisible();
  await expect(newsletter(writer).getByRole('heading', { name: 'Your title' })).toHaveCSS('font-size', /^34\.6/);
});

test('a look that could not be saved is saved with another press', async ({ page }) => {
  await openNewsletter(page);
  await openLook(page);
  await page.route('**/api/settings', (route) => route.abort());
  await page.getByRole('radio', { name: 'Gold' }).check();
  await expect(page.getByText('Not saved yet.')).toBeVisible();
  await page.unroute('**/api/settings');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(SAVED_LOOK)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Gold' })).toBeChecked();
});

const addPoppy = async (page) => {
  await page.getByRole('link', { name: 'Edit “Poetry”' }).click();
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'poppy.png'));
  await page.getByLabel('Caption for photo 1').fill('A poppy');
  await page.getByRole('button', { name: 'Done' }).first().click();
};

test('the saved copy of everything can be read without the site', async ({ page, context }) => {
  await openNewsletter(page, { pieces: PIECES });
  await addPoppy(page);
  const file = await saveCopy(page);
  const reader = await context.newPage();
  await reader.route(/^http/, (route) => route.abort());
  await reader.setContent(await readFile(file, 'utf8'));
  await expect(reader.getByText('Bring lunch.')).toBeVisible();
  await expect(photoIn(reader, 'A poppy')).toHaveJSProperty('naturalWidth', 1120);
});

test('the saved copy of everything is named after the day it was saved on', async ({ openDevice }) => {
  const page = await openDevice({ timezoneId: 'America/Los_Angeles' });
  // In London it is the next day already.
  await page.clock.setFixedTime('2026-12-25T16:30:00-08:00');
  await openNewsletter(page);
  await openSettings(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a copy of everything' }).click()]);
  expect(download.suggestedFilename()).toBe('Newsletters 2026-12-25.html');
});

test('nothing in the saved copy of everything can run, whatever got into the words', async ({ page, context }) => {
  await openNewsletter(page, { pieces: PIECES });
  const text = await readFile(await saveCopy(page), 'utf8');
  const reader = await context.newPage();
  await reader.setContent(text.replace('Bring lunch.', 'Bring lunch.<img src="data:," onerror="document.title = `Changed`">'));
  await reader.locator('img[onerror]').evaluate((img) => img.decode().catch(() => {}));
  await expect(reader).toHaveTitle('Newsletters');
});

test('everything in a saved copy can be brought back to an empty site', async ({ page, browser, site, baseURL }) => {
  const { id } = await openNewsletter(page, { pieces: PIECES });
  await addPoppy(page);
  const file = { name: 'Newsletters.html', mimeType: 'text/html', buffer: await readFile(await saveCopy(page)) };
  const context = await browser.newContext({ baseURL });
  await context.addCookies([{ name: 'practice-site', value: `${site}-new`, url: baseURL }]);
  const other = await context.newPage();
  await signIn(other);
  await other.goto('/newsletter#settings');
  await other.getByLabel('Bring back from a saved copy').setInputFiles(file);
  await expect(other.getByText('The newsletter “January 2027”')).toBeVisible();
  await other.getByRole('button', { name: 'Bring all of this back' }).click();
  await expect(other.getByText('1 newsletter, 5 articles, and 1 photo are back. Nothing else was changed.')).toBeVisible();
  await other.goto(`/newsletter#${id}`);
  await expect(headings(other)).toHaveText(['Welcome', 'Field Trips', 'Ring Mountain', 'Mount Burdell', 'Poetry']);
  await expect(photoIn(newsletter(other), 'A poppy')).toHaveJSProperty('naturalWidth', 1120);
  await context.close();
});

test('an article is deleted for good, and only a saved copy can bring it back', async ({ page, openDevice }) => {
  const writer = await openDevice();
  const { id } = await sendArticle(writer, { title: 'Oaks of Marin' });
  await openNewsletter(page);
  const file = { name: 'Newsletters.html', mimeType: 'text/html', buffer: await readFile(await saveCopy(page)) };
  await page.goBack();
  await page.getByRole('link', { name: 'Read it' }).click();
  await page.getByRole('button', { name: 'Delete it', exact: true }).click();
  await page.getByRole('button', { name: 'Delete it for good' }).click();
  await expect(page.getByText('“Oaks of Marin” has been deleted.')).toBeVisible();
  await expect(page.getByText('Nothing new has been sent to you.')).toBeVisible();
  await writer.goto(`/article#${id}`);
  await expect(writer.getByText('The editor has deleted this article.')).toBeVisible();
  await openSettings(page);
  await page.getByLabel('Bring back from a saved copy').setInputFiles(file);
  await expect(page.getByText('“Oaks of Marin”, from Rosa Lee')).toBeVisible();
  await page.getByRole('button', { name: 'Bring all of this back' }).click();
  await expect(page.getByText('1 article is back. Nothing else was changed.')).toBeVisible();
  await writer.reload();
  await expect(writer.getByLabel('Title', { exact: true })).toHaveValue('Oaks of Marin');
});
