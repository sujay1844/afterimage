# How it works

This follows one click from the visitor's browser to your screen. Each part names the file to read next to it.

```
 visitor's page                      server                               dashboard
┌──────────────┐  gzip batches  ┌───────────────────────────┐        ┌─────────────────┐
│ recorder     │ ─────────────▶ │ journal ─▶ virtual page   │ blocks │ player          │
│ snapshot     │                │            │  checkpoints │ ─────▶ │  virtual page   │
│ + changes    │ ◀───────────── │            │  text index  │        │  sandboxed frame│
└──────────────┘   "watched?"   │            ▼  insights    │ ◀───── │  search, steps  │
                                │ encrypted blocks, SQLite  │  seek  └─────────────────┘
                                └───────────────────────────┘
```

A replay is not a video. The recorder sends the page's DOM once, then every change to it. The player builds the page again and repeats the changes. A 20-second visit to the demo shop takes about 30 KB, and because it is data, a server can read it.

## 1. A page becomes JSON

`src/recorder/serialize.ts`, `src/replayer/rebuild.ts`

Every node gets a number, and later events refer to nodes only by that number. `src/shared/mirror.ts` keeps the two-way list.

Copying `outerHTML` would lose a lot:

- What you typed, ticked or selected is in DOM properties. The HTML still shows the starting values.
- CSS rules added from JavaScript appear nowhere in the HTML. Neither do shadow roots, documents inside iframes, scroll positions, or whether a dialog is modal.
- Linked stylesheets change with the next deploy, so the recorder copies their text.

Chrome has a trap here. Ask it for the text of `border: 1px solid var(--c); border-bottom: 0` and it answers with blank values. GitHub lost 85 rules to this. The recorder looks for the blanks and downloads the original file when it finds them.

## 2. Changes, by their result

`src/recorder/mutations.ts`, `src/replayer/apply.ts`

`MutationObserver` calls you after a batch of changes is over. Its records say "a node was added here", but by then the node may have moved, changed, or gone. Replaying the records one by one goes wrong in dozens of small ways.

So the recorder uses them only to learn which nodes were touched. Where each one ended up, it asks the DOM. A node the player already knows is sent as a number, which is why sorting 1,000 rows costs 9 KB here and 80 KB in rrweb.

Applying a batch has one rule about order. Detach everything that moved, then insert, last sibling first. Then a node can never end up inside itself, and its next sibling is always in place already.

Some changes never reach an observer: `input.value = 'x'`, `sheet.insertRule()`, `attachShadow()`. For those, `src/recorder/hooks.ts` wraps the browser's own functions, and puts them back when recording stops.

## 3. Private things stay in the browser

`src/recorder/privacy.ts`

Masking happens before anything is sent. The server cannot leak what it never got.

- Everything typed becomes dots of the same length, unless a field has `data-replay-unmask`.
- Passwords, card numbers and one-time codes are always eight dots, so not even their length leaks. No setting turns that off.
- `data-replay-mask` hides all text inside an element. `data-replay-block` replaces it with an empty box.
- Everything inside editable text is hidden, including links, pictures and comments that were pasted in.
- Parts of web addresses are removed when their name or content looks private, such as `?token=` or an email address. That covers links too, but not the addresses of images, which the replay needs.
- Of the keyboard, only Enter, Escape, Tab and the arrows are recorded.

## 4. Delivery, exactly once

`src/recorder/transport.ts`, `src/server/ingest/`

The recorder numbers its batches and repeats each one until the server confirms it. The server ignores numbers it has seen, and holds back a batch that arrives before the one it follows. Together that makes "sent at least once" into "counted once".

The server confirms a batch only after writing it to a journal and calling `fsync`. Work happens afterwards, in memory. Every five seconds it stores the open sessions, 25 at a time so that it can answer requests in between, and deletes the journal files it no longer needs. After a crash it reads the journal again, and because every session remembers its last stored batch, nothing counts twice. If a session cannot be read at that moment, its batches stay in the journal and are tried again with every save. One test kills the process with `kill -9` three times while batches are coming in, then checks that every confirmed event is there.

A recording that makes no sense, say a page nested 20,000 levels deep, is given up on its own. The other sessions in the same group are stored as usual.

## 5. A page without a browser

`src/engine/page.ts`

`VirtualPage` applies the same events as the browser does, to plain objects. It has no layout, no styles and no pixels. It only knows which nodes exist and what is in them.

Most of what is interesting here comes from that one class:

- **Checkpoints.** The server follows each session with a `VirtualPage`. Every 30 seconds, or every 512 KB, it writes the whole page down, unless too little has changed to be worth it. rrweb can do this too, but in the visitor's browser and over their connection. Here the visitor pays nothing.
- **Search.** `src/engine/text.ts` notes when each piece of text appeared and disappeared. SQLite's full-text index does the rest. That is how "payment failed" leads you to the second it was on the page.
- **Frustration.** `src/engine/insights.ts` knows if a click hit a button and if anything happened within 1.5 seconds. Three quick clicks in one spot count as rage.
- **Problems.** `src/server/problems.ts` puts the same failure of different visitors together, ignoring the ids and numbers in its text. A failure within two seconds of a worse one counts as its symptom, so an error is not listed a second time as a click that did nothing.
- **Tests.** `src/engine/locator.ts` works out what a screen reader would call the element, and checks that nothing else on the page has that name. Playwright has its own idea of names, so 26 awkward cases are tested against Playwright itself.

It is only useful if it always agrees with a real browser. So the tests edit pages at random, replay the events in both, and compare every node.

## 6. Seeking

`src/player/player.ts`, `src/player/stage.ts`

To show minute nine, the player finds the last checkpoint before it, downloads that and the few blocks after it, and applies those events to a `VirtualPage`. Only the result goes into the DOM. It builds the page in a hidden frame and swaps the frames once it is ready, so you see no flicker.

The picture above the timeline works the same way. It is a second, smaller stage, and it shares its downloads with the player. While you move the mouse it draws one picture at a time and skips the moments you passed in between.

The mouse needs a trick. Positions are sampled every 50 ms but sent every 500 ms, so the player reads half a second ahead to know where the cursor is now.

Hover styles need another. A replay cannot make `:hover` true, so the rebuilt CSS says `:is(:hover, [data-replay-hover])`, and the player sets that attribute on whatever is under the recorded cursor. Focus works the same way.

## 7. Recordings are hostile

Anyone can send the server anything, so a recording may be an attack on the person who watches it.

- The replayed page is in an iframe that may not run scripts. That is the real boundary.
- The dashboard's content security policy also covers the frame, so a hole in one still leaves the other.
- The rebuilder removes event handlers, script types and frame addresses anyway.
- `src/server/ingest/validate.ts` checks the shape of every event before anything uses it.

## 8. Storage and deletion

`src/server/storage/`

Blocks are compressed with zstd, then encrypted with AES-256-GCM under a key that belongs to one session. A block's number is part of what gets authenticated, so nobody can swap two blocks around.

Blocks of many sessions share one file, because storage like S3 charges per file. Deleting one session from the middle of a file is hard. Destroying its key is easy, and turns its blocks into noise in every copy of the file. A backup of the database is the exception. It still has the key, so old backups need an end date.

The search index holds readable text. Visitors mostly see the same words, so each text is stored once and shared, which made the database three times smaller in a load test with 300 sessions. Deleting a session also deletes the texts that nobody else saw, and SQLite overwrites the freed space.
