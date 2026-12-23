# Replay from scratch

A small session replay engine, written to understand how tools like PostHog and rrweb work. It records a page as a DOM snapshot plus a log of changes, then plays the log back.

## Run it

Needs Node, pnpm and Google Chrome.

```bash
pnpm install
pnpm dev          # playground: live page on the left, rebuilt page on the right
pnpm test:watch   # tests, in headless Chrome
pnpm typecheck
```

## Roadmap

- [ ] 1. Snapshot a page to JSON and rebuild it
- [ ] 2. Record incremental changes
- [ ] 3. Player with pause, speed and seek
- [ ] 4. Mask private input before it leaves the browser
- [ ] 5. Upload, store and serve sessions
- [ ] 6. Fast seeking in long sessions

## Step 1: snapshot and rebuild

Fill in the stubs in this order:

1. `src/mirror.ts` links DOM nodes to ids. Later steps refer to nodes only by id.
2. `src/snapshot.ts` turns a document into the tree in `src/types.ts`.
3. `src/rebuild.ts` turns that tree back into a document.

The types are a starting point. Some tests need more information than they hold, so extend them when you get there.

### Hints

Try each test before opening its hint.

<details><summary><code>instanceof Element</code> is false for something that is clearly an element</summary>

Each iframe has its own copy of the DOM classes, and the tests record a page inside an iframe. Check `nodeType` or `localName` instead.
</details>

<details><summary>Typed text or checkboxes are missing</summary>

Attributes hold the initial value. Properties hold the current one.
</details>

<details><summary>SVG is in the tree but draws nothing</summary>

`createElement` always makes HTML elements. Look at `namespaceURI`.
</details>

<details><summary>The page mode is wrong even though the doctype is there</summary>

The browser picks the mode while parsing, so appending a doctype node is too late. Look at `document.write`.
</details>

<details><summary>Rules added with <code>insertRule</code> are missing</summary>

They exist only in `style.sheet.cssRules`. The style element's text never changes.
</details>

### Not covered yet

`srcset`, `url()` inside CSS, external stylesheets, shadow DOM, nested iframes, canvas and scroll position.
