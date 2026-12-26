# CNPS Marin Newsletter Builder

A newsletter builder for the [CNPS Marin](https://www.cnps.org/marin) chapter. Paste articles from Word, email, or Google Docs, auto-clean the formatting, attach and resize images, arrange everything, and copy out clean HTML for Luminate (Blackbaud CMS).

**Live site:** [cnps-news.netlify.app](https://cnps-news.netlify.app)

## The original editor

It is at `/original`, and works without a password:

- **Paste cleaning** — strips Word/Docs/email formatting, keeps only semantic HTML (bold, italic, links, lists)
- **Image handling** — drag-and-drop or file picker, auto-resize via Canvas API, per-image width/alignment/alt text controls
- **Live preview** — see the assembled newsletter as you edit
- **HTML output** — toggle to view raw HTML, copy articles-only or full newsletter to clipboard
- **Editable CSS** — customize newsletter styles directly in the editor
- **Multiple newsletters** — save, load, switch, and delete newsletters by name
- **Persistence** — auto-saves to localStorage (text) and IndexedDB (images)

## Writing and editing together

Three pages let several people make a newsletter. The address of the site itself, `/`, leads to the first one:

- **`/article`** is for writers. They need no account or password. An article is saved as it is written, can have photos with captions, and goes to the editor when it is sent. The writer can keep changing it until the newsletter goes out.
- **`/newsletter`** is for the editor, behind one password. It shows what has been sent, puts approved articles in order, points out likely mistakes such as a weekday that does not fit its date, and copies the finished newsletter for Luminate. The newsletter contains only what the editor approved. Later changes by a writer wait until the editor has looked at them.
- **`/instructions`** is a one page sheet for writers, meant to be printed.

A newsletter that was put together in Word can be pasted in as a whole, and pasted again after it has been corrected there. The second time only what is new or different is taken over. The editor's page also remembers what was last copied for Luminate, on any computer, and says when the newsletter has changed since then.

The original editor works on its own and keeps its newsletters in the browser. `/newsletter` can bring their text over.

### Setting it up

1. Give the site a Netlify team of its own. When a free team uses up its monthly allowance, all of its sites stop until the next month, and photos in newsletters that were already sent stop showing.
2. In Netlify, add an environment variable `EDITOR_PASSWORD` with a long password, then deploy again. Changing it later signs every editor out.
3. Open `/newsletter`, go to Settings, and fill in when articles are due. "Look of the newsletter" there has colors, sizes and a place for your own CSS.
4. Optional: turn on form detection in Netlify and add an email notification for the form named `article`. The editor then gets an email for each article that is sent.

If the password has become known to somebody else, change it, deploy again, and delete the older deploys in Netlify. Each of them stays reachable at an address of its own, with the password it was made with.

### Where things are kept

Articles, newsletters and photos are stored in [Netlify Blobs](https://docs.netlify.com/blobs/overview/) by the functions in `netlify/functions`. Deploy previews have a store of their own, so they never touch the real articles.

Blobs has no backup. "Save a copy of everything" in Settings puts all of it into one file, which any browser can open. Earlier versions of an article and photos that were taken out are not in that file. "Bring back from a saved copy" returns whatever is in such a file but no longer on the site, and changes nothing else.

Photos in a sent newsletter are loaded from this site. Do not delete the site or its storage while old newsletters should still show them. A photo that was deleted can still be shown for up to a week, and for up to a year in a browser that has shown it before.

Anyone who has the address of an article can change that article. The addresses are long and random, and only the writer and the editor see them.

## Development

No build step. The browser code uses three libraries, kept in `js/vendor`: [DOMPurify](https://github.com/cure53/DOMPurify), [Mammoth](https://github.com/mwilliamson/mammoth.js) and [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator).

With [Node.js](https://nodejs.org/) 22.12 or newer:

```bash
npm install
npm start
```

This serves the whole site at `http://localhost:3000`, and only on this computer. These environment variables change how:

| Variable | Without it | What it is for |
| --- | --- | --- |
| `EDITOR_PASSWORD` | `practice` | The password of the editor's page |
| `PORT` | `3000` | Another address on this computer |
| `HOST` | `localhost` | `0.0.0.0` lets a phone on the same network open the site too |
| `DATA_DIR` | `.data` | The folder for articles, newsletters and photos |

### Tests

```bash
npx playwright install chromium
npm test
```

Runs [Playwright](https://playwright.dev/) end-to-end tests against a local server of their own. The first line is only needed once.

## Deployment

Hosted on Netlify as static files and three small functions. Deploys automatically on push to `main`.
