"""Sourced content: the file format, and loading it.

Every ``*.json`` file in ``app/content_data/`` is loaded when the app starts, as
is every one in the data folder's ``content/`` (fetched by ``app.update``).
Add a new file rather than growing someone else's. A file looks like this; every
list is optional::

    {
      "format": 1,
      "milestones": [
        {
          "id": "unique-and-never-changed",
          "title": "Short title",
          "area": "movement",
          "age_months": {"from": 2, "to": 4},
          "description": "Optional longer text",
          "sample": false,
          "source": {
            "name": "Who published it",
            "url": "https://example.org/the-page",
            "fetched": "2026-12-28"
          }
        }
      ],
      "activities": [
        {
          "id": "another-unique-id",
          "title": "Short title",
          "age_months": {"from": 2, "to": 4},
          "steps": ["First step", "Second step"],
          "area": "movement",
          "video_url": "https://example.org/video",
          "description": "Optional longer text",
          "sample": false,
          "source": {"name": "...", "url": "https://...", "fetched": "2026-12-28"}
        }
      ],
      "notes": [
        {
          "id": "another-unique-id",
          "title": "Short title",
          "age_months": {"from": 0, "to": 12},
          "body": ["A paragraph.", ["A list entry", "Another one"]],
          "source": {"name": "...", "url": "https://...", "fetched": "2026-12-28"}
        }
      ],
      "links": [
        {
          "id": "another-unique-id",
          "name": "Who publishes it",
          "title": "What is there",
          "url": "https://example.org/page",
          "reason": "Why nothing is copied from it",
          "checked": "2026-12-28"
        }
      ]
    }

* ``age_months``: whole months since birth, both ends included. ``2 to 4``
  runs from the day the baby turns 2 months to the day before turning 5 months.
* ``area``: one of ``AREAS`` below. Required for a milestone, optional for an
  activity.
* ``source``: required on every item. ``fetched`` is the date (YYYY-MM-DD) the
  item was read from ``url``. It may also have ``attribution`` (words the terms
  require), ``licence`` (a sentence), ``licence_url`` and ``note``.
* ``age_label``: optional, on a milestone, activity or note: the age in the
  source's own words, shown instead of the range worked out from ``age_months``.
* ``notes``: text shown for reading, not ticked or done.
* ``links``: sources that are only linked to. ``checked``, optional, is the day
  the address was opened and answered.
* ``video_url`` and ``url`` must start with http:// or https://.
* ``sample``: true marks a made-up placeholder; screens must label it as such.
* ``id``: unique over all files. Screens may store it in the database, so never
  change or reuse one.

A file that breaks these rules stops the app at startup, naming the file and item.
"""

import json
import re
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Optional, Tuple
from urllib.parse import urlsplit

CONTENT_DIR = Path(__file__).parent / "content_data"
FORMAT_VERSION = 1
AREAS = {
    "movement": "Movement",
    "language": "Language",
    "social": "Social and emotional",
    "cognitive": "Thinking and learning",
}


class ContentError(Exception):
    pass


@dataclass(frozen=True)
class Source:
    name: str
    url: str
    fetched: date
    attribution: str = ""
    licence: str = ""
    licence_url: str = ""
    note: str = ""


@dataclass(frozen=True)
class AgeRange:
    start: int
    end: int

    def includes(self, months):
        return self.start <= months <= self.end


@dataclass(frozen=True)
class Milestone:
    id: str
    title: str
    area: str
    age: AgeRange
    source: Source
    description: str = ""
    sample: bool = False
    age_label: str = ""


@dataclass(frozen=True)
class Activity:
    id: str
    title: str
    age: AgeRange
    steps: Tuple[str, ...]
    source: Source
    area: Optional[str] = None
    video_url: Optional[str] = None
    description: str = ""
    sample: bool = False
    age_label: str = ""


@dataclass(frozen=True)
class Note:
    id: str
    title: str
    age: AgeRange
    body: tuple  # paragraphs (str) and lists (tuple of str), in order
    source: Source
    age_label: str = ""


@dataclass(frozen=True)
class Link:
    id: str
    name: str
    title: str
    url: str
    reason: str
    checked: Optional[date] = None


@dataclass(frozen=True)
class Content:
    milestones: Tuple[Milestone, ...] = ()
    activities: Tuple[Activity, ...] = ()
    notes: Tuple[Note, ...] = ()
    links: Tuple[Link, ...] = ()


def _require(condition, message):
    if not condition:
        raise ContentError(message)


def _keys(value, required, optional=()):
    _require(isinstance(value, dict), "expected an object")
    missing = sorted(set(required) - set(value))
    _require(not missing, f"missing {', '.join(missing)}")
    unknown = sorted(set(value) - set(required) - set(optional))
    _require(not unknown, f"unknown {', '.join(unknown)}")


def _text(value, field):
    _require(isinstance(value, str) and value.strip(), f"{field} must be text")
    return value


def _url(value, field):
    _text(value, field)
    parts = urlsplit(value)
    _require(
        parts.scheme in ("http", "https") and parts.netloc,
        f"{field} must be an http or https address",
    )
    return value


def _age(value):
    _keys(value, ("from", "to"))
    start, end = value["from"], value["to"]
    _require(
        type(start) is int and type(end) is int and 0 <= start <= end,
        "age_months needs whole numbers with 0 <= from <= to",
    )
    return AgeRange(start, end)


def _day(value, field):
    _text(value, field)
    _require(re.fullmatch(r"\d{4}-\d{2}-\d{2}", value), f"{field} must be YYYY-MM-DD")
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ContentError(f"{field} is not a real date") from None


def _source(value):
    _keys(value, ("name", "url", "fetched"), ("attribution", "licence", "licence_url", "note"))
    extras = {key: _text(value[key], key) for key in ("attribution", "licence", "note") if key in value}
    if "licence_url" in value:
        extras["licence_url"] = _url(value["licence_url"], "licence_url")
    fetched = _day(value["fetched"], "fetched")
    return Source(_text(value["name"], "source name"), _url(value["url"], "source url"), fetched, **extras)


def _area(value):
    _require(value in tuple(AREAS), f"area must be one of {', '.join(AREAS)}")
    return value


def _common(item):
    sample = item.get("sample", False)
    _require(isinstance(sample, bool), "sample must be true or false")
    description = item.get("description", "")
    _require(isinstance(description, str), "description must be text")
    return {
        "id": _text(item["id"], "id"),
        "title": _text(item["title"], "title"),
        "age": _age(item["age_months"]),
        "source": _source(item["source"]),
        "description": description,
        "sample": sample,
        "age_label": _age_label(item),
    }


def _age_label(item):
    return _text(item["age_label"], "age_label") if "age_label" in item else ""


def _milestone(item):
    _keys(item, ("id", "title", "area", "age_months", "source"), ("description", "sample", "age_label"))
    return Milestone(area=_area(item["area"]), **_common(item))


def _activity(item):
    _keys(
        item,
        ("id", "title", "age_months", "steps", "source"),
        ("area", "video_url", "description", "sample", "age_label"),
    )
    steps = item["steps"]
    _require(isinstance(steps, list) and steps, "steps must be a non-empty list")
    return Activity(
        steps=tuple(_text(step, "each step") for step in steps),
        area=_area(item["area"]) if "area" in item else None,
        video_url=_url(item["video_url"], "video_url") if "video_url" in item else None,
        **_common(item),
    )


def _note(item):
    _keys(item, ("id", "title", "age_months", "body", "source"), ("age_label",))
    body = item["body"]
    _require(isinstance(body, list) and body, "body must be a non-empty list")
    parts = []
    for part in body:
        if isinstance(part, list):
            _require(part, "a list in body must not be empty")
            parts.append(tuple(_text(entry, "each list entry") for entry in part))
        else:
            parts.append(_text(part, "each paragraph"))
    return Note(
        _text(item["id"], "id"),
        _text(item["title"], "title"),
        _age(item["age_months"]),
        tuple(parts),
        _source(item["source"]),
        _age_label(item),
    )


def _link(item):
    _keys(item, ("id", "name", "title", "url", "reason"), ("checked",))
    texts = [_text(item[key], key) for key in ("id", "name", "title")]
    checked = _day(item["checked"], "checked") if "checked" in item else None
    return Link(*texts, _url(item["url"], "url"), _text(item["reason"], "reason"), checked)


def load_content(directory=CONTENT_DIR, *more):
    """Read and check every content file. Items come youngest age first."""
    builders = {"milestones": _milestone, "activities": _activity, "notes": _note, "links": _link}
    loaded = {kind: [] for kind in builders}
    seen = {}
    paths = [path for folder in (directory, *more) for path in sorted(Path(folder).glob("*.json"))]
    for path in paths:
        where = path.name
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            _keys(data, ("format",), tuple(builders))
            _require(data["format"] == FORMAT_VERSION, f"format must be {FORMAT_VERSION}")
            for kind, build in builders.items():
                items = data.get(kind, [])
                _require(isinstance(items, list), f"{kind} must be a list")
                for index, raw in enumerate(items):
                    where = f"{path.name}, {kind}[{index}]"
                    item = build(raw)
                    _require(item.id not in seen, f"id {item.id!r} is already used in {seen.get(item.id)}")
                    seen[item.id] = path.name
                    loaded[kind].append(item)
        except (ContentError, ValueError) as error:
            raise ContentError(f"{where}: {error}") from error
    for kind, items in loaded.items():
        if kind != "links":  # they keep the order they are listed in
            items.sort(key=lambda item: (item.age.start, item.age.end, item.id))
    return Content(**{kind: tuple(items) for kind, items in loaded.items()})
