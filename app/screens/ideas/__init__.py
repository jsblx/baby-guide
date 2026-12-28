"""The Ideas screen: things a parent can do, by the baby's age and by area.

``?age=`` is a number of months or ``all``; without it the baby's current age is
used. ``?area=`` is a key of ``AREAS``. Anything else is ignored.
"""

from urllib.parse import urlencode

from app import views
from app.content import AREAS
from app.web import Safe, Screen, join

SCREEN = Screen(title="Ideas", order=40)

ALL = "all"


@SCREEN.get()
def show(request):
    activities = request.content.activities
    baby = request.profile().age()
    # Before birth, the newborn ideas are the ones to read.
    current = None if baby is None else baby.months if baby.born else 0
    oldest = max([item.age.end for item in activities] + [current or 0])

    chosen = _chosen_age(request.query.get("age"), oldest)
    months = current if chosen is None else None if chosen == ALL else chosen
    area = request.query.get("area")
    if area not in AREAS:
        area = None

    items = [
        item
        for item in activities
        if (months is None or item.age.includes(months)) and (area is None or item.area == area)
    ]
    request.cite(*(item.source for item in items))
    return request.page(
        missing=_missing(activities, items),
        links=views.links_section(request.content.links),
        heading=_heading(baby, months, current),
        options=_options(months, oldest),
        area=area or "",
        chips=_chips(area, chosen),
        items=join(_item(item) for item in items) if items else _empty(months, area),
    )


def _missing(activities, items):
    """What to say when the sources have no ideas, or no video, for this."""
    if not activities:
        return views.notice(views.NOTHING_FETCHED)
    said = []
    gaps = views.uncovered(activities)
    if gaps:
        said.append(f"The sources used have no ideas for these ages: {gaps}.")
    if items and not any(item.video_url for item in items):
        said.append("The sources used link no video for what is shown here.")
    return join(views.notice(text) for text in said)


def _chosen_age(text, oldest):
    """The age asked for: months, ``ALL``, or None to use the baby's own."""
    if text == ALL:
        return ALL
    # The length check keeps int() away from absurdly long numbers.
    if text and len(text) <= 6 and text.isascii() and text.isdigit() and int(text) <= oldest:
        return int(text)
    return None


def _months(number):
    return "1 month" if number == 1 else f"{number} months"


def _heading(baby, months, current):
    if baby is None:
        note = SCREEN.fragment("no_age.html")
    elif months == current:
        note = "Your baby's current age." if baby.born else "Ideas for a newborn, ready for the birth."
    else:
        note = SCREEN.fragment("back.html")
    title = "All ages" if months is None else f"At {_months(months)}"
    return SCREEN.fragment("heading.html", title=title, note=note)


def _options(months, oldest):
    choices = [(ALL, "All ages")] + [(n, _months(n)) for n in range(oldest + 1)]
    picked = ALL if months is None else months
    return join(
        SCREEN.fragment(
            "option.html",
            value=value,
            label=label,
            selected=Safe(" selected") if value == picked else "",
        )
        for value, label in choices
    )


def _chips(area, chosen):
    chips = []
    for key, label in [(None, "All areas"), *AREAS.items()]:
        # An age is only carried along if it was picked, so the default stays current.
        query = {name: value for name, value in (("age", chosen), ("area", key)) if value is not None}
        chips.append(
            SCREEN.fragment(
                "chip.html",
                href=f"/ideas?{urlencode(query)}" if query else "/ideas",
                label=label,
                current=Safe(' aria-current="true"') if key == area else "",
            )
        )
    return join(chips)


def _empty(months, area):
    what = f"{AREAS[area]} ideas" if area else "ideas"
    when = "" if months is None else f" for {_months(months)}"
    return SCREEN.fragment("empty.html", message=f"No {what}{when} yet.")


def _item(item):
    video = ""
    if item.video_url:
        video = SCREEN.fragment("video.html", url=item.video_url)
    ages = views.age_text(item)
    return SCREEN.fragment(
        "item.html",
        title=item.title,
        label="Sample, not medical advice" if item.sample else "",
        about=f"{AREAS[item.area]} · {ages}" if item.area else ages,
        description=item.description,
        steps=join(SCREEN.fragment("step.html", text=step) for step in item.steps),
        video=video,
        source_name=item.source.name,
        source_url=item.source.url,
        fetched=item.source.fetched.isoformat(),
        extras=views.source_extras(item.source),
    )
