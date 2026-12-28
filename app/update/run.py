"""Fetch every page of every site and rewrite the fetched content file.

A site's part of the file is replaced only when all of its pages were fetched
and read and the result passes the app's own content checks. Otherwise the site
keeps what it gave the last time. The file is swapped in whole.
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
KINDS = ("milestones", "activities", "notes")


def _digest(*parts):
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()[:12]


def _say_new(url, new, say):
    for name, entry in new:
        entry = entry if entry.startswith("NhsPick(") else f'"{entry}"'
        say(f"New on {url}, not used: {name}. Add it to app/update/sources.py as {entry}.")


def _source(site, url, today):
    source = {"name": site.name, "url": url, "fetched": today.isoformat()}
    extras = {
        "attribution": site.attribution.format(date=today),
        "licence": site.licence,
        "licence_url": site.licence_url,
        "note": site.note,
    }
    return {**source, **{key: value for key, value in extras.items() if value}}


def collect(site, fetcher, today, say):
    """Everything from one site, in the content format."""
    milestones, activities, notes = [], [], []
    for page in site.pages:
        source = _source(site, page.url, today)
        try:
            if hasattr(page, "read_note"):
                notes.append((page.read_note(fetcher.page(page.url)), source))
                continue
            found = page.read(fetcher.page(page.url))
        except ReadError as error:
            _say_new(page.url, error.new, say)
            raise ReadError(f"{page.url}: {error}") from error
        except ValueError as error:  # for example a malformed link or redirect
            raise ReadError(f"{page.url}: could not be read ({error})") from error
        _say_new(page.url, found.new, say)
        for name, words in found.left_out:
            say(f"Left out on {page.url}, under {name}, not saved: {words}")
        milestones += [(item, source) for item in found.milestones]
        activities += [(item, source) for item in found.activities]

    # A milestone is shown from the age before its own that the site has, to its own.
    ages = sorted({item["by"] for item, _ in milestones})
    since = dict(zip(ages, [0] + ages))
    data = {kind: [] for kind in KINDS}
    seen = set()
    for item, source in milestones:
        item_id = f"{site.key}-milestone-{item['by']}m-{_digest(item['area'], item['title'])}"
        if item_id in seen:
            continue
        seen.add(item_id)
        entry = {
            "id": item_id,
            "title": item["title"],
            "area": item["area"],
            "age_months": {"from": since[item["by"]], "to": item["by"]},
            "description": item["description"],
            "source": source,
        }
        if "age_label" in item:
            entry["age_label"] = item["age_label"]
        data["milestones"].append(entry)
    for item, source in activities:
        base = item_id = f"{site.key}-activity-{_digest(source['url'], item['title'])}"
        number = 1
        while item_id in seen:
            number += 1
            item_id = f"{base}-{number}"
        seen.add(item_id)
        data["activities"].append({"id": item_id, **item, "source": source})
    for note, source in notes:
        item_id = f"{site.key}-note-{_digest(source['url'])}"
        data["notes"].append({"id": item_id, **note, "source": source})
    return data


def _draft(data, folder, name):
    """Write ``data`` in ``folder`` and check it as the app would."""
    draft = Path(folder) / name
    draft.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    load_content(CONTENT_DIR, folder)
    return draft


def _content(data):
    return {"format": FORMAT_VERSION, **data}


def check(data, target):
    """Check one site's content without saving it."""
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as folder:
        _draft(_content(data), folder, target.name)


def save(data, target):
    """Check ``data`` as the app would, then swap it in whole."""
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as folder:
        os.replace(_draft(_content(data), folder, target.name), target)


def saved(target):
    """What the file holds now, by kind; nothing if it cannot be read."""
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
        return {kind: list(data.get(kind, [])) for kind in KINDS}
    except (OSError, ValueError, TypeError, AttributeError):
        return {kind: [] for kind in KINDS}


def of_site(data, site):
    return {
        kind: [
            item for item in items
            if isinstance(item, dict) and str(item.get("id", "")).startswith(f"{site.key}-")
        ]
        for kind, items in data.items()
    }


def _count(data):
    return ", ".join(f"{len(data[kind])} {kind}" for kind in KINDS)


def update(data_dir, sites=SITES, fetcher=None, today=None, say=print, report=None):
    """Refresh the content. True if every site was refreshed.

    With ``report`` the file is also saved after every site, not only at the end,
    and then ``report(site, error)`` is called; ``error`` is None if it went well.
    """
    fetcher = fetcher or Fetcher()
    today = today or date.today()
    data_dir = Path(data_dir)
    data_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = data_dir / FOLDER / FILE
    previous = saved(target)
    combined = {kind: [] for kind in KINDS}
    fresh = 0
    for number, site in enumerate(sites, 1):
        problem = None
        say(f"Fetching from {site.name} ...")
        try:
            data = collect(site, fetcher, today, say)
            check(data, target)
            if report:
                later = [of_site(previous, other) for other in sites[number:]]
                parts = [combined, data, *later]
                save({kind: [item for part in parts for item in part[kind]] for kind in KINDS}, target)
            fresh += 1
            say(f"Got {_count(data)} from {site.name}.")
        except (FetchError, ReadError, ContentError, OSError, ValueError) as error:
            problem = error
            say(f"FAILED, {site.name}: {error}")
            data = of_site(previous, site)
            if any(data.values()):
                say(f"Kept the last good content from {site.name}.")
            else:
                say(f"There is no content from {site.name} yet.")
        for kind in KINDS:
            combined[kind] += data[kind]
        if report:
            report(site, problem)
    nothing = "The last good content was kept." if target.exists() else "There is no fetched content yet."
    if not fresh:
        say(f"Nothing was updated. {nothing}")
        return False
    try:
        save(combined, target)
    except (ContentError, OSError, ValueError) as error:
        say(f"FAILED to save: {error}")
        say(f"Nothing was updated. {nothing}")
        return False
    say(f"Saved {_count(combined)} to {target}")
    if not report:
        say("Restart the app to see them.")
    return fresh == len(sites)


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="python3 -m app.update",
        description="Fetch milestones, activities and video links from public health pages.",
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
