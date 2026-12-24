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

- [x] 1. Snapshot a page to JSON and rebuild it
- [ ] 2. Record incremental changes
- [ ] 3. Player with pause, speed and seek
- [ ] 4. Mask private input before it leaves the browser
- [ ] 5. Upload, store and serve sessions
- [ ] 6. Fast seeking in long sessions

## Step 1: snapshot and rebuild

- `src/mirror.ts` links DOM nodes to ids. Later steps refer to nodes only by id.
- `src/snapshot.ts` turns a live document into the JSON tree described in `src/types.ts`.
- `src/rebuild.ts` turns that tree back into a document.

What makes it more than copying `outerHTML`:

- **Live state.** Typed text, checked boxes and selected options live in DOM properties, not attributes.
- **CSS.** Linked stylesheets are copied into the recording, so old recordings survive a redeploy. Rules added with `insertRule` are captured too.
- **URLs.** Relative URLs become absolute, because the replay lives at another address.
- **Page mode.** The doctype goes through the HTML parser, which is the only way to get quirks or standards mode.
- **Safety.** Scripts and event handlers are disarmed when rebuilding, because a recording is untrusted input. The real boundary is the player's iframe, sandboxed without `allow-scripts`.

### Not covered yet

- Shadow DOM and `adoptedStyleSheets`. Sites built on web components, such as MDN, replay incorrectly.
- Stylesheets from another origin without CORS stay as links.
- `srcset` with relative URLs, nested iframes, canvas and scroll position.
- Images and fonts still load from the original site, and CORS can block fonts and CSS masks.
- `modulepreload` links make the replay download scripts that it never runs.
- Input masking. Until step 4, recordings contain everything typed, including passwords.
