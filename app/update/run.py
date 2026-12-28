"""Fetch every page of one site and rewrite the fetched content file.

The file is replaced only when all of a site's pages were fetched and read and
the result passes the app's own content checks. Otherwise it is left as it is.
"""

import argparse
import hashlib
import json
import os
import tempfile
from datetime import date
from pathlib import Path

from app.application import DEFAULT_DATA_DIR
from app.content import CONTENT_DIR, FORMAT_VERSION, ContentError, load_content
from app.update.fetch import Fetcher, FetchError
from app.update.readers import ReadError
from app.update.sources import SITES

# Inside the data folder, which git ignores: the text must never be committed.
FOLDER = "content"
FILE = "official.json"


def _digest(*parts):
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()[:12]


def _say_new(url, new, say):
    for name, code in new:
        say(f'New on {url}, not used: {name}. Add it to app/update/sources.py as "{code}".')


def collect(site, fetcher, today, say):
    """Everything from one site, in the content format."""
    milestones, activities = [], []
    for page in site.pages:
        try:
            found = page.read(fetcher.page(page.url))
        except ReadError as error:
            _say_new(page.url, error.new, say)
            raise ReadError(f"{page.url}: {error}") from error
        except ValueError as error:  # for example a malformed link or redirect
            raise ReadError(f"{page.url}: could not be read ({error})") from error
        _say_new(page.url, found.new, say)
        for name, words in found.left_out:
            say(f"Left out on {page.url}, under {name}, not saved: {words}")
        source = {"name": site.name, "url": page.url, "fetched": today.isoformat()}
        milestones += [(item, source) for item in found.milestones]
        activities += [(item, source) for item in found.activities]

    # A milestone is shown from the age before its own that the site has, to its own.
    ages = sorted({item["by"] for item, _ in milestones})
    since = dict(zip(ages, [0] + ages))
    data = {"format": FORMAT_VERSION, "milestones": [], "activities": []}
    seen = set()
    for item, source in milestones:
        item_id = f"{site.key}-milestone-{item['by']}m-{_digest(item['area'], item['title'])}"
        if item_id in seen:
            continue
        seen.add(item_id)
        data["milestones"].append(
            {
                "id": item_id,
                "title": item["title"],
                "area": item["area"],
                "age_months": {"from": since[item["by"]], "to": item["by"]},
                "description": item["description"],
                "source": source,
            }
        )
    for item, source in activities:
        base = item_id = f"{site.key}-activity-{_digest(source['url'], item['title'])}"
        number = 1
        while item_id in seen:
            number += 1
            item_id = f"{base}-{number}"
        seen.add(item_id)
        data["activities"].append({"id": item_id, **item, "source": source})
    return data


def save(data, target):
    """Check ``data`` as the app would, then swap it in whole."""
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as folder:
        draft = Path(folder) / target.name
        draft.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        load_content(CONTENT_DIR, folder)
        os.replace(draft, target)


def saved_from(target, sites):
    """The listed site the saved content came from, or None."""
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
        first = (data["milestones"] + data["activities"])[0]["id"]
        return next((site for site in sites if first.startswith(f"{site.key}-")), None)
    except (OSError, ValueError, LookupError, TypeError, AttributeError):
        return None


def update(data_dir, sites=SITES, fetcher=None, today=None, say=print):
    """Refresh the content. True if it was rewritten."""
    fetcher = fetcher or Fetcher()
    today = today or date.today()
    data_dir = Path(data_dir)
    data_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = data_dir / FOLDER / FILE
    previous = saved_from(target, sites)
    for site in sites:
        say(f"Fetching from {site.name} ...")
        try:
            data = collect(site, fetcher, today, say)
            save(data, target)
        except (FetchError, ReadError, ContentError, OSError, ValueError) as error:
            say(f"FAILED, {site.name}: {error}")
            if site == previous:
                say(f"Kept the last good content, which is from {site.name}. Nothing was changed.")
                if site != sites[-1]:
                    say(f"To use another source instead, delete {target} and run this again.")
                return False
            continue
        say(
            f"Saved {len(data['milestones'])} milestones and {len(data['activities'])} "
            f"activities from {site.name} to {target}"
        )
        say("Restart the app to see them.")
        return True
    kept = "The last good content was kept." if target.exists() else "There is no fetched content yet."
    say(f"Nothing was updated. {kept}")
    return False


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="python3 -m app.update",
        description="Fetch milestones and activities from official public health pages.",
    )
    parser.add_argument(
        "--data-dir",
        default=os.environ.get("APP_DATA_DIR") or DEFAULT_DATA_DIR,
        help="the app's data folder (default: %(default)s, or $APP_DATA_DIR)",
    )
    args = parser.parse_args(argv)
    try:
        return 0 if update(args.data_dir) else 1
    except KeyboardInterrupt:
        print("Stopped. The content was not changed.")
        return 1
