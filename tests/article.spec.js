import {
  blockStorage, breakSaving, changeArticle, comeBack, createPhoto, createWordFile, expect, holdPhotoAnswers, isCursorInView, loseConnection,
  openNewsletter, paste, photoIn, publish, readArticle, refuseCookies, ROSA, SAVED, selectText, sendArticle, signIn, test, writingBox,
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

// What the page asks when the same words were changed on it and on another computer.
const question = (page) => page.getByText('This article was also changed in another place');

const answer = (page, choice) => page.getByRole('button', { name: choice }).click();

// The words and captions of an article as they will be printed, from top to bottom.
const printed = (page) => preview(page).locator('.article-body p').filter({ hasNotText: `By ${ROSA.author}` });

const addPhoto = async (page, number, caption) => {
  await page.getByLabel(/^Add (a|another) photo$/).setInputFiles(await createPhoto(page, `${caption}.png`, { color: `#${number}b5621` }));
  await page.getByLabel(`Caption for photo ${number}`).fill(caption);
};

const toBody = (paragraphs) => paragraphs.map((text) => `<p>${text}</p>`).join('');

// Most programs give every line of a poem as a paragraph, and the gap between two verses as an empty one.
const POEM_LINES = ['First the rain,', 'then the oaks.', '', 'First the acorns,', 'then the jays.'];
const VERSES = ['First the rain, then the oaks.', 'First the acorns, then the jays.'];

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
  await expect(page.getByRole('button', { name: 'Please give it a title.' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Please add your name.' })).toBeVisible();
  await fillAboutYou(page);
  await expect(page.getByText('Nothing is missing any more. Press “Send to the editor” again.')).toBeVisible();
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

test('a slip that has been put right is no longer pointed out', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Poetry');
  await writingBox(page).fill('Register here with your heart.');
  await fillAboutYou(page);
  await send(page);
  await expect(page.getByText('It says “Register here”, but there is no link.')).toBeVisible();
  await writingBox(page).fill('Come with your heart.');
  await expect(page.getByText('That is put right. Press “Send to the editor” again.')).toBeVisible();
  await expect(page.getByText('It says “Register here”, but there is no link.')).toBeHidden();
  await send(page);
  await expect(page.getByRole('heading', { name: 'Your article has arrived' })).toBeVisible();
});

test('a walk without a meeting place is pointed out before it is sent', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 20));
  await openNewArticle(page);
  await page.getByText('A walk, talk or other event').click();
  await page.getByLabel('Title', { exact: true }).fill('Ring Mountain');
  await page.getByLabel('Date and time').fill('Saturday, January 9, 10 am');
  await fillAboutYou(page);
  await send(page);
  await expect(page.getByText('No place has been given.')).toBeVisible();
  await page.getByLabel('Place').fill('At the gate');
  await expect(page.getByText('That is put right. Press “Send to the editor” again.')).toBeVisible();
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

test('whoever comes back to words that have grown on another device goes on typing at the same place', async ({ page }) => {
  const BODY = '<p>We walked around the lake.</p><p>Then it rained.</p>';
  const expected = {
    'the lake.': ['We walked around the lake. It was warm.', 'Then it rained. So we had tea.'],
    'it rained.': ['We walked around the lake.', 'Then it rained. So we had tea. It was warm.'],
  };
  for (const [words, paragraphs] of Object.entries(expected)) {
    const article = await sendArticle(page, { title: `After ${words}`, body: BODY });
    await page.goto(`/article#${article.id}`);
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue(`After ${words}`);
    await selectText(writingBox(page), words);
    await page.keyboard.press('ArrowRight');
    await changeArticle(page, article, { body: BODY.replace('rained.', 'rained. So we had tea.') });
    await comeBack(page);
    await expect(writingBox(page)).toContainText('So we had tea.');
    await page.keyboard.type(' It was warm.');
    await expect(writingBox(page).locator('p')).toHaveText(paragraphs);
  }
});

test('a cursor at the start of a paragraph is still there when the words above it have changed on another device', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Lake', body: '<p>We met at nine.</p><p>We rested.</p>' });
  await page.goto(`/article#${article.id}`);
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.press('Home');
  await changeArticle(page, article, { body: '<p>We met at the lake.</p><p>We rested.</p>' });
  await comeBack(page);
  await expect(writingBox(page)).toContainText('at the lake.');
  await page.keyboard.type('It rained. ');
  await expect(writingBox(page).locator('p')).toHaveText(['We met at the lake.', 'It rained. We rested.']);
});

test('words typed without a connection are kept, even when the page is closed', async ({ page, context }) => {
  const article = await sendArticle(page, { title: 'Lichens' });
  await breakSaving(page, { isArriving: false });
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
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
  await breakSaving(page, { isArriving: false });
  for (const window of [page, second]) {
    await window.goto(`/article#${article.id}`);
    await expect(writingBox(window)).toHaveText('Some words.');
  }
  await writingBox(page).fill('Words typed on the train.');
  await saveChanges(page);
  await expect(page.getByText('Nothing is lost.')).toBeVisible();
  await page.close();
  await second.reload();
  await expect(writingBox(second)).toHaveText('Words typed on the train.');
  await expect(second.getByText(SAVED)).toBeVisible();
});

test('older words that were kept do not come back once newer ones have arrived', async ({ page, context }) => {
  const article = await sendArticle(page, { title: 'Oaks', body: '<p>Acorns fall.</p>' });
  const writeInWindow = async (words, connection) => {
    const window = await context.newPage();
    await breakSaving(window, connection);
    await window.goto(`/article#${article.id}`);
    await writingBox(window).press('ControlOrMeta+End');
    await window.keyboard.type(words);
    await expect(window.getByText('Your words are safe on this computer, and will be saved later.')).toBeVisible();
    return window;
  };
  const first = await writeInWindow(' Jays come.', { isArriving: false });
  await first.close();
  const second = await writeInWindow(' Squirrels too.', { isArriving: true });
  await expect.poll(async () => (await readArticle(page, article)).body).toBe('<p>Acorns fall. Jays come. Squirrels too.</p>');
  await second.close();
  await page.goto(`/article#${article.id}`);
  await saveChanges(page);
  await expect(page.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
  await page.getByRole('link', { name: 'Keep writing' }).click();
  await expect(writingBox(page)).toHaveText('Acorns fall. Jays come. Squirrels too.');
});

test('words that were taken out again at once do not come back later', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.clock.install();
  await page.goto(`/article#${article.id}`);
  const title = page.getByLabel('Title', { exact: true });
  await title.fill('Oaks and jays');
  await page.clock.runFor(700);
  await title.fill('Oaks');
  await page.reload();
  await expect(title).toHaveValue('Oaks');
  await saveChanges(page);
  await expect(page.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
  expect((await readArticle(page, article)).title).toBe('Oaks');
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

test('an article that could not be sent says so, and is sent when the button is pressed again', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Oaks');
  await writingBox(page).fill('Some words.');
  await fillAboutYou(page);
  await page.route('**/send', (route) => route.abort());
  await send(page);
  await expect(page.getByText('Your article was not sent.')).toBeVisible();
  await page.unroute('**/send');
  await send(page);
  await expect(page.getByRole('heading', { name: 'Your article has arrived' })).toBeVisible();
});

test('on a shared computer the list of articles can be forgotten, and an unfinished one opens again with its link', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).fill('Forty years on the mountain.');
  await finishLater(page);
  await page.getByRole('link', { name: 'See your articles' }).click();
  await page.getByRole('button', { name: 'Forget my articles on this computer' }).click();
  await expect(page.getByText('“Forty years on the mountain.” is not finished yet. You will need this link to open it again:')).toBeVisible();
  const [address] = (await page.getByText('Open this link to carry on with my article:').innerText()).match(/http\S+/);
  await page.getByRole('button', { name: 'Forget them here' }).click();
  await expect(page.getByRole('heading', { name: 'Send an article' })).toBeVisible();
  await page.goto('about:blank');
  await page.goto('/article');
  await expect(page.getByRole('heading', { name: 'Send an article' })).toBeVisible();
  await expect(writingBox(page)).toHaveText('');
  await page.goto(address);
  await expect(writingBox(page)).toHaveText('Forty years on the mountain.');
});

test('words that are only on this computer so far are not forgotten, even when the editor has deleted their article', async ({ page, context, openDevice }) => {
  const { id } = await sendArticle(page, { title: 'Oaks' });
  await sendArticle(page, { title: 'Lichens' });
  const window = await context.newPage();
  await breakSaving(window, { isArriving: false });
  await window.goto(`/article#${id}`);
  await writingBox(window).fill('My best words.');
  await expect(window.getByText('Your words are safe on this computer, and will be saved later.')).toBeVisible();
  await window.close();
  const editor = await openDevice();
  await signIn(editor);
  await editor.request.delete(`/api/articles/${id}`);
  await page.goto('/article');
  await expect(page.getByText('Your last words are only on this computer so far')).toBeVisible();
  await page.getByRole('button', { name: 'Forget my articles on this computer' }).click();
  await page.getByRole('group', { name: 'Forget my articles' }).getByRole('link', { name: 'My best words.' }).click();
  await expect(page.getByText('The editor has deleted this article. These words of it are still on this computer.')).toBeVisible();
  await expect(preview(page)).toContainText('My best words.');
  await page.getByRole('button', { name: 'Start a new article with them' }).click();
  await expect(writingBox(page)).toHaveText('My best words.');
  await expect(page.getByText(/^Saved .* Not sent yet\.$/)).toBeVisible();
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

test('a pasted table becomes lines, and a list inside a list stays inside it', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), {
    'text/html': `<table><tr><td>January 9</td><td>Ring Mountain</td></tr><tr><td><p>January 16</p></td><td><p>Mount Burdell</p></td></tr></table>
      <ul><li>Bring:</li><ul><li>Water</li><li>Lunch</li></ul></ul>`,
  });
  const text = preview(page).locator('.article-body');
  await expect(text.locator('p')).toHaveText(['January 9, Ring Mountain', 'January 16, Mount Burdell']);
  await expect(text.locator('ul > li > ul > li')).toHaveText(['Water', 'Lunch']);
});

test('every row of a table is a line of its own, even when only one of its cells is filled', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), {
    'text/html': `<table><tr><td>Manzanita</td></tr><tr><td>Toyon</td></tr></table>
      <table><tr><td>Coffeeberry</td><td></td></tr><tr><td>Sage</td><td>$5</td></tr></table>`,
  });
  await expect(preview(page).getByRole('paragraph')).toHaveText(['Manzanita', 'Toyon', 'Coffeeberry', 'Sage, $5']);
});

test('the lines of an event that is one large link stay apart, and each of them leads to the event', async ({ page }) => {
  await openNewArticle(page);
  const events = [['Oak walk', 'Saturday, January 9'], ['Fern walk', 'Saturday, January 16'], ['Moss walk', 'Saturday, January 23']];
  await paste(writingBox(page), {
    'text/html': events.map((lines, i) => `<a href="https://www.cnps.org/${i}">${lines.map((line) => `<div>${line}</div>`).join('')}</a>`).join(''),
  });
  const links = preview(page).getByRole('paragraph').getByRole('link');
  await expect(links).toHaveText(events.flat());
  for (const i of events.flat().keys()) await expect(links.nth(i)).toHaveAttribute('href', `https://www.cnps.org/${Math.floor(i / 2)}`);
});

test('the lines of an event stay apart in a list from a web page, however that page is built', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), {
    'text/html': `<ul><li><div>Saturday, January 9</div><div>Oak walk</div></li>
      <li><a href="https://www.cnps.org"><span style="display: block">Saturday, January 16</span><span style="display: block"><b>Fern walk</b></span></a></li>
      <li>Saturday, January 23<div>Moss walk</div><ul><li>Bring boots.</li></ul></li></ul>
      <dl><dt>Where:</dt><dd>Deer Park</dd></dl><section>Bring water.</section><section>Bring lunch.</section>`,
  });
  const text = preview(page).locator('.article-body');
  await expect(text.locator('> ul > li')).toHaveText(
    ['Saturday, January 9 Oak walk', 'Saturday, January 16 Fern walk', 'Saturday, January 23 Moss walk Bring boots.'], { useInnerText: true });
  await expect(text.locator('> p')).toHaveText(['Where:', 'Deer Park', 'Bring water.', 'Bring lunch.']);
});

for (const { where, before = '', after = '' } of [
  { where: 'behind a word', before: 'Where: ' },
  { where: 'in front of a word', after: ' is where we meet.' },
]) {
  test(`an address of several lines that is pasted ${where} stays together`, async ({ page }) => {
    await openNewArticle(page);
    await writingBox(page).click();
    await page.keyboard.type(`Come and see the oaks.\n\n${before}${after}`);
    for (let i = 0; i < after.length; i += 1) await page.keyboard.press('ArrowLeft');
    await paste(writingBox(page), { 'text/plain': 'Deer Park Villa\n367 Bolinas Road\nFairfax' });
    await page.getByLabel('Use a Word file').setInputFiles(createWordFile('More.docx', [{ text: BUCKEYES }]));
    await expect(printed(page)).toHaveText(
      ['Come and see the oaks.', `${before}Deer Park Villa 367 Bolinas Road Fairfax${after}`, BUCKEYES], { useInnerText: true });
  });
}

test('a line that is typed below a pasted address of two lines stays with it', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).click();
  await page.keyboard.type('Come and see the oaks.\n\nWhere: ');
  await paste(writingBox(page), { 'text/plain': 'Deer Park Villa\n367 Bolinas Road, Fairfax' });
  await page.keyboard.type('\nLeader: Rosa Lee');
  await expect(printed(page)).toHaveText(['Come and see the oaks.', 'Where: Deer Park Villa 367 Bolinas Road, Fairfax Leader: Rosa Lee'], { useInnerText: true });
});

for (const { name, key } of [{ name: 'Italic', key: 'i' }, { name: 'Bold', key: 'b' }]) {
  test(`${name} is turned off again in a new line, by its button or by key, and the button shows it`, async ({ page }) => {
    await openNewArticle(page);
    await writingBox(page).click();
    const button = page.getByRole('button', { name, exact: true });
    const [press, pressKey] = [() => button.click(), () => page.keyboard.press(`ControlOrMeta+${key}`)];
    for (const [first, toggle] of [['One', press], ['Three', pressKey]]) {
      await toggle();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.type(`${first}\n`);
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await toggle();
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await page.keyboard.type('plain\n');
    }
    await expect(printed(page)).toHaveText(['One', 'plain', 'Three', 'plain']);
    await expect(preview(page).locator(name === 'Italic' ? '.article-body em' : '.article-body strong')).toHaveText(['One', 'Three']);
  });
}

test('a space or a line break that is bold or italic by itself still separates the words beside it', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), { 'text/html': '<p><b>When:</b><b><br></b>Saturday, January 9</p>' });
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.type('\nMeet at');
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type(' ');
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type('noon.');
  await expect(preview(page).locator('.article-body p')).toHaveText(['When: Saturday, January 9', 'Meet at noon.'], { useInnerText: true });
});

test('words copied out of an email that was passed on are ordinary paragraphs, and a quotation in them can be told apart', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), {
    'text/html': `Thanks, Rosa!<blockquote type="cite">We met at ten on the dam and walked around the lake in the rain.<div><br></div>
      <blockquote><div>Look deep into nature.</div></blockquote></blockquote>`,
  });
  const text = preview(page).locator('.article-body');
  await expect(text.locator('> p')).toHaveText(['Thanks, Rosa!', /^We met at ten/]);
  await expect(text.locator('> blockquote')).toHaveText('Look deep into nature.');
  const leftOf = async (words) => (await writingBox(page).getByText(words).boundingBox()).x;
  expect(await leftOf('Look deep')).toBeGreaterThan(await leftOf('We met'));
});

test('short paragraphs stay apart when a program puts remarks between them that nobody sees', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), {
    'text/html': '<p>Bring water.</p><p>Bring lunch.</p><!--[if gte vml 1]><v:line/><![endif]--><p>Bring a hat.</p><style>p { margin: 0 }</style><p>Bring boots.</p><p>&nbsp;</p>',
  });
  await expect(preview(page).getByRole('paragraph')).toHaveText(['Bring water.', 'Bring lunch.', 'Bring a hat.', 'Bring boots.']);
});

test('a poem keeps its verses, whichever program it is copied from', async ({ page }) => {
  await openNewArticle(page);
  const ways = {
    'an email': 'First the rain,<div>then the oaks.</div><div><br></div><div>First the acorns,</div><div>then the jays.</div>',
    'Google Docs': `<b style="font-weight:normal"><p>First the rain,</p><p>then the oaks.</p><br><p>First the acorns,</p>
      <p>then the jays.</p></b>`,
    'Word, with a title right above': `<h2>Rain</h2>${toBody(POEM_LINES)}`,
  };
  for (const [name, html] of Object.entries(ways)) {
    await writingBox(page).fill('');
    await paste(writingBox(page), { 'text/html': html });
    await expect(preview(page).getByRole('paragraph'), name).toHaveText(VERSES, { useInnerText: true });
  }
  await writingBox(page).fill('');
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('Rain.docx', POEM_LINES.map((text) => ({ text }))));
  await expect(preview(page).getByRole('paragraph'), 'a Word file').toHaveText(VERSES, { useInnerText: true });
});

test('verses that are added below a poem another day stay apart', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks', body: '<p>First the leaves,<br>then the wind.</p><p>First the fog,<br>then the sun.</p>' });
  await page.goto(`/article#${article.id}`);
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.press('Enter');
  await paste(writingBox(page), { 'text/html': toBody(POEM_LINES) });
  const earlier = ['First the leaves, then the wind.', 'First the fog, then the sun.'];
  await expect(printed(page)).toHaveText([...earlier, ...VERSES], { useInnerText: true });
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('Snow.docx', [
    { text: 'First the snow,' }, { text: 'then the creek.' }, { text: '' }, { text: 'First the moss,' }, { text: 'then the ferns.' },
  ]));
  await expect(printed(page)).toHaveText(
    [...earlier, ...VERSES, 'First the snow, then the creek.', 'First the moss, then the ferns.'], { useInnerText: true });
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
    { picture: await createPhoto(page, 'poppies.png') },
    { text: 'Figure 1. Poppies near the gate', style: 'caption' },
    { text: 'Then we rested.', isBold: true },
  ]));
  await expect(page.getByText('Your words from Spring walk.docx are here now.')).toBeVisible();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('What we saw in spring');
  await expect(page.getByLabel('Caption for photo 1')).toHaveText('Poppies near the gate');
  await expect(preview(page).locator('.article-body > *')).toHaveText(['First we walked.', 'Poppies near the gate', 'Then we rested.']);
  await expect(photoIn(preview(page), 'Poppies near the gate')).toHaveJSProperty('naturalWidth', 1120);
});

test('a photo that shares a line with the caption of another one is there, with its own caption', async ({ page }) => {
  await openNewArticle(page);
  const [oak, bay, fern] = await Promise.all(['#6c8a4f', '#205080', '#803020'].map((color, i) => createPhoto(page, `${i}.png`, { color })));
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('Trees.docx', [
    { text: 'First we walked.', picture: oak }, { text: 'Figure 1. The old oak\nat the gate', style: 'caption', picture: bay },
    { text: 'Figure 2. A bay', style: 'caption' }, { text: '', style: 'caption', picture: fern }, { text: 'Then we rested.' },
  ]));
  await expect(page.getByText('3 photos added.')).toBeVisible();
  await expect(printed(page)).toHaveText(['First we walked.', 'The old oak at the gate', 'A bay', 'Then we rested.']);
  await expect(preview(page).locator('.photo')).toHaveCount(3);
});

test('the steps of a numbered list in a Word file keep their numbers when something stands between them', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('Planting.docx', [
    { text: 'Planting an oak\nin five steps', style: 'Title' },
    { text: 'Choose a sunny place.', isStep: true }, { text: 'It needs room to grow.' },
    { text: 'Dig a wide hole.', isStep: true }, { text: '' }, { text: 'Loosen the ground.', isStep: true },
    { picture: await createPhoto(page, 'hole.png') }, { text: 'Water it well.', isStep: true },
    { text: 'What to bring', isBold: true }, { text: 'A shovel.', isStep: true }, { text: 'Gloves.', isStep: true },
    { text: 'On the way home:' }, { text: 'Clean the shovel.', isStep: true },
  ]));
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Planting an oak in five steps');
  await expect(preview(page).getByRole('list')).toHaveCount(5);
  expect(await preview(page).getByRole('list').evaluateAll((lists) => lists.map(({ start }) => start))).toEqual([1, 2, 4, 1, 1]);
});

test('photos from a Word file stand beside their words, although somebody goes on writing while they are added', async ({ page }) => {
  await openNewArticle(page);
  let goOn;
  const isWritten = new Promise((resolve) => { goOn = resolve; });
  await page.route(/\/photos\?/, async (route) => {
    await isWritten;
    await route.continue();
  });
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('Walk.docx', [
    { text: 'The oak at the gate:' }, { picture: await createPhoto(page, 'oak.png') }, { text: 'Figure 1. The old oak', style: 'caption' },
    { text: 'Then the way back.' }, { picture: await createPhoto(page, 'bay.png', { color: '#205080' }) }, { text: 'Figure 2. A bay', style: 'caption' },
    { text: 'We were home by three.' },
  ]));
  await expect(page.getByText(/^Adding photo 1 of 2/)).toBeVisible();
  await writingBox(page).press('ControlOrMeta+Home');
  await page.keyboard.type('We met at ten.\nIt was warm.\n');
  goOn();
  await expect(page.getByLabel('Caption for photo 2')).toHaveText('A bay');
  await expect(preview(page).locator('.article-body > *')).toHaveText(
    ['We met at ten.', 'It was warm.', 'The oak at the gate:', 'The old oak', 'Then the way back.', 'A bay', 'We were home by three.']);
});

for (const { name, above, below, expected } of [
  {
    name: 'short lines',
    above: ['Saturday, January 9', 'Deer Park, Fairfax', 'Leader: Rosa Lee'],
    below: ['The old valley oaks stand a little apart from each other, and each of them has a kind of moss that grows on no other tree.'],
    expected: ['Saturday, January 9', 'Deer Park, Fairfax', 'Leader: Rosa Lee', 'The old oak', /^The old valley oaks/],
  },
  { name: 'the verses of a poem', above: POEM_LINES.slice(0, 2), below: POEM_LINES.slice(2), expected: [VERSES[0], 'The old oak', VERSES[1]] },
]) {
  test(`a photo from a Word file stays between ${name}`, async ({ page }) => {
    await openNewArticle(page);
    await page.getByLabel('Use a Word file').setInputFiles(createWordFile('Oaks.docx', [
      { text: 'Oaks of Marin', style: 'Title' }, ...above.map((text) => ({ text })),
      { picture: await createPhoto(page, 'oak.png') }, { text: 'Figure 1. The old oak', style: 'caption' }, ...below.map((text) => ({ text })),
    ]));
    await expect(preview(page).locator('.article-body > *')).toHaveText(expected, { useInnerText: true });
  });
}

test('the title and subtitle of a Word file stay in the text when the article has a title of its own', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Our walk in January');
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('Oaks.docx', [
    { text: 'Oaks of Marin', style: 'Title' }, { text: 'A morning with Rosa Lee', style: 'Subtitle' }, { text: 'The oak at the gate:' },
    { picture: await createPhoto(page, 'oak.png') }, { text: 'Figure 1. The old oak', style: 'caption' }, { text: 'Then the way back.' },
  ]));
  await expect(preview(page).locator('.article-body > *')).toHaveText(
    ['Oaks of Marin', 'A morning with Rosa Lee', 'The oak at the gate:', 'The old oak', 'Then the way back.']);
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Our walk in January');
});

test('the subtitle of a Word file is part of the text of an event, which has none', async ({ page }) => {
  await openNewArticle(page);
  await page.getByText('A walk, talk or other event').click();
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('Oaks.docx', [
    { text: 'Oaks of Marin', style: 'Title' }, { text: 'A morning with Rosa Lee', style: 'Subtitle' }, { text: 'Bring water.' },
  ]));
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Oaks of Marin');
  await expect(preview(page).getByRole('paragraph')).toHaveText(['A morning with Rosa Lee', 'Bring water.']);
});

test('a Word file is added after the words that are already there', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Title', { exact: true }).fill('Oaks');
  await writingBox(page).fill('Typed first.');
  await page.getByLabel('Use a Word file').setInputFiles(createWordFile('More.docx', [{ text: 'From the file.' }]));
  await expect(preview(page).locator('.article-body > *')).toHaveText(['Typed first.', 'From the file.']);
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Oaks');
});

test('a Word file is added below a divider or an empty line at the end', async ({ page }) => {
  await openNewArticle(page);
  const file = createWordFile('More.docx', [{ text: 'From the file.' }, { text: 'Its end.' }]);
  await paste(writingBox(page), { 'text/html': '<p>Pasted first.</p><hr>' });
  await page.getByLabel('Use a Word file').setInputFiles(file);
  await expect(preview(page).locator('.article-body > *')).toHaveText(['Pasted first.', '', 'From the file.', 'Its end.']);
  await writingBox(page).fill('');
  await page.keyboard.type('Typed first.\n');
  await page.getByLabel('Use a Word file').setInputFiles(file);
  await expect(preview(page).locator('.article-body > *')).toHaveText(['Typed first.', 'From the file.', 'Its end.']);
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

test('going back and forth between two versions does not make the list of them longer', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks', body: `<p>${'Many words about oaks. '.repeat(10)}</p>` });
  await changeArticle(page, article, { body: '<p>Few words.</p>' });
  await page.goto(`/article#${article.id}`);
  const versions = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Go back to this one' }) });
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await expect(versions).toHaveCount(1);
  for (const words of ['Many words', 'Few words', 'Many words']) {
    await versions.filter({ hasText: words }).getByRole('button').click();
    await expect(writingBox(page)).toContainText(words);
    await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
    await expect(versions).toHaveCount(2);
  }
});

test('words that are put in once more after going back to an earlier version are saved again', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks', body: `<p>${BUCKEYES}</p>` });
  await page.goto(`/article#${article.id}`);
  const replaceWords = async () => {
    await writingBox(page).press('ControlOrMeta+a');
    await pasteParagraphs(page, ['Acorns fall in October.']);
    await expect.poll(async () => (await readArticle(page, article)).body).toBe('<p>Acorns fall in October.</p>');
  };
  await replaceWords();
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await page.getByRole('button', { name: 'Go back to this one' }).click();
  await expect(writingBox(page)).toHaveText(BUCKEYES);
  await replaceWords();
});

test('a title that is typed once more is saved again, after another one has come from another device', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  const title = page.getByLabel('Title', { exact: true });
  const typeTitle = async () => {
    await title.fill('Oaks of Marin');
    await expect.poll(async () => (await readArticle(page, article)).title).toBe('Oaks of Marin');
    await expect(page.getByText(SAVED)).toBeVisible();
  };
  await typeTitle();
  await changeArticle(page, article, { title: 'Oak trees' });
  await comeBack(page);
  await expect(title).toHaveValue('Oak trees');
  await typeTitle();
});

test('the text that was replaced last is the first of the earlier versions', async ({ page }) => {
  // A version is kept at once when most of its words disappear.
  const [acorns, buckeyes] = ['Acorns', 'Buckeyes'].map((name) => `<p>${`${name} are what this is about. `.repeat(10)}</p>`);
  const article = await sendArticle(page, { title: 'Marin', body: acorns });
  for (const body of ['<p>Oops.</p>', buckeyes, '<p>Not again.</p>']) await changeArticle(page, article, { body });
  await page.goto(`/article#${article.id}`);
  const versions = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Go back to this one' }) });
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await expect(versions).toHaveText([/Buckeyes/, /Acorns/]);
  await versions.last().getByRole('button').click();
  await expect(writingBox(page)).toContainText('Acorns');
  await writingBox(page).fill('And once more.');
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await expect(versions).toHaveText([/Acorns/, /Not again/, /Buckeyes/]);
});

test('the earlier versions of a walk can be told apart by its date and place', async ({ page }) => {
  // A version is kept at once when most of its words disappear.
  const [body, oops] = [`<p>${BUCKEYES}</p>`, '<p>Oops.</p>'];
  const article = await sendArticle(page, { kind: 'event', title: 'Ring Mountain', when: 'Saturday, January 9, 10 am', where: 'At the gate', body });
  for (const fields of [{ body: oops }, { body, when: 'Saturday, January 16, 9 am', where: 'At the school' }, { body: oops }]) await changeArticle(page, article, fields);
  await page.goto(`/article#${article.id}`);
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await expect(page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Go back to this one' }) })).toHaveText(
    [/January 16, 9 am.*At the school.*The buckeyes/, /January 9, 10 am.*At the gate.*The buckeyes/]);
});

test('an article that is pasted a second time can take the place of the first', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), { 'text/html': toBody(['Wee met at ten.', BUCKEYES, 'Then the way back.']) });
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'oak.png'));
  await page.getByLabel('Caption for photo 1').fill('The old oak');
  await page.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.press('Enter');
  await paste(writingBox(page), { 'text/html': toBody(['We met at ten.', BUCKEYES, 'Then the way back.']) });
  await expect(page.getByText('The article is in the box twice now.')).toBeVisible();
  await expect(printed(page)).toHaveText(['Wee met at ten.', BUCKEYES, 'The old oak', 'Then the way back.', 'We met at ten.', BUCKEYES, 'Then the way back.']);
  await page.getByRole('button', { name: 'Keep only the new one' }).click();
  await expect(printed(page)).toHaveText(['We met at ten.', BUCKEYES, 'The old oak', 'Then the way back.']);
});

for (const isLate of [false, true]) {
  test(`a corrected Word file can take the place of the first ${isLate ? 'before' : 'after'} its new photo has arrived`, async ({ page }) => {
    await openNewArticle(page);
    const [oak, bay, fern] = await Promise.all(['#6c8a4f', '#205080', '#803020'].map((color, i) => createPhoto(page, `${i}.png`, { color })));
    const useFile = (place, ...above) => page.getByLabel('Use a Word file').setInputFiles(createWordFile('Walk.docx', [
      { text: 'Oaks of Marin', style: 'Title' }, { text: 'A morning with Rosa Lee', style: 'Subtitle' }, ...above,
      { text: BUCKEYES }, { picture: oak }, { text: 'Figure 1. The old oak', style: 'caption' },
      { text: `We met at the ${place}.` }, { picture: bay }, { text: 'Figure 2. A bay', style: 'caption' },
    ]));
    await useFile('gait');
    await expect(page.getByText('2 photos added.')).toBeVisible();
    let goOn;
    const isPressed = new Promise((resolve) => { goOn = resolve; });
    await page.route(/\/photos\?/, async (route) => {
      if (isLate) await isPressed;
      await route.continue();
    });
    await useFile('gate', { picture: fern }, { text: 'Figure 3. A fern', style: 'caption' });
    if (!isLate) await expect(page.getByLabel('Caption for photo 3')).toHaveText('A fern');
    await page.getByRole('button', { name: 'Keep only the new one' }).click();
    goOn();
    await expect(printed(page)).toHaveText(['A morning with Rosa Lee', 'A fern', BUCKEYES, 'The old oak', 'We met at the gate.', 'A bay']);
  });
}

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

test('the lines around one that was deleted look as they did before', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).click();
  await page.keyboard.type('Acorns fall.\nJays hide them.\nSome sprout.\nA few grow old.');
  await writingBox(page).getByText('Jays hide them.').click({ clickCount: 3 });
  await page.keyboard.press('Delete');
  await expect(preview(page).locator('.article-body p')).toHaveText(['Acorns fall.', 'Some sprout.', 'A few grow old.']);
  await writingBox(page).press('ControlOrMeta+a');
  await paste(writingBox(page), { 'text/html': '<p>Bring:</p><ul><li>water</li><li>lunch</li><li>a hat</li></ul>' });
  await writingBox(page).getByText('lunch').click({ clickCount: 3 });
  await page.keyboard.press('Delete');
  await expect(preview(page).getByRole('listitem')).toHaveText(['water', 'a hat']);
});

test('a line looks as it did before when the empty heading, item or line above it is deleted', async ({ page }) => {
  await openNewArticle(page);
  for (const key of ['Delete', 'Backspace']) {
    await writingBox(page).press('ControlOrMeta+a');
    await paste(writingBox(page), {
      'text/html': '<h2>Acorns</h2><p>They fall.</p><ul><li>Water</li></ul><p>They sprout,<br>some of them.</p><p>Later:</p><h2>Buckeyes</h2>',
    });
    for (const words of ['Acorns', 'Water', 'Later:']) {
      await selectText(writingBox(page), words);
      await page.keyboard.press('Delete');
      if (key === 'Backspace') await page.keyboard.press('ArrowRight');
      await page.keyboard.press(key);
    }
    await expect(preview(page).getByRole('listitem'), key).toHaveCount(0);
    await expect(preview(page).getByRole('paragraph'), key).toHaveText(['They fall.', 'They sprout, some of them.'], { useInnerText: true });
    await expect(preview(page).getByRole('heading'), key).toHaveText('Buckeyes');
  }
});

test('Enter in an empty line leads out of a quotation, and “Bold” makes ordinary words of a heading', async ({ page }) => {
  await openNewArticle(page);
  await paste(writingBox(page), { 'text/html': '<h2>Oaks</h2><p>She wrote:</p><blockquote><p>Look deep into nature.</p></blockquote>' });
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.type('\n\nWe went home.');
  const text = preview(page).locator('.article-body');
  await expect(text.locator('> blockquote')).toHaveText('Look deep into nature.');
  await expect(text.locator('> p')).toHaveText(['She wrote:', 'We went home.']);
  await writingBox(page).getByText('Oaks').click();
  await page.getByRole('button', { name: 'Bold' }).click();
  await expect(text.locator('> p')).toHaveText(['Oaks', 'She wrote:', 'We went home.']);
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
  const typing = () => page.keyboard.type('Buckeyes.');
  const pasting = () => pasteParagraphs(page, ['Buckeyes.', 'They bloom.']);
  const button = () => page.getByRole('button', { name: 'Undo' }).click();
  const keys = () => page.keyboard.press('ControlOrMeta+z');
  for (const [replace, undo] of [[typing, button], [typing, keys], [pasting, button], [pasting, keys]]) {
    await writingBox(page).press('ControlOrMeta+a');
    await replace();
    await expect(writingBox(page).locator('h3')).toHaveCount(0);
    await undo();
    await expect(writingBox(page).locator('h3, p')).toHaveText(['Acorns', 'They fall.']);
  }
});

test('Undo goes back no further than to the words that have come from another device', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).click();
  await page.keyboard.type('The path was muddy.\nLunch was at the pond.\nWe were home by three.');
  await writingBox(page).press('ControlOrMeta+a');
  await paste(writingBox(page), { 'text/html': '<p>The path was dry.</p><p>Lunch was on the hill.</p>' });
  await expect(page.getByText(SAVED)).toBeVisible();
  const id = new URL(page.url()).hash.slice(1);
  await changeArticle(page, { id }, { body: '<p>The path was very dry.</p><p>Lunch was on the hill.</p>' });
  await comeBack(page);
  await expect(writingBox(page)).toContainText('very dry.');
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.type(' It was good.');
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(writingBox(page).locator('p')).toHaveText(['The path was very dry.', 'Lunch was on the hill.']);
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
  await page.keyboard.type('First the rain,\nthen the oaks.\n\nFirst the acorns,\nthen the jays.\nx');
  // A slip in the empty line between two verses is corrected.
  await page.keyboard.press('Backspace');
  await page.keyboard.type('\nFirst the leaves,\nthen the wind.');
  await expect(preview(page).getByRole('paragraph')).toHaveText(
    ['First the rain, then the oaks.', 'First the acorns, then the jays.', 'First the leaves, then the wind.'], { useInnerText: true });
});

test('the lines of a verse stay together when one of them is brought back, or typed anew', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).click();
  await page.keyboard.type('First the rain,\nthen the fog,\nthen the oaks.\n\nFirst the acorns,\nthen the jays.');
  const expectVerses = (line) => expect(preview(page).getByRole('paragraph')).toHaveText(
    [`First the rain, ${line}then the oaks.`, 'First the acorns, then the jays.'], { useInnerText: true });
  const deleteFog = async () => {
    await writingBox(page).getByText('then the fog,').click({ clickCount: 3 });
    await page.keyboard.press('Delete');
    await expectVerses('');
  };
  await expectVerses('then the fog, ');
  await deleteFog();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expectVerses('then the fog, ');
  await deleteFog();
  await page.keyboard.type('then the wind,');
  await expectVerses('then the wind, ');
});

test('a poem goes on another day where it ended', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks', body: '<p>First the rain,<br>then the oaks.</p><p>First the acorns,</p>' });
  await page.goto(`/article#${article.id}`);
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.type('\nthen the jays.\n\nFirst the leaves,\nthen the wind.');
  await expect(preview(page).getByRole('paragraph')).toHaveText(
    ['By Rosa Lee', 'First the rain, then the oaks.', 'First the acorns, then the jays.', 'First the leaves, then the wind.'], { useInnerText: true });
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
  await page.getByLabel('Use a Word file').setInputFiles({ name: 'Oaks.doc', mimeType: 'application/msword', buffer: Buffer.from('d0cf11e0a1b11ae1', 'hex') });
  await expect(page.getByText('This page cannot read Oaks.doc. It was saved by an older kind of Word.')).toBeVisible();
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

test('a link is added where no words are chosen', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).click();
  await page.keyboard.type('Write to ');
  await page.getByRole('button', { name: 'Add a link' }).click();
  await page.getByLabel('Words that people will press').fill('Rosa');
  await page.getByLabel('Web or email address').fill('rosa@example.com');
  await page.getByRole('button', { name: 'Add the link' }).click();
  await page.keyboard.type('about it.');
  await expect(writingBox(page)).toHaveText('Write to Rosa about it.');
  await expect(preview(page).getByRole('link', { name: 'Rosa', exact: true })).toHaveAttribute('href', 'mailto:rosa@example.com');
});

test('pressing “Add a link” again after filling in the form adds the link', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).fill('Look at our page for more.');
  await selectText(writingBox(page), 'our page');
  await page.getByRole('button', { name: 'Add a link' }).click();
  await page.getByLabel('Web or email address').fill('www.cnps.org');
  await page.getByRole('button', { name: 'Add a link' }).click();
  await expect(preview(page).getByRole('link', { name: 'our page' })).toHaveAttribute('href', 'https://www.cnps.org');
  await expect(page.getByLabel('Web or email address')).toBeHidden();
});

test('the words and the address of a link are kept when the cursor is put in another place first', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).fill('More is on');
  await page.getByRole('button', { name: 'Add a link' }).click();
  await page.getByLabel('Words that people will press').fill('our page');
  await page.getByLabel('Web or email address').fill('www.cnps.org');
  await writingBox(page).press('ControlOrMeta+End');
  await page.getByRole('button', { name: 'Add a link' }).click();
  await expect(page.getByLabel('Words that people will press')).toHaveValue('our page');
  await page.getByRole('button', { name: 'Add a link' }).click();
  await expect(preview(page).getByRole('paragraph')).toHaveText('More is on our page');
  await expect(preview(page).getByRole('link', { name: 'our page' })).toHaveAttribute('href', 'https://www.cnps.org');
});

test('the words of a link can be changed without moving the words beside it', async ({ page }) => {
  const article = await sendArticle(page, {
    title: 'Oaks', body: '<p>See <a href="https://www.cnps.org">our page</a>, or <a href="https://www.cnps.org">write</a> to us.</p>',
  });
  await page.goto(`/article#${article.id}`);
  for (const [words, others] of [['our page', 'our new page'], ['write', 'write a letter']]) {
    await writingBox(page).getByRole('link', { name: words }).click();
    await page.getByRole('button', { name: 'Change the link' }).click();
    await page.getByLabel('Words that people will press').fill(others);
    await page.getByRole('button', { name: 'Add the link' }).click();
  }
  await expect(preview(page).getByText('See our new page, or write a letter to us.', { exact: true })).toBeVisible();
  expect(await writingBox(page).evaluate((box) => box.textContent.replaceAll('\u00a0', ' '))).toBe('See our new page, or write a letter to us.');
});

test('what is typed after a link was changed or taken out replaces nothing', async ({ page }) => {
  await openNewArticle(page);
  await writingBox(page).fill('Look at our page');
  const press = (name) => page.getByRole('button', { name, exact: true }).click();
  await selectText(writingBox(page), 'our page');
  await press('Add a link');
  await page.getByLabel('Web or email address').fill('www.cnps.org');
  await press('Add the link');
  await page.keyboard.type('!');
  await expect(writingBox(page)).toHaveText('Look at our page!');
  await expect(writingBox(page).getByRole('link')).toHaveText('our page');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await press('Change the link');
  await press('Cancel');
  await page.keyboard.type('s');
  await expect(writingBox(page).getByRole('link')).toHaveText('our pagse');
  await press('Change the link');
  await press('Take the link out');
  await page.keyboard.type('?');
  await expect(writingBox(page)).toHaveText('Look at our pagse?!');
  await expect(writingBox(page).getByRole('link')).toHaveCount(0);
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

test('nobody is corrected in the middle of typing a date', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 11, 20, 9) });
  await openNewArticle(page);
  await page.getByText('A walk, talk or other event').click();
  await send(page);
  const reminder = page.getByRole('button', { name: 'Please say when it is.' });
  const when = page.getByLabel('Date and time');
  const answer = page.locator('.field', { has: when }).locator('.message');
  await expect(reminder).toBeVisible();
  await page.clock.pauseAt(new Date(2026, 11, 20, 10));
  await when.pressSequentially('Saturday, January 1');
  await page.clock.runFor(1000);
  await expect(reminder).toBeHidden();
  await expect(answer).toHaveText('');
  await when.pressSequentially('6, 10 am');
  await page.clock.runFor(2000);
  await expect(answer).toHaveText('That is Saturday, January 16, 2027.');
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
    ['January 9 and 10 in the morning', ''],
    ['January 9, 10 in the morning', 'That is Saturday, January 9, 2027.'],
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
  await expect(page.getByLabel('Caption for photo 1')).toHaveText('A valley oak');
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

const WALK = ['We met at ten.', 'The oak at the gate:', 'Then the way back.'];
const WITH_OAK = ['We met at ten.', 'The oak at the gate:', 'The old oak', 'Then the way back.'];

// Opens an article with a photo below its second paragraph.
const openWalk = async (page) => {
  const article = await sendArticle(page, { title: 'A walk', body: toBody(WALK) });
  await page.goto(`/article#${article.id}`);
  await addPhoto(page, 1, 'The old oak');
  await page.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
  await expect(printed(page)).toHaveText(WITH_OAK);
  await expect(page.getByText(SAVED)).toBeVisible();
  return article;
};

const deleteParagraphs = async (page, first, last) => {
  await writingBox(page).evaluate((box, [from, to]) => {
    box.focus();
    getSelection().setBaseAndExtent(box.children[from], 0, box.children[to], 1);
  }, [first, last]);
  await page.keyboard.press('Delete');
};

test('a photo is back beside its paragraph after Undo, even when the page was saved in between', async ({ page }) => {
  await openWalk(page);
  await deleteParagraphs(page, 0, 1);
  await expect(printed(page)).toHaveText(['The old oak', 'Then the way back.']);
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.getByRole('toolbar', { name: 'Formatting', exact: true }).getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(printed(page)).toHaveText(WITH_OAK);
});

test('a photo is back beside its paragraph when Undo is pressed several times in a row', async ({ page }) => {
  await openWalk(page);
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.type('\nWe were home by three.');
  await expect(printed(page)).toHaveText([...WITH_OAK, 'We were home by three.']);
  await deleteParagraphs(page, 3, 3);
  await expect(printed(page)).toHaveText(WITH_OAK);
  await deleteParagraphs(page, 1, 2);
  await expect(printed(page)).toHaveText(['We met at ten.', 'The old oak']);
  for (let i = 0; i < 2; i += 1) await page.getByRole('toolbar', { name: 'Formatting', exact: true }).getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(printed(page)).toHaveText([...WITH_OAK, 'We were home by three.']);
});

test('two photos keep their order when the paragraphs between and below them are deleted', async ({ page }) => {
  await openWalk(page);
  await addPhoto(page, 2, 'A bay');
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: 'Move up photo 2 in the text' }).click();
  await expect(printed(page)).toHaveText(['We met at ten.', 'A bay', ...WITH_OAK.slice(1)]);
  await deleteParagraphs(page, 1, 2);
  await expect(printed(page)).toHaveText(['We met at ten.', 'A bay', 'The old oak']);
});

test('a photo that is put back stands beside the same words as before', async ({ page }) => {
  await openWalk(page);
  await page.getByRole('button', { name: 'Take out photo 1' }).click();
  await expect(printed(page)).toHaveText(WALK);
  await writingBox(page).press('ControlOrMeta+Home');
  await page.keyboard.type('A walk in May.\nIt was warm.\n');
  await page.getByRole('button', { name: 'Put the photo back' }).click();
  await expect(printed(page)).toHaveText(['A walk in May.', 'It was warm.', ...WITH_OAK]);
});

test('the cursor stays with somebody who goes on typing while a photo is taken out, or put back', async ({ page }) => {
  await openWalk(page);
  await addPhoto(page, 2, 'A bay');
  const caption = page.getByLabel('Caption for photo 1');
  const letTakeOut = await holdPhotoAnswers(page);
  await page.getByRole('button', { name: 'Take out photo 2' }).click();
  await caption.press('ControlOrMeta+End');
  await page.keyboard.type(' at');
  await letTakeOut();
  await expect(page.getByText('This photo has been taken out.')).toBeVisible();
  await page.keyboard.type(' the gate');
  const letPutBack = await holdPhotoAnswers(page);
  await page.getByRole('button', { name: 'Put the photo back' }).click();
  await caption.press('ControlOrMeta+End');
  await page.keyboard.type(', photo');
  await letPutBack();
  await expect(page.getByLabel('Caption for photo 2')).toHaveText('A bay');
  await page.keyboard.type(' by Tom');
  await expect(caption).toHaveText('The old oak at the gate, photo by Tom');
});

test('a photo caption uses normal body text by default and supports bold, italic and links', async ({ page }) => {
  await openNewArticle(page);
  await pasteParagraphs(page, ['Body text']);
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'oak.png'));
  const caption = page.getByLabel('Caption for photo 1');
  const captionTools = page.getByRole('toolbar', { name: 'Caption formatting' });
  await caption.click();
  await page.keyboard.type('Oak ');
  await captionTools.getByRole('button', { name: 'Italic' }).click();
  await page.keyboard.type('Quercus lobata');
  await captionTools.getByRole('button', { name: 'Italic' }).click();
  await page.keyboard.type(' by ');
  await captionTools.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type('Rosa');
  await captionTools.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type(' ');
  await captionTools.getByRole('button', { name: 'Add a link' }).click();
  const linkForm = page.locator('.writing-box-inline .link-form');
  await linkForm.getByLabel('Words that people will press').fill('CNPS');
  await linkForm.getByLabel('Web or email address').fill('www.cnps.org');
  await linkForm.getByRole('button', { name: 'Add the link' }).click();
  const printedCaption = preview(page).locator('.photo p');
  await expect(printedCaption).toHaveText('Oak Quercus lobata by Rosa CNPS');
  await expect(printedCaption.locator('em')).toHaveText('Quercus lobata');
  await expect(printedCaption.locator('strong')).toHaveText('Rosa');
  await expect(printedCaption.locator('a')).toHaveAttribute('href', 'https://www.cnps.org');
  const styles = await preview(page).locator('body').evaluate(() => {
    const bodyP = getComputedStyle(document.querySelector('.article-body > p'));
    const capP = getComputedStyle(document.querySelector('.article-body .photo p'));
    return { fontStyle: capP.fontStyle, capSize: capP.fontSize, bodySize: bodyP.fontSize };
  });
  expect(styles.fontStyle).toBe('normal');
  expect(styles.capSize).toBe(styles.bodySize);
});

test('a photo that is moved while the text grows in another place stands beside the words it was moved to', async ({ page }) => {
  const article = await openWalk(page);
  await changeArticle(page, article, { body: toBody(['A walk in May.', 'It was warm.', ...WALK]) });
  await page.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
  await expect(page.getByText('The photo is now after paragraph 1 of 3.')).toBeVisible();
  await expect(printed(page)).toHaveText(['A walk in May.', 'It was warm.', 'We met at ten.', 'The old oak', 'The oak at the gate:', 'Then the way back.']);
});

test('a photo that is moved after the text has become shorter in another place goes where it was moved to', async ({ page }) => {
  const article = await openWalk(page);
  const { photos: [{ id }] } = await readArticle(page, article);
  await changeArticle(page, article, { body: toBody(WALK.slice(1)), [`place ${id}`]: 1 });
  // Here it stands behind the first paragraph now, as it does there, but that is another one.
  await page.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
  await expect(page.getByText('The photo is now after paragraph 1 of 3.')).toBeVisible();
  await expect(printed(page)).toHaveText(['The old oak', ...WALK.slice(1)]);
});

test('a page that is only looked at again leaves alone where another device has put a photo', async ({ page }) => {
  const article = await openWalk(page);
  const { photos: [{ id }] } = await readArticle(page, article);
  await changeArticle(page, article, { body: toBody(['A walk in May.', ...WALK]), [`place ${id}`]: 2 });
  await comeBack(page);
  const moved = ['A walk in May.', 'We met at ten.', 'The old oak', 'The oak at the gate:', 'Then the way back.'];
  await expect(printed(page)).toHaveText(moved);
  await page.goto('/article');
  await expect(page.getByRole('heading', { name: 'Your articles' })).toBeVisible();
  await page.goto(`/article#${article.id}`);
  await expect(printed(page)).toHaveText(moved);
});

test('a photo that is moved without a connection stands there when the article is opened again', async ({ page, context }) => {
  const article = await openWalk(page);
  await loseConnection(page);
  await page.getByRole('button', { name: 'Move up photo 1 in the text' }).click();
  await expect(page.getByText('Your words are safe on this computer, and will be saved later.')).toBeVisible();
  await page.close();
  const later = await context.newPage();
  const moved = ['We met at ten.', 'The old oak', 'The oak at the gate:', 'Then the way back.'];
  await later.goto('/article');
  await expect(later.getByText('Your last words are only on this computer so far.')).toBeVisible();
  await later.goto(`/article#${article.id}`);
  await expect(printed(later)).toHaveText(moved);
  await expect(later.getByText(SAVED)).toBeVisible();
  await later.reload();
  await expect(printed(later)).toHaveText(moved);
});

test('a photo that comes back with an earlier version is not offered a second time', async ({ page }) => {
  const article = await openWalk(page);
  await writingBox(page).fill('Oops.');
  await expect.poll(async () => (await readArticle(page, article)).body).toBe('<p>Oops.</p>');
  await page.getByRole('button', { name: 'Take out photo 1' }).click();
  await expect(page.getByText('This photo has been taken out.')).toBeVisible();
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await page.getByRole('listitem').filter({ hasText: 'We met at ten.' }).getByRole('button', { name: 'Go back to this one' }).click();
  await expect(printed(page)).toHaveText(WITH_OAK);
  await expect(page.getByText('This photo has been taken out.')).toHaveCount(0);
});

test('a photo that is taken out while words are being saved can be put back', async ({ page }) => {
  await openWalk(page);
  let goOn;
  const isSaved = new Promise((resolve) => { goOn = resolve; });
  await page.route(/\/photos\//, async (route) => {
    const response = await route.fetch();
    await isSaved;
    await route.fulfill({ response });
  });
  await writingBox(page).press('ControlOrMeta+End');
  const isAnswered = page.waitForResponse((response) => response.request().method() === 'PATCH');
  await page.keyboard.type(' We were tired.');
  await page.getByRole('button', { name: 'Take out photo 1' }).click();
  await isAnswered;
  goOn();
  await page.getByRole('button', { name: 'Put the photo back' }).click();
  await expect(printed(page)).toHaveText([...WITH_OAK.slice(0, 3), 'Then the way back. We were tired.']);
});

test('a photo stays beside its paragraph when the text from another place is used', async ({ page }) => {
  const article = await openWalk(page);
  await changeArticle(page, article, { body: toBody([...WALK.slice(0, 2), 'Then the way home.']) });
  await writingBox(page).press('ControlOrMeta+Home');
  await page.keyboard.type('A walk in May.\nIt was warm.\n');
  await expect(question(page)).toBeVisible();
  await answer(page, 'Use the other one');
  await expect(printed(page)).toHaveText([...WITH_OAK.slice(0, 3), 'Then the way home.']);
});

test('a photo stays beside its paragraph when the text on this page is kept', async ({ page }) => {
  const article = await openWalk(page);
  const { photos: [{ id }] } = await readArticle(page, article);
  await changeArticle(page, article, { body: toBody(['A walk in May.', 'It was warm.', ...WALK]), [`place ${id}`]: 4 });
  await selectText(writingBox(page), 'back');
  await page.keyboard.type('home');
  await expect(question(page)).toBeVisible();
  await answer(page, 'Keep what is on this page');
  await expect(question(page)).toBeHidden();
  await expect(page.getByText(SAVED)).toBeVisible();
  await expect(printed(page)).toHaveText([...WITH_OAK.slice(0, 3), 'Then the way home.']);
});

test('a photo that nobody has moved here stays at the end when the text on this page is kept', async ({ page }) => {
  const article = await sendArticle(page, { title: 'A walk', body: toBody(WALK) });
  await page.goto(`/article#${article.id}`);
  await addPhoto(page, 1, 'The old oak');
  await expect(page.getByText(SAVED)).toBeVisible();
  const { photos: [{ id }] } = await readArticle(page, article);
  await changeArticle(page, article, { body: toBody(['A walk in May.', ...WALK]), [`place ${id}`]: 1 });
  await selectText(writingBox(page), 'back');
  await page.keyboard.type('home');
  await expect(question(page)).toBeVisible();
  await answer(page, 'Keep what is on this page');
  await expect(question(page)).toBeHidden();
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.reload();
  await expect(printed(page)).toHaveText([...WALK.slice(0, 2), 'Then the way home.', 'The old oak']);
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

test('a picture that is much taller than wide is made to fit', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'messages.png', { width: 1080, height: 8000 }));
  await page.getByLabel('Caption for photo 1').fill('What Pat wrote');
  await expect(photoIn(preview(page), 'What Pat wrote')).toHaveJSProperty('naturalHeight', 1200);
});

test('a file that is not a photo is explained by name', async ({ page }) => {
  await openNewArticle(page);
  await page.getByLabel('Add a photo').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('words') });
  await expect(page.getByText('notes.txt is not a photo we can use.')).toBeVisible();
});

test('a photo that could not be added is named, with the reason', async ({ page }) => {
  await openNewArticle(page);
  await page.route('/api/**', (route) => route.abort());
  await page.getByLabel('Add a photo').setInputFiles(await createPhoto(page, 'oak.png'));
  await expect(page.getByText('oak.png was not added, because the article could not be saved yet. Try again in a minute.')).toBeVisible();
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
  await page.clock.runFor(1000);
  await expect(preview(page).locator('.photo')).toHaveCount(1);
});

test('words that are refused again and again are not sent without a pause', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  const times = [];
  await page.route(`**/api/articles/${article.id}`, (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    times.push(Date.now());
    return route.fulfill({ status: 409, json: { reason: 'changed-elsewhere', article, fields: ['place abc'] } });
  });
  await page.getByLabel('Title', { exact: true }).fill('Oak trees');
  await expect.poll(() => times.length).toBeGreaterThan(4);
  expect(times[4] - times[3]).toBeGreaterThan(4000);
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

test('adding photos on a page that is out of date does not replace the words from another place', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
  await changeArticle(page, article, { body: '<p>Words from the other computer.</p>' });
  await writingBox(page).fill('Words from this computer.');
  const photos = await Promise.all(['#1b5621', '#2b5621'].map((color) => createPhoto(page, `${color}.png`, { color })));
  await page.getByLabel('Add a photo').setInputFiles(photos);
  await expect(page.getByText('2 photos added.')).toBeVisible();
  await saveChanges(page);
  await expect(question(page)).toBeVisible();
  expect((await readArticle(page, article)).body).toBe('<p>Words from the other computer.</p>');
  await answer(page, 'Use the other one');
  await expect(writingBox(page)).toHaveText('Words from the other computer.');
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await expect(page.getByText('Words from this computer.')).toBeVisible();
});

test('the words that were not chosen are kept, even when the connection breaks at that moment and the page is closed', async ({ page, context }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  const window = await context.newPage();
  await window.goto(`/article#${article.id}`);
  await expect(writingBox(window)).toHaveText('Some words.');
  await changeArticle(page, article, { body: '<p>Some words from the other computer.</p>' });
  await writingBox(window).fill('Some words from this computer.');
  await expect(question(window)).toBeVisible();
  await loseConnection(window);
  await answer(window, 'Keep what is on this page');
  await expect(window.getByText('Your words are safe on this computer, and will be saved later.')).toBeVisible();
  await window.close();
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words from this computer.');
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await expect(page.getByText('Some words from the other computer.')).toBeVisible();
});

test('a choice between two versions counts, even while the words before it are still being saved', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
  await changeArticle(page, article, { body: '<p>Words from the other computer.</p>' });
  await writingBox(page).fill('Words from this computer.');
  await expect(question(page)).toBeVisible();
  // The next attempt to save is on its way when the choice is made, and knows nothing of it.
  let goOn;
  const isChosen = new Promise((resolve) => { goOn = resolve; });
  await page.route(`**/api/articles/${article.id}`, async (route) => {
    await isChosen;
    await route.continue();
  }, { times: 1 });
  const isSent = page.waitForRequest((request) => request.method() === 'PATCH');
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.type(' All of them.');
  await isSent;
  await answer(page, 'Keep what is on this page');
  goOn();
  await expect(question(page)).toBeHidden();
  await expect.poll(async () => (await readArticle(page, article)).body).toBe('<p>Words from this computer. All of them.</p>');
});

test('what is written for the editor in two places at once is all kept', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
  await changeArticle(page, article, { note: 'Please print it in May.', contact: 'rosa.lee@example.com' });
  await page.getByLabel('Anything the editor should know?').fill('Rosa has the key.');
  await page.getByLabel('Your email or phone').fill('415-555-0100');
  await saveChanges(page);
  await expect(page.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
  await page.getByRole('link', { name: 'Keep writing' }).click();
  await expect(page.getByLabel('Anything the editor should know?')).toHaveValue('Rosa has the key.\n\nPlease print it in May.');
  await expect(page.getByLabel('Your email or phone')).toHaveValue('415-555-0100, rosa.lee@example.com');
});

test('words typed while the other version takes their place are kept with the rest', async ({ page }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await page.goto(`/article#${article.id}`);
  await expect(writingBox(page)).toHaveText('Some words.');
  await changeArticle(page, article, { body: '<p>Words from the other computer.</p>' });
  await writingBox(page).fill('Words from this computer.');
  await saveChanges(page);
  await expect(page.getByText('This article was also changed in another place')).toBeVisible();
  let goOn;
  const isTyped = new Promise((resolve) => { goOn = resolve; });
  const isAsked = page.waitForRequest('**/copies');
  await page.route('**/copies', async (route) => {
    await isTyped;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Use the other one' }).click();
  await isAsked;
  await writingBox(page).press('ControlOrMeta+End');
  await page.keyboard.type(' And a last one.');
  goOn();
  await expect(writingBox(page)).toHaveText('Words from the other computer.');
  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await expect(page.getByText('Words from this computer. And a last one.')).toBeVisible();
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
  await expect(page.getByText('Your last changes came too late for this newsletter, so they are not in it.')).toBeVisible();
  await page.getByRole('button', { name: 'Start a new article with them' }).click();
  await expect(writingBox(page)).toHaveText('The walk is canceled.');
  await expect(page.getByText(/^Saved .* Not sent yet\.$/)).toBeVisible();
});

test('changes that nobody had looked at when the newsletter went out are not lost', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks', body: '<p>Acorns fall in May.</p>' });
  await publish(await openDevice(), [article], () => changeArticle(page, article, { body: '<p>Acorns fall in October.</p>' }));
  await page.goto('/article');
  await expect(page.getByText('Published in January 2027. Your last changes came too late for it')).toBeVisible();
  await page.getByRole('link', { name: 'Read it' }).click();
  await expect(preview(page)).toContainText('Acorns fall in May.');
  await expect(page.locator('ins', { hasText: 'October.' })).toBeVisible();
  await page.getByRole('button', { name: 'Start a new article with them' }).click();
  await expect(writingBox(page)).toHaveText('Acorns fall in October.');
});

test('a new article begins with the words that came too late, and says what does not come along', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { kind: 'event', title: 'Ring Mountain', when: 'Saturday, January 9, 2027', where: 'At the gate' });
  await publish(await openDevice(), [article], async () => {
    await page.goto(`/article#${article.id}`);
    await page.getByLabel('Title', { exact: true }).fill('CANCELED: Ring Mountain');
    await addPhoto(page, 1, 'The fallen oak');
    await saveChanges(page);
    await expect(page.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
  });
  await page.getByRole('link', { name: 'Keep writing' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ring Mountain');
  await expect(page.locator('ins', { hasText: 'CANCELED:' })).toBeVisible();
  await expect(page.getByText('Photo 1 is new.')).toBeVisible();
  await expect(page.getByText('A new article begins without photos, so add them again there.')).toBeVisible();
  await expect(page.getByText('“Start a new article from this one” begins with the same words, but without the date and the photo.')).toBeVisible();
  await page.getByRole('button', { name: 'Start a new article with them' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('CANCELED: Ring Mountain');
  await expect(page.getByLabel('Date and time')).toHaveValue('Saturday, January 9, 2027');
});

test('a photo that came too late is shown, and does not lead to a new article without it', async ({ page, openDevice }) => {
  const article = await sendArticle(page, { title: 'Oaks' });
  await publish(await openDevice(), [article], async () => {
    await page.goto(`/article#${article.id}`);
    await addPhoto(page, 1, 'The fallen oak');
    await saveChanges(page);
    await expect(page.getByRole('heading', { name: 'Your changes are saved' })).toBeVisible();
  });
  await page.getByRole('link', { name: 'Keep writing' }).click();
  await expect(page.getByText('Your last changes came too late for this newsletter, so they are not in it.')).toBeVisible();
  await expect(page.getByText('Photo 1 is new.')).toBeVisible();
  await expect(page.getByText('“Start a new article from this one” begins with the same words, but without the photo.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start a new article from this one' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start a new article with them' })).toHaveCount(0);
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

for (const { what, act } of [
  { what: 'somebody comes back to it', act: comeBack },
  { what: 'a photo is added', act: async (page) => page.getByLabel('Add another photo').setInputFiles(await createPhoto(page, 'bay.png')) },
  { what: 'a photo is taken out', act: (page) => page.getByRole('button', { name: 'Take out photo 1' }).click() },
]) {
  test(`a page that is still open says that the newsletter has gone out when ${what}`, async ({ page, openDevice }) => {
    const { id } = await openWalk(page);
    await publish(await openDevice(), [await readArticle(page, { id })]);
    await act(page);
    await expect(page.getByText('This was published in January 2027, so it can no longer be changed.')).toBeVisible();
    await expect(printed(page)).toHaveText(WITH_OAK);
  });
}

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

test('an article that is much too long can be tried again and again before a shorter one is saved', async ({ page }) => {
  const create = (body) => page.request.post('/api/articles', { data: { fields: { title: 'Oaks', body } } });
  const answers = await Promise.all(Array.from({ length: 41 }, () => create(`<p>${'Acorns fall. '.repeat(10_000)}</p>`)));
  expect(new Set(answers.map((answer) => answer.status()))).toEqual(new Set([413]));
  expect((await create('<p>Acorns fall.</p>')).ok()).toBe(true);
});

test('a text that is too long to be saved is pointed out until it is shorter', async ({ page }) => {
  await page.goto('/article');
  await paste(writingBox(page), { 'text/plain': 'Acorns fall. '.repeat(10_000) });
  const message = page.getByText('This text is too long to be saved.');
  await expect(message).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText(SAVED)).toBeVisible();
  await expect(message).toBeHidden();
});

test('a link that leads nowhere is explained', async ({ page }) => {
  await page.goto('/article#aaaaaaaaaaaaaaaaaaaa');
  await expect(page.getByText('That link does not lead to an article.')).toBeVisible();
});
