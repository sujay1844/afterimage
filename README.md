# Afterimage

Session replay, written from scratch to find out how tools like PostHog and rrweb work. It records what happens on a web page, plays it back, and lets you search what every visitor saw.

https://github.com/user-attachments/assets/7643a6fc-9e20-454f-9367-8a8cb8fa0b37

The video follows a broken checkout from the customer's screen to a test that catches the bug, and the fix that makes it pass.

## Try it

You need Node 26, pnpm and Google Chrome.

```bash
pnpm install
```

```bash
pnpm start
```

In a second terminal, send six simulated customers through the demo shop:

```bash
pnpm visitors
```

Then open [localhost:4600](http://localhost:4600). Better still, visit [the shop](http://localhost:4600/shop/) yourself and follow "Watch your own replay" at the bottom.

The shop has [three bugs on purpose](src/shop/bugs.ts). Add `?fixed` to its address to turn them off.

## What it does

![A session in the player, with its timeline and the story of what the visitor did](docs/session.webp)

- **Replays pages, not videos.** Shadow DOM, iframes, constructed stylesheets, dialogs, hover and focus included.
- **Searches what was on the page.** Look for "payment failed" and jump to the second someone saw it.
- **Turns a visit into a Playwright test.** It repeats what the visitor did up to the first error. It fails while the bug is there and passes once it is fixed.
- **Points at trouble.** The Problems page lists each failure once, with everyone who ran into it and a link to the moment it happened to them. It covers errors, failed requests, rage clicks and clicks that did nothing.
- **Previews any moment.** Move the mouse along the timeline to see the page as it was then.
- **Shows visits live,** about a second behind.
- **Masks what people type** before it leaves their browser.
- **Forgets for good.** Every session has its own encryption key, and deleting the session destroys the key. Backups you made of the database still have it.

[How it works](docs/how-it-works.md) walks through all of it.

## Against rrweb

rrweb is the library behind PostHog's replay, and it does more than this project: canvas, video, more browsers, years of odd websites. These numbers cover only what both can do.

| | This project | rrweb 2.4.2 |
|---|---:|---:|
| Recorder, gzipped | 7.8 KB | 57.8 KB |
| First snapshot of 9,000 nodes | 16 ms | 21 ms |
| Add 1,000 rows | 15 ms | 22 ms |
| Shuffle 1,000 rows | 5.0 ms, 9.2 KB sent | 30 ms, 80.3 KB sent |
| Change 3,000 texts | 5.1 ms | **3.7 ms** |
| Toggle 1,000 classes, twice | 3.0 ms | **1.6 ms** |
| Typical jump in a ten-minute session | 21 ms | 42 ms |

rrweb wins when a page makes many tiny changes.

The rest, and how it was measured, is in [bench/results.md](bench/results.md).

## Use it on a site

```html
<script src="http://localhost:4600/recorder/recorder.js"></script>
<script>
  Replay.start({ server: 'http://localhost:4600', writeKey: 'demo' }).identify('mira')
</script>
```

| Setting | Default | |
|---|---|---|
| `PORT`, `HOST` | `4600`, `127.0.0.1` | Where the server listens |
| `DATA_DIR` | `data` | Recordings and database |
| `MASTER_KEY` | created in `DATA_DIR` | 32 bytes as base64. Protects the session keys |
| `WRITE_KEY` | `demo` | Identifies the site that sends recordings |
| `ALLOWED_HOSTS` | | More host names for the dashboard, separated by commas. Needs `ADMIN_PASSWORD` |
| `ADMIN_PASSWORD` | | Turns on the public demo, described below |
| `ADDRESS_HEADER` | | Where your proxy puts the visitor's address, such as `x-real-ip` |

By default the dashboard has no login, and answers only on this computer.

## Put it online

With an `ADMIN_PASSWORD`, anyone may visit. They see the sample visits and their own, nobody else's. You see everything after signing in at `/login`, with any user name. Uploads are limited, and visits are deleted after a week.

The [Dockerfile](Dockerfile) runs anywhere. These steps put it on [Railway](https://railway.com), always on and with a disk for the recordings.

```bash
railway init --name afterimage
```

```bash
railway add --service afterimage
```

Give it one replica in the region closest to you:

```bash
railway scale
```

```bash
railway volume add --mount-path /data
```

```bash
railway domain --port 8080
```

Keep the single quotes, so that Railway fills in the domain and not your shell:

```bash
railway variable set PORT=8080 ADDRESS_HEADER=x-real-ip 'ALLOWED_HOSTS=${{RAILWAY_PUBLIC_DOMAIN}},healthcheck.railway.app' RAILWAY_DEPLOYMENT_DRAINING_SECONDS=10 MASTER_KEY=$(openssl rand -base64 32) ADMIN_PASSWORD=your-password
```

```bash
railway up
```

Then make the samples:

```bash
ADMIN_PASSWORD=your-password pnpm visitors https://your-domain.up.railway.app
```

## Tests

```bash
pnpm test
```

It runs three groups in headless Chrome and Node. Browser tests cover recording, replaying and the player. Server tests cover the pipeline, including a process killed in the middle of writing. End-to-end tests drive the real thing, and one of them runs an exported Playwright test against a broken and a repaired page.

## Known limits

- Images and fonts load from the original site. If it is gone, so are they. Icons and fonts that need the other site's permission stay blank, which you can see on MDN.
- Canvas, video and WebGL are not recorded.
- Frames and stylesheets from another origin stay out of reach, unless the stylesheet allows CORS.
- Private values are removed from links, but not from the addresses of images and other files, because the replay needs those to load them.
- Not noticed: `adoptedStyleSheets.push()`, edits to a single rule's `style`, relative addresses in `srcset`.
- Search sees text in the page even if a stylesheet hides it.
- Exported tests accept every `confirm()`, upload a made-up file, and leave out dragging and the browser's forward button.
- One server process. Open sessions are kept in memory, so a second process would need to share the work by session.
- Tested in Chrome only.
