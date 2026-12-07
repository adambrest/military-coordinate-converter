# Toward 1.0

What 3.16 deliberately left undone, and why each piece matters in the field. None of
these is a defect; the app is correct without them. They are the difference between an
app that answers correctly and one that is usable at night, in gloves, with no signal.

Two shapes of use run through all of it, and they want different things from the same
app: sending a point to someone standing somewhere else, and planning a long route at a
desk to walk later.

## 1. Field mode

There is no dark theme. `:root` in `index.html` defines one palette — white ground,
near-black text — and there is no `prefers-color-scheme` anywhere. On a night march that
is a torch pointed at your own face.

Touch targets are already done: a `@media (pointer:coarse)` block puts every control at
44 px on a touch screen while the compact 34 px sizes stay under a mouse. What is left —
dark ground and larger readout type — belongs with it as one coherent piece rather than
three separate changes.

## 2. A per-point share

What actually crosses the gap between two people is a reference read aloud, typed into a
message, or a GPX. Copy gives you the digits while the grid name stays in a dropdown on
your own screen, and a grid reference without its grid is the oldest error in the book.

One line carrying grid, full reference and datum would remove a whole class of mistake.
It is small, and it is the highest-value item here.

## 3. Visible offline coverage

The service worker caches tiles as they are seen — 1,400 of them, shared across layers —
so your coverage is whatever you happened to pan over, and there is no way to tell what
you have before you lose signal.

[docs/offline-maps.md](offline-maps.md) already scopes the provider and storage side.
What is missing in the app is a readout of what is actually held and a deliberate "keep
this area".

## 4. Budgets shown before the wall, not at it

Every limit is announced at the moment you hit it: 20,000 points in the Point Picker,
2,000 in the converter table, 2,000 to send between tabs, 20 MB per GPX, 1,400 cached
tiles. Someone who has just plotted a four-day route finds out about the 2,000 limit when
*Convert to …* (formerly *Send to converter*) refuses.

Show the budget once a list gets large.

## 5. A first-run pass

Nothing currently explains what a reference area is, and it is the concept every
confusing message in the app depends on.

---

## 6. Shared projects

A project is a list of points that several people edit at once, each on their own device.
Today a list lives on one device, and passing it on means exporting a GPX or copying rows.

It has to be impossible to open one by accident:

- A project opens only from its own link, `...#p=<id>.<key>`. The plain address and the
  installed app always open the personal list.
- It is never reopened automatically. Coming back means using the link, or choosing it
  from a list of recent projects opened on purpose.
- The personal list is stored separately and is never overwritten by joining or leaving.
- A colored bar names the project and says anyone with the link can edit, for as long as
  it is open. "Share as project" copies the current points into a new one.

What syncs: each point's position, name and order, the Connect points switch, and the
project's name. Output format, grid settings, map layer and map view stay per person, so
everyone reads the same points in their own format. Edits merge per point; when two
people change the same point, the later change stands. Undo takes back only your own
last change.

How it would be built:

- The app is a static page on GitHub Pages, which cannot save anything, and a GitHub
  write token cannot be shipped in a public page. The server is the Cloudflare Worker
  that already follows map links, with a D1 database attached.
- The key is the part of the link after `#`, which a browser never sends to a server.
  The Worker stores and returns ciphertext only.
- Devices ask for changes every few seconds. Durable Objects can replace that with live
  updates later without changing the link or the encryption.
- Points need a stable ID each, which they do not have today, so edits can be matched
  across devices.

Still to decide: whether encrypted coordinates may leave the device at all, which they
never do today; whether edits made offline merge when signal returns or the project is
read-only until then; and when an idle project is deleted (30 days is the proposal, with
a Delete button for anyone holding the link).

Not in the first version: accounts, view-only links, permissions per person, edit
history and comments.

## Notes for whoever runs the tests

- `npm test` runs the unit tests and exits in about 20 seconds. It passes
  `--test-force-exit`, because `tests/converter.test.cjs` otherwise reports all its tests
  and then never exits (a jsdom teardown issue). `npm run test:all` adds every browser
  suite.
- The double-tap zoom loops in `tests/field-browser.cjs` and `tests/mobile-browser.cjs`
  use fixed waits around `touchscreen.tap`. The 380 ms case sat on the edge of the
  double-tap window and failed intermittently, so it was removed; 80 and 280 ms remain.
- Three refs under `.git/refs/codex/turn-diffs/checkpoints/` make `git for-each-ref` warn
  and `git log --all` fail outright. Nothing is wrong with them: their absolute paths are
  286 characters against Windows' 260-character limit, so git cannot stat them and reads
  them as null SHAs. `git fsck` says so directly — "Filename too long". They are Codex's
  turn-diff restore history, so deleting them costs the ability to roll back those turns.
  Turning long paths on fixes it without deleting anything, and is reversible with
  `git config --unset core.longpaths`:

  ```sh
  git config core.longpaths true
  ```
