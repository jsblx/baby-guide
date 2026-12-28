# Sourced content

The app loads every `*.json` file in `app/content_data/`, and in `content/`
inside the data folder (written by `python3 -m app.update`), when it starts. A
file that breaks a rule below stops the app, naming the file and item.

The new version in `web/` reads the same format from `web/content/`, and from
`content/` in its data folder, which `node web/scripts/update.ts` writes.

    {
      "format": 1,
      "milestones": [
        {
          "id": "unique-and-never-changed",
          "title": "Short title",
          "area": "movement",
          "age_months": {"from": 2, "to": 4},
          "source": {"name": "Publisher", "url": "https://example.org/page", "fetched": "2026-12-28"}
        }
      ],
      "activities": [
        {
          "id": "another-unique-id",
          "title": "Short title",
          "age_months": {"from": 2, "to": 4},
          "steps": ["First step", "Second step"],
          "video_url": "https://example.org/video",
          "source": {"name": "Publisher", "url": "https://example.org/page", "fetched": "2026-12-28"}
        }
      ]
    }

| Field | Rule |
|---|---|
| `id` | Required, unique over all files. Never change or reuse it: the Milestones screen stores a parent's ticks under it. A tick whose id is no longer in the content (for example because the source reworded the milestone) is listed on that screen under "Ticked before, no longer listed", with its date and the title it had. It is not moved to the new wording. |
| `title` | Required. |
| `age_months` | Required, except on a link. Whole months since birth, both ends included: 2 to 4 runs until the day before the baby turns 5 months. |
| `age_label` | Optional, not on a link. The age in the source's own words, shown instead of the range. |
| `area` | `movement`, `language`, `social` or `cognitive`. Required for milestones, optional for activities. |
| `steps` | Activities only. At least one. |
| `video_url` | Activities only, optional. http or https. |
| `description` | Optional, on milestones and activities. |
| `sample` | Optional, on milestones and activities. `true` marks a made-up placeholder, which screens must label. |
| `source` | Required on every item but a link: `name`, `url` (http or https) and `fetched` (YYYY-MM-DD, the day it was read). Also optional: `attribution` (words the terms require), `licence`, `licence_url`, `note`. |

`notes` holds text to read: `id`, `title`, `age_months`, `source` and `body`
(paragraphs, and lists of entries). `links` holds sources that are only linked
to: `id`, `name`, `title`, `url` and `reason`. It takes no date.

`app/content_data/` holds only `links.json`. Made-up samples for tests, none of
them medical information, are in `tests/fixtures/content/`.

Every screen ends with "Sources on this page": name, link, fetch date and the
credit its terms require.
