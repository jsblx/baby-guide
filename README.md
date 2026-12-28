# Baby development app

A mobile-first web app that helps a parent follow a baby's development.

## Run it

Python only, nothing to install (tested on Python 3.13).

    python3 -m app

Open http://127.0.0.1:8000. Options: `--port`, `--data-dir`, `--host`.

By default only this computer can reach it. `--host 0.0.0.0` lets a phone on
the same network open `http://<computer's address>:8000`. There is **no login**
and no encryption: anyone on that network can then see and change the data, so
use it only on a network you trust.

Tests: `python3 -m unittest discover -s tests`

## Phone preview

With `PREVIEW=1` in the environment, `python3 -m app` runs a preview with a
made-up baby, memories and ticks. It never opens your own data, and options such
as `--host` and `--data-dir` are ignored. It needs:

| Variable | Meaning |
|---|---|
| `PORT` | The port to listen on, on 127.0.0.1 only. |
| `HOME` | An empty folder. The database goes in `preview-data/` under it. |
| `PREVIEW_CODE` | The code to type before anything is shown. Without it the preview does not start. |

Open it on localhost or through a Tailscale address (a `*.ts.net` name or a
Tailscale IP address) that forwards to the port and passes the Host on. Every
other Host is refused. A restart asks for the code again.

Every start makes the database anew: a made-up baby born about six months before
that day, with made-up data dated to match. Whatever was entered or changed in
the preview before is gone. Fetched content is kept.

At every start the preview also runs the updater of the
[health sources](#information-from-health-sources) by itself, into
`preview-data/content/`. This takes about two minutes. The app answers
meanwhile, shows each source as soon as it is fetched, and the main screens
reload by themselves until it is done. If a source cannot be fetched, the
screens name it and the app keeps running; restart the preview to try again.

Without `PREVIEW=1` nothing is deleted or fetched by itself.

## Rename it

Change `APP_NAME`, the working name, in `app/config.py` and restart. Every page
reads it from there.

## Where data lives

In `data/app.db` next to the `app/` folder, or in the folder given by
`--data-dir` or `APP_DATA_DIR`. That file holds the baby profile, the ticked
milestones with their dates, and the memories. Git ignores `data/`. The
repository is public: never commit personal data, and keep any other data folder
outside it. To back up, stop the app and copy the folder.

## Information from health sources

    python3 -m app.update

fetches activities, milestones, video links and development overviews, then
restart the app. Run it again to refresh everything. Use `--data-dir` or
`APP_DATA_DIR` if the app does. It takes about two minutes, because it pauses
between pages. The app ships no text of its own about children: until this has
run, the screens say so.

| Source | What is used | Terms |
|---|---|---|
| NHS website (England) | Play, talking and activity pages under `/baby/babys-development/play-and-learning/`, and links to the videos on them | Open Government Licence, under the [NHS terms](https://www.nhs.uk/our-policies/terms-and-conditions/). Section 3.6 asks for the words "Information from the NHS website, as at DDMMYY" and the licence statement; the app shows both, and that the site is written for England. No logos, pictures or videos are copied. |
| MedlinePlus | The two topic summaries on infant and toddler development | [Public domain](https://medlineplus.gov/about/using/usingcontent/), credited. Not the encyclopedia, pictures or videos. |
| HSE (Ireland) | Milestones by age, activities and links to their videos | Its [disclaimer](https://www2.hse.ie/disclaimer/) neither allows nor forbids reuse, and no other terms were found. Kept in local data only. |

Links only, nothing fetched (`app/content_data/links.json`, which gives the
reason for each): CDC (United States; it refused automated access with HTTP 403
on 2026-12-28), WHO, UNICEF, Zero to Three, HealthyChildren.org, Canadian
Paediatric Society and NHS Best Start in Life. They have no date, because
nothing is fetched from them.

The result is `data/content/official.json`. Every item carries its source name,
page address and fetch date. **Do not commit it**: the repository is public.

A source fails if a page of it fails, comes back incomplete, has a malformed link
or redirect, or no longer has a section we use. That source then keeps what it
gave last time, the others are refreshed, and the command says what failed and
ends with an error. A site that refuses automated access is reported and left
alone; do not work around it.

Refresh at least weekly; every item shows the day it was fetched.

### When a page changes

Only sections chosen in `app/update/sources.py` are used, so a warning is never
shown as something to do just because it is on the page. NHS sections are listed
by their headings, because the NHS licence allows that. Every other section is
listed by a code (a fingerprint of its name) with a short label of our own, so
that no wording of the source is published. Activity titles are read from the
page when you run the command. When a page has a section nobody has looked at
yet, the command does not use it and prints:

    New on <page address>, not used: <section>. Add it to app/update/sources.py as "<code>".

Read that section on the page. Then add `Pick("<label>", "<code>")` to the
page's entry. Label it like the others (`talking, 0-12 months, part 10`, or
`aside 2` under `leave`), never with the page's words; a test checks this.

- `take` if it tells a parent what to do. If it is for other ages than the page,
  write `Pick("<label>", "<code>", (from, to))`, in months.
- `leave` if not, for example warning signs. This also covers everything below
  it, unless a section below it is in `take`.

For an NHS page the command prints the entry to add, for example
`NhsPick("<heading>")`, with `video=True` for a video. In `take` it also needs
its ages in months, and `says`, which heading states the age (0 the section's
own, 1 the one above; leave it out if the page gives none). Capitals, spaces and
the kind of quote or dash do not matter; the words must match exactly, once.

A `>` in a printed name separates a heading from the ones above it. If the
command says that a section is missing, the page renamed or moved it: it lists
the sections it does not know, with their codes, so you can put the new code in
`take`.

On the HSE milestone pages, a renamed area heading is added to `_HSE_AREAS` with
the code printed for it. A new way of introducing milestones stops the command,
which prints the code to add to `intros`. A new form of the age heading goes in
`_HSE_AGE_HEADINGS`; get its code with the number written as `#`:

    python3 -c 'from app.update.readers import fingerprint as f; print(f("<heading>"))'

`tests/fixtures/hse_codes.json` records every HSE code, and a test names any
that is no longer in `sources.py`. When you drop a code on purpose, remove it
from both files.

To add or change a source, edit `app/update/sources.py`. A page with a new
layout also needs a reader in `app/update/readers.py`.

### When something is left out

CDC is not listed in `app/update/sources.py`: it is a link only. Its reader,
`CdcChecklist`, was written without sight of CDC's pages; check it against them
before listing CDC.

That reader reads every block under a milestone heading. One that is not clearly
about milestones is not saved, and the command prints it:

    Left out on <page address>, under <section>, not saved: <text>

Read it on the page. Nothing needs doing unless it was a milestone, in which
case `app/update/readers.py` has to learn that wording.

Asides, menus and pictures with their captions under a CDC milestone heading are
not saved either, and are printed the same way. This includes those under a
smaller heading or in an expander below it (unless that section is listed under
`leave`), and those inside a paragraph or a list entry.

## Add to it

- A screen: a package in `app/screens/`; see `app/screens/__init__.py`.
- A table: a numbered SQL file in the feature's `migrations/` folder; see
  `app/db.py`. Migrations run when the app starts.
- Content: a JSON file in `app/content_data/`; see
  [the content format](docs/content-format.md).

## The new version (`web/`)

The app is being rebuilt in `web/` with TypeScript, React, React Router, Hono and
SQLite. It has the frame, the Now, Milestones, Memories and Ideas screens, the
settings with the baby profile, the preview, and the updater of the information
from health sources. Both apps can use the same data folder, and ticks made in
one show in the other.

### Run it

It needs Node 24.15 or newer. One command installs, builds and starts it:

    node web/scripts/start.ts

Open http://127.0.0.1:8020. Options: `--port` and `--data-dir`. It listens on
this computer only.

### Where data lives

In `web/data/app.db`, or in the folder given by `--data-dir` or `APP_DATA_DIR`.
Git ignores `web/data/`. To use what was entered in the Python app, open its
folder:

    node web/scripts/start.ts --data-dir data

Both apps then use the same file. Nothing is copied or converted. Make a copy of
the folder first if you want a backup.

Photos of memories are kept in the same file, exactly as they were added,
including any place and time the camera stored in them. JPEG, PNG and WebP
pictures work, up to 18 MB together in one save. The Python app does not show
them, but deletes them along with their memory.

### Information from health sources

    node web/scripts/update.ts

does what `python3 -m app.update` does, with the same sources, rules and
messages; then restart the app. Start the app once before, because that installs
what it needs. Use `--data-dir` or `APP_DATA_DIR` if the app does. It takes about
two minutes, because it pauses between pages.

The result is `content/official.json` in the data folder, in the same format and
with the same ids as from the Python app, so either app can use it. **Do not
commit it**: the repository is public. The Python updater can fill this version's
folder too: run `python3 -m app.update --data-dir web/data`, then start this
version again.

When a page changes, "[When a page changes](#when-a-page-changes)" above applies,
with these differences:

- The list of sources is `web/update/sources.ts`. An entry is
  `{ label: '<label>', code: '<code>' }`, with `ages: [from, to]` if they are not
  the page's. An NHS entry is `{ heading: '<heading>' }`, with `video: true` for
  a video. The HSE lists have no leading `_` in their names.
- The readers are in `web/update/readers/`, one file for each source.
- The codes are recorded in `web/tests/fixtures/hse-codes.json`.
- To make a code by hand, in `web/`:
  `node -e 'import("./update/readers/sections.ts").then((m) => console.log(m.fingerprint("<words>")))'`

As long as both updaters are there, a test compares their lists. Change both.

### Phone preview

With `PREVIEW=1`, `PORT`, `HOME` and `PREVIEW_CODE` set, the same command starts
a preview with made-up data, under the rules of "[Phone preview](#phone-preview)"
above, except that it fetches nothing by itself.

### Rename it

Change `APP_NAME` in `web/shared/config.ts` and start it again.

### Work on it

In `web/`, with pnpm: `pnpm dev`, `pnpm check` (lint, types and unit tests, which
also need `python3`) and `pnpm test:e2e` (in a browser with a phone's size; once
before: `pnpm exec playwright install chromium`).

- A screen is a folder in `web/app/screens/`; see `web/server/screens.ts`. No
  shared file changes.
- A table is a numbered SQL file; see `web/server/database.ts`.
- Content is a JSON file in `web/content/`; see `web/server/content.ts`.
- Never commit what builds and test runs make (`build/`, `.react-router/`,
  `test-results/`). Git ignores it, and `tests/test_generated_files.py` fails if
  it is added anyway.
