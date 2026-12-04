# Cult to Canon

A separate space for a paragraph or two on things consumed: films, television, books,
games. See `docs/what-the-site-is_261127.md`.

| Where | What it is |
|---|---|
| `/` | The public site. Browse, Read, Marginalia. |
| `/admin` | The same window with a cursor in it. Behind a passkey. |
| `src/content/posts/` | The entries. One folder each, text in `post.md`. |

## Run it

```sh
npm install
npm run dev          # http://localhost:8080  (public)  and  /admin.html  (admin)
npm test             # the versioning rules and the footnote parser
npm run build        # production build to dist/
```

In `npm run dev` the passkey gate is skipped and saving writes straight to the files
in this folder. `npm run dev:netlify` (port 8888) runs the gate and the functions too.

## Write

1. Open the admin. Press `n`.
2. Type a title, press Enter, type.
3. Pick a medium if there is one. Leave it as a draft or switch it to public.
4. Save (`Ctrl/Cmd+S`, `:w`, or the button).

That is all there is to decide. What is typed is also kept in the browser as it is
typed, so a closed tab loses nothing; it reaches the repository when saved.

| Key | Does |
|---|---|
| `b` `r` `m` | focus Browse / Read / Marginalia |
| `j` `k` `Enter` | move in Browse, open |
| `n` | new entry |
| `i` | edit the open entry, in place |
| `Esc` | done editing; close a diff |
| `Ctrl/Cmd+S` or `:w` | save |
| `:q` `:new` `:e <id or slug>` | close, new, open |
| `:era <n>` | start a new era (see below) |
| `?` | all keys |

The public site uses the same keys minus the ones that write.

## What an entry is

```yaml
---
id: ENT-2026-007          # minted on first save, never changes
version: 1.0.0            # moves by itself
slug: the-title           # from the title on first save, never changes
title: The Title
created: 2026-11-27
medium: film              # film | tv | book | game | other — optional
visibility: public        # draft | public
---

The text.
```

Optional, under "more" in the admin: `subjects`, `links`, `series`, `epigraph`, and
`history: public`. Footnotes (`[^1]`), citations (`[@key]`) and images still work in
the text; the editor has buttons for the first two and takes pasted or dropped images.

To hide a spoiler, select the text in the editor and press `spoiler`; it is kept as
`||the text||`. Readers see a black bar until they choose "show spoilers" (or press
`s`); the choice resets with each entry. In the admin a spoiler is only tinted.

To add a medium, add a word to `MEDIUM` in `src/lib/vocabularies.js`.

## Versions

**Entries.** Nobody is asked. The rules live in `src/admin/lib/save.js` and are
tested in `test/save.test.js`:

| When | What happens |
|---|---|
| First save | `1.0.0` |
| A draft is edited | nothing — drafts are not versioned |
| A public entry's text changes, under a tenth of its words | patch: `1.0.0` → `1.0.1` |
| …more than that | minor: `1.0.1` → `1.1.0` |
| "next save is a major revision" is ticked (under "more") | major: `1.1.0` → `2.0.0` |
| A second edit on the same day | folds into the day: no new version |
| Only the medium, title or other details change | nothing |

Each time a version moves, the previous text is added to
`src/content/history/<id>.json`.

**History is private.** The history files are not built into the public site. The
admin fetches one entry's history at a time through `/api/history`, behind the
passkey, and shows the diffs in Read. To let readers see an entry's history, switch
"to readers" to `shown` in that entry's Marginalia; only then is it included in the
build. (The repository itself is public on GitHub, so the files can be read there
either way.)

**The site.** The number in the topbar is `era.count`.

- `era` is set by hand, in `src/content/site.json` or with `:era <n>` in the admin.
  It marks a change in what the site is.
- `count` is the number of public entries written since the era began.

Era 2 began on 2026-11-27, so the site read `v2.0` that day.

## Deploy

Netlify builds `npm run build` to `dist/` on every push to `main`. A save in the
production admin is a commit to `main`, so it triggers a build.

| Variable | Purpose |
|---|---|
| `SESSION_SECRET` | signs the passkey session cookie (`openssl rand -base64 32`) |
| `SESSION_SECRET_PREVIOUS` | optional, accepted during a secret rotation |
| `ALLOW_REGISTRATION` | `true` only while registering a new passkey |
| `GITHUB_TOKEN` | fine-grained token, Contents read/write on this repo only |
| `GITHUB_OWNER`, `GITHUB_REPO` | `bayfujimoto`, `culttocanon` |
| `GITHUB_BRANCH` | optional, defaults to `main` |

The passkey gate is described in `docs/admin-gate_260517.md`.

## Where things are

```
index.html, admin.html, gate.html   the three pages
src/
  content/posts/<id>-<slug>/        post.md and images/
  content/history/<id>.json         earlier versions (private)
  content/site.json                 era and the day it began
  lib/                              loader, ids, history cache, site version, renderer, diff
  markdown/                         footnotes, citations, image syntax
  shell/                            the three-pane window both sites share
  public/                           the public site; its Browse and Marginalia are reused by the admin
  admin/
    main.js                         what is open, what is dirty, when to paint
    views/write.js                  Read pane: the entry, or the entry as fields
    views/marginalia.js             save, medium, draft/public, history, more
    lib/save.js                     the one action, and every versioning rule
    lib/local-draft.js              the in-browser safety copy
    plugin/github-write.js          dev stand-ins for the two functions
  gate/                             press-and-hold passkey page
netlify/functions/                  commit-all, history, passkey endpoints
build/                              image dithering; virtual:public-history
docs/                               what the site is; the gate; archive/
```

## Images in the text

```markdown
![alt text](images/figure-1.jpg)            dithered, click to reveal colour
![chart](images/chart.png){.no-dither}      plain image
![cover](images/cover.jpg){.no-reveal}      dithered only
![hero](images/hero.jpg){.full}             wider than the text column
```

Only the source image is committed; the dithered versions are made at build time.

## Commits

Saves from the admin write their own message: `ENT-2026-007 v1.0.1 [patch]`.
Commits that change the site itself follow this form:

```
[what was produced or changed]

Directed by: [what the human asked for, decided, or specified]
Produced by: AI (Claude)
Human decisions: [any notable choices, overrides, or departures]
```
