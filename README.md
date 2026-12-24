# Replay from scratch

A small session replay engine, written to understand how tools like PostHog and rrweb work. It records a page as a DOM snapshot plus a log of changes, then plays the log back.

## Run it

Needs Node, pnpm and Google Chrome.

```bash
pnpm install
pnpm dev          # playground: use the page on the left, the copy on the right follows
pnpm test:watch   # tests, in headless Chrome
pnpm typecheck
```

## Roadmap

- [x] 1. Snapshot a page to JSON and rebuild it
- [x] 2. Record incremental changes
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

## Step 2: incremental changes

- `src/record.ts` watches the page and emits a snapshot followed by events.
- `src/mutations.ts` reduces a batch of DOM changes to its net effect.
- `src/apply.ts` applies events to the replayed page.

The main ideas:

- **Net effect, not history.** `MutationObserver` reports after the DOM has reached its final state. So the records only say which nodes were touched, and the current DOM says where they ended up.
- **Moves are cheap.** A moved node is sent as an id. Only new nodes are sent in full.
- **Order matters.** All touched nodes are detached first, then inserted last sibling first, so each node's next sibling is already in place.
- **Hooks where the browser is silent.** Setting `input.value` or calling `insertRule` from JavaScript fires no event, so the recorder wraps them and restores them when it stops.
- **Chrome loses some CSS.** It prints `border: 1px solid var(--c); border-bottom: 0` with blank values. The recorder detects this in linked stylesheets and fetches the original file.

Random edits test this: after every batch, the replayed node tree has to equal the live one.

### Not covered yet

- Shadow DOM and `adoptedStyleSheets`. Sites built on web components, such as MDN, replay incorrectly.
- Stylesheets from another origin without CORS stay as links.
- `srcset` with relative URLs, nested iframes, canvas, focus and hover.
- Rules inserted inside `@media` or `@layer`, edits to a rule's `style`, and lost shorthands in `<style>` elements changed by JavaScript.
- Late images can shift the replay's scroll position. The player has to handle this in step 3.
- Images and fonts still load from the original site, and CORS can block fonts and CSS masks.
- `modulepreload` links make the replay download scripts that it never runs.
- Input masking. Until step 4, recordings contain everything typed, including passwords.
