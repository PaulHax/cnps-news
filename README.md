# CNPS Marin Newsletter Builder

A client-side newsletter builder for the [CNPS Marin](https://www.cnps.org/marin) chapter. Paste articles from Word, email, or Google Docs, auto-clean the formatting, attach and resize images, arrange everything, and copy out clean HTML for Luminate (Blackbaud CMS).

**Live site:** [cnps-news.netlify.app](https://cnps-news.netlify.app)

## Features

- **Paste cleaning** — strips Word/Docs/email formatting, keeps only semantic HTML (bold, italic, links, lists)
- **Image handling** — drag-and-drop or file picker, auto-resize via Canvas API, per-image width/alignment/alt text controls
- **Live preview** — see the assembled newsletter as you edit
- **HTML output** — toggle to view raw HTML, copy articles-only or full newsletter to clipboard
- **Editable CSS** — customize newsletter styles directly in the editor
- **Multiple newsletters** — save, load, switch, and delete newsletters by name
- **Persistence** — auto-saves to localStorage (text) and IndexedDB (images)
- **Drag-and-drop reorder** — rearrange articles with native HTML5 drag-and-drop

## Writing and editing together

Two more pages let several people make a newsletter:

- **`/article`** is for writers. They need no account or password. An article is saved as it is written, can have photos with captions, and goes to the editor when it is sent. The writer can keep changing it until the newsletter goes out.
- **`/newsletter`** is for the editor, behind one password. It shows what has been sent, puts approved articles in order, points out likely mistakes such as a weekday that does not fit its date, and copies the finished newsletter for Luminate. The newsletter contains only what the editor approved. Later changes by a writer wait until the editor has looked at them.
- **`/instructions`** is a one page sheet for writers, meant to be printed.

The original builder at `/` works on its own and keeps its newsletters in the browser. `/newsletter` can bring those over.

### Setting it up

1. In Netlify, add an environment variable `EDITOR_PASSWORD` with a long password, then deploy again. Changing it later signs every editor out.
2. Open `/newsletter`, go to Settings, and fill in whom writers can ask for help.
3. Optional: turn on form detection in Netlify and add an email notification for the form named `article`. The editor then gets an email for each article that is sent.

### Where things are kept

Articles, newsletters and photos are stored in [Netlify Blobs](https://docs.netlify.com/blobs/overview/) by the functions in `netlify/functions`. Deploy previews have a store of their own, so they never touch the real articles. Blobs has no backup, so use "Save a copy of everything" in Settings now and then.

Photos in a sent newsletter are loaded from this site. Do not delete the site or its storage while old newsletters should still show them. On Netlify's free plan, all sites of an account stop until the next month when its allowance runs out.

Anyone who has the address of an article can change that article. The addresses are long and random, and only the writer and the editor see them.

## Development

No build step. The browser code uses three libraries, kept in `js/vendor`: [DOMPurify](https://github.com/cure53/DOMPurify), [Mammoth](https://github.com/mwilliamson/mammoth.js) and [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator).

```bash
npm install
npm start
```

This serves the whole site at `http://localhost:3000`, with articles stored in `.data`. The editor's password there is `practice`, or the value of `EDITOR_PASSWORD`.

### Tests

```bash
npm test
```

Runs [Playwright](https://playwright.dev/) end-to-end tests against a local server.

## Deployment

Hosted on Netlify as static files and three small functions. Deploys automatically on push to `main`.
