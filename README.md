# Baby development app

A mobile-first web app that helps a parent follow a baby's development. It is in
`web/`: TypeScript, React, React Router, Hono and SQLite.

Run the commands below in the project's top folder, the one that holds this file
and `web/`. They need Node 24.15 or newer with its npm, and nothing else.

## Run it

One command installs what the app needs, builds it and starts it:

    node web/scripts/start.ts

Open http://127.0.0.1:8020. Options: `--port`, `--data-dir`, `--host`; `--help`
lists them.

By default only this computer can reach it. `--host 0.0.0.0` lets a phone on the
same network open `http://<computer's address>:8020`. There is **no login** and
no encryption: anyone on that network can then see and change the data, so use
it only on a network you trust.

## Development

Install the packages once, and again when `web/pnpm-lock.yaml` has changed:

    npm ci --prefix web/tools/pnpm --ignore-scripts
    node web/tools/pnpm/node_modules/pnpm/bin/pnpm.mjs --dir web install --frozen-lockfile --ignore-scripts

Then start the app so that it follows every change:

    node web/scripts/dev.ts

Open http://127.0.0.1:5183. Unless told otherwise, it listens on this computer
only and uses the same data as the normal start.

## Phone preview

    PREVIEW=1 PORT=8030 HOME="/full/path/of/an/empty/folder" PREVIEW_CODE="a-code-you-choose" node web/scripts/start.ts

Open http://127.0.0.1:8030 and type the code. At every start the preview fetches
the official health sources by itself and shows a made-up baby about six months
old.

| Variable | Meaning |
|---|---|
| `PORT` | The port to listen on, on 127.0.0.1 only. |
| `HOME` | An empty folder. The database goes in `preview-data/` under it. |
| `PREVIEW_CODE` | The code to type before anything is shown. Without it the preview does not start. |

The command installs and builds first. The preview never opens your own data, and
options such as `--host` and `--data-dir` are ignored.

Open it on localhost or through a Tailscale address (a `*.ts.net` name or a
Tailscale IP address) that forwards to the port and passes the Host on. Every
other Host is refused. A restart asks for the code again.

Every start makes the database anew, with made-up memories and ticks dated to
match the baby. Whatever was entered or changed in the preview before is gone.
Fetched content is kept, in `preview-data/content/`.

Fetching takes about two minutes. The app answers meanwhile and shows each source
as it arrives, without loading the page again, so what is typed in a form stays.
If a source cannot be fetched, the screens name it and the app keeps running;
restart the preview to try again.

Without `PREVIEW=1` nothing is deleted or fetched by itself.

## Rename it

Change `APP_NAME`, the working name, in `web/shared/config.ts` and start the app
again. Every page reads it from there.

## Where data lives

In `app.db` in the data folder. That folder is `web/data/`, wherever a command is
typed. The option `--data-dir`, or else the variable `APP_DATA_DIR`, names another
one. A relative folder counts from the folder in which you type the command. This
holds for `start.ts`, `dev.ts` and `update.ts` alike; only the phone preview keeps
its data elsewhere, as told above.

The file holds the baby profile, the ticked milestones with their dates, and the
memories with their photos. Git ignores `web/data/`. The repository is public:
never commit personal data, and keep any other data folder outside it. To back
up, stop the app and copy the folder.

Photos are kept exactly as they were added, including any place and time the
camera stored in them. JPEG, PNG and WebP pictures work, up to 18 MB together in
one save.

An earlier version of this app, written in Python, kept its data in `data/` in
the project's top folder. To use what was entered there, open that folder:

    node web/scripts/start.ts --data-dir data

Nothing is copied or converted. Copy the folder first if you want a backup. Git
ignores `data/` too.

## Information from health sources

    node web/scripts/update.ts

fetches activities, milestones, video links and development overviews; then
restart the app. Start the app once before, because that installs what it needs.
Run it again to refresh everything. If the app uses another data folder, name the
same one here (see [Where data lives](#where-data-lives)). It takes about two
minutes, because it pauses between pages. The app ships no text of its own about
children: until this has run, the screens say so.

| Source | What is used | Terms |
|---|---|---|
| NHS website (England) | Play, talking and activity pages under `/baby/babys-development/play-and-learning/`, and links to the videos on them | Open Government Licence, under the [NHS terms](https://www.nhs.uk/our-policies/terms-and-conditions/). Section 3.6 asks for the words "Information from the NHS website, as at DDMMYY" and the licence statement; the app shows both, and that the site is written for England. No logos, pictures or videos are copied. |
| MedlinePlus | The two topic summaries on infant and toddler development | [Public domain](https://medlineplus.gov/about/using/usingcontent/), credited. Not the encyclopedia, pictures or videos. |
| HSE (Ireland) | Milestones by age, activities and links to their videos | Its [disclaimer](https://www2.hse.ie/disclaimer/) neither allows nor forbids reuse, and no other terms were found. Kept in local data only. |

Links only, nothing fetched (`web/content/links.json`, which gives the
reason for each): CDC (United States; it refused automated access with HTTP 403
on 2026-12-28), WHO, UNICEF, Zero to Three, HealthyChildren.org, Canadian
Paediatric Society and NHS Best Start in Life. They have no date, because
nothing is fetched from them.

The result is `content/official.json` in the data folder. Every item carries its
source name, page address and fetch date. **Do not commit it**: the repository is
public.

A source fails if a page of it fails, comes back incomplete, has a malformed link
or redirect, or no longer has a section we use. That source then keeps what it
gave last time, the others are refreshed, and the command says what failed and
ends with an error. A site that refuses automated access is reported and left
alone; do not work around it.

Refresh at least weekly; every item shows the day it was fetched.

### When a page changes

Only sections chosen in `web/update/sources.ts` are used, so a warning is never
shown as something to do just because it is on the page. NHS sections are listed
by their headings, because the NHS licence allows that. Every other section is
listed by a code (a fingerprint of its name) with a short label of our own, so
that no wording of the source is published. Activity titles are read from the
page when you run the command. When a page has a section nobody has looked at
yet, the command does not use it and prints:

    New on <page address>, not used: <section>. Add it to web/update/sources.ts as "<code>".

Read that section on the page. Then add `{ label: '<label>', code: '<code>' }` to
the page's entry. Label it like the others (`talking, 0-12 months, part 10`, or
`aside 2` under `leave`), never with the page's words; a test checks this.

- `take` if it tells a parent what to do. If it is for other ages than the page,
  add `ages: [from, to]`, in months.
- `leave` if not, for example warning signs. This also covers everything below
  it, unless a section below it is in `take`.

For an NHS page the command prints the entry to add, for example
`{ heading: "<heading>" }`, with `video: true` for a video. In `take` it also
needs its ages in months, and `says`, which heading states the age (0 the
section's own, 1 the one above; leave it out if the page gives none). Capitals,
spaces and the kind of quote or dash do not matter; the words must match exactly,
once.

A `>` in a printed name separates a heading from the ones above it. If the
command says that a section is missing, the page renamed or moved it: it lists
the sections it does not know, with their codes, so you can put the new code in
`take`.

On the HSE milestone pages, a renamed area heading is added to `HSE_AREAS` with
the code printed for it. A new way of introducing milestones stops the command,
which prints the code to add to `intros`. A new form of the age heading goes in
`HSE_AGE_HEADINGS`; get its code with the number written as `#`:

    node -e 'import("./web/update/readers/sections.ts").then((m) => console.log(m.fingerprint("<heading>")))'

Two files record what is in `web/update/sources.ts`, so that nothing gets lost
there by accident; a test compares them. After a change on purpose, make it there
too:

- `web/tests/fixtures/hse-codes.json`: every HSE code. A new code need not be
  added; one that you drop has to go.
- `web/tests/fixtures/python/sites.json`: the whole list, as JSON.

To add or change a source, edit `web/update/sources.ts`. A page with a new layout
also needs a reader in `web/update/readers/`, one file for each source.

### When something is left out

CDC is not listed in `web/update/sources.ts`: it is a link only. Its reader,
`web/update/readers/cdc.ts`, was written without sight of CDC's pages; check it
against them before listing CDC.

That reader reads every block under a milestone heading. One that is not clearly
about milestones is not saved, and the command prints it:

    Left out on <page address>, under <section>, not saved: <text>

Read it on the page. Nothing needs doing unless it was a milestone, in which
case `web/update/readers/milestones.ts` has to learn that wording.

Asides, menus and pictures with their captions under a CDC milestone heading are
not saved either, and are printed the same way. This includes those under a
smaller heading or in an expander below it (unless that section is listed under
`leave`), and those inside a paragraph or a list entry.

## Work on it

In `web/`, with pnpm: `pnpm check` (lint, types and unit tests; nothing is
downloaded) and `pnpm test:e2e` (in a browser with a phone's size; once before:
`pnpm exec playwright install chromium`).

- A screen is a folder in `web/app/screens/`; see `web/server/screens.ts`. No
  shared file changes.
- A table is a numbered SQL file in the feature's `migrations/` folder; see
  `web/server/database.ts`. Migrations run when the app starts.
- Content is a JSON file in `web/content/`; see
  [the content format](docs/content-format.md).
- Never commit what installing, builds and test runs make (`node_modules/`,
  `build/`, `.react-router/`, `test-results/`, `playwright-report/`). Git ignores
  it, and `web/tests/unit/boundaries.test.ts` fails if it is added anyway.
- `web/tests/unit/start-commands.test.tsx` runs the commands above for the
  development start and the preview as they are written here.
- `web/tests/unit/carried-over/` holds the tests of the earlier Python app, each
  under its old name. `web/tests/fixtures/python/` holds what that app showed and
  stored; a screen that says something new on purpose needs its text changed
  there too.
