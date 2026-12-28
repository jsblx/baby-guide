"""The Milestones screen: a checklist in age order, with ticks kept by date."""

import json
from dataclasses import asdict
from datetime import date
from itertools import groupby
from urllib.parse import quote

from app import views
from app.content import AREAS, Source
from app.web import Safe, Screen, join, redirect

SCREEN = Screen(title="Milestones", order=20)

GROUP_LABELS = {"earlier": "Earlier", "now": "Now", "ahead": "Ahead"}


@SCREEN.get()
def show(request):
    months = born_months(request.profile())
    items = request.content.milestones
    notes = request.content.notes
    ticks = load_ticks(request.db, items)
    groups = [
        (key, list(found))
        for key, found in groupby(items, key=lambda item: (item.age, item.age_label))
    ]
    states = [age_state(ages, months) for (ages, _), _ in groups]
    request.cite(*(item.source for item in (*items, *notes)))
    # Where "#now" lands: this age, or else the next one listed.
    here = next((states.index(state) for state in ("now", "ahead") if state in states), None)
    jump = ""
    if here is not None:
        text = "Go to this age" if states[here] == "now" else "Go to what comes next"
        jump = SCREEN.fragment("jump.html", text=text)
    return request.page(
        ask="" if months is not None else SCREEN.fragment("ask.html"),
        summary=_summary(items, ticks, months),
        jump=jump,
        gone=_gone(request, items),
        missing=_missing(request, months),
        notes=join(views.note_card(note) for note in notes),
        links=views.links_section(request.content.links),
        groups=join(
            SCREEN.fragment(
                "group.html",
                anchor=Safe(' id="now"') if index == here else "",
                ages=views.age_text(found[0]),
                state=state or "none",
                label=GROUP_LABELS.get(state, ""),
                items=join(_item(item, ticks.get(item.id)) for item in found),
            )
            for index, ((_, found), state) in enumerate(zip(groups, states))
        ),
    )


@SCREEN.post("/tick")
def tick(request):
    # Ticking twice (a double tap, an old page) keeps the first date.
    return _change(
        request,
        "INSERT INTO milestones_tick (milestone_id, ticked_on, title, source)"
        " VALUES (:id, :today, :title, :source)"
        " ON CONFLICT (milestone_id) DO NOTHING",
    )


@SCREEN.post("/untick")
def untick(request):
    return _change(request, "DELETE FROM milestones_tick WHERE milestone_id = :id")


def _change(request, sql):
    wanted = request.form.get("id")
    item = next((item for item in request.content.milestones if item.id == wanted), None)
    if item is None:
        return request.app.error(404, "That milestone is not in the list")
    values = {
        "id": item.id,
        "today": date.today().isoformat(),
        "title": item.title,
        "source": _keep_source(item.source),
    }
    request.db.execute(sql, values)
    return redirect(item_link(item))


def _summary(items, ticks, months):
    if not items:
        return "No milestones are listed yet."
    open_states = [age_state(item.age, months) for item in items if item.id not in ticks]
    parts = [f"{len(items) - len(open_states)} done"]
    if months is None:
        parts.append(f"{len(open_states)} not ticked")
    else:
        parts.append(f"{open_states.count('now')} at this age")
        parts.append(f"{open_states.count('ahead')} ahead")
        if "earlier" in open_states:
            parts.append(f"{open_states.count('earlier')} from earlier ages")
    return " · ".join(parts)


def _missing(request, months):
    """What to say about ages the sources have no milestones for."""
    items = request.content.milestones
    if not items and not request.content.notes:
        return views.nothing_fetched(request)
    said = []
    gaps = views.uncovered(items)
    if gaps:
        said.append(f"The sources used have no milestone list for these ages: {gaps}.")
    if months is not None and months > views.LAST_MONTH:
        said.append("This app is meant for birth to 3 years: content for older children is incomplete.")
    return join(views.notice(text) for text in said)


def _gone(request, items):
    """The ticks whose milestone is no longer listed, so none vanishes unsaid."""
    listed = {item.id for item in items}
    rows = request.db.execute("SELECT * FROM milestones_tick ORDER BY ticked_on, title")
    gone = []
    for row in rows:
        if row["milestone_id"] in listed:
            continue
        source = _kept_source(row["source"])
        if source:
            request.cite(source)
        gone.append(
            SCREEN.fragment(
                "gone_item.html",
                title=row["title"] or "A milestone (its wording was not kept)",
                day=day_text(date.fromisoformat(row["ticked_on"])),
                source=source_line(source) if source else SCREEN.fragment("no_source.html"),
            )
        )
    return SCREEN.fragment("gone.html", items=join(gone)) if gone else ""


def _keep_source(source):
    """A source as text, to stay with a tick after its milestone is gone."""
    return json.dumps({**asdict(source), "fetched": source.fetched.isoformat()})


def _kept_source(text):
    if not text:
        return None
    values = json.loads(text)
    return Source(**{**values, "fetched": date.fromisoformat(values["fetched"])})


def _item(item, ticked_on):
    if ticked_on:
        action = SCREEN.fragment("untick.html", id=item.id, title=item.title, day=day_text(ticked_on))
    else:
        action = SCREEN.fragment("tick.html", id=item.id, title=item.title)
    return SCREEN.fragment(
        "item.html",
        anchor=_anchor(item),
        state="done" if ticked_on else "open",
        title=item.title,
        label=sample_label(item),
        area=AREAS[item.area],
        description=item.description,
        action=action,
        source=source_line(item.source),
    )


# Also used by the Now screen.


def born_months(profile):
    """Completed months since birth, or None without a birth date to count from."""
    age = profile.age()
    return age.months if age else None


def age_state(ages, months):
    """Where an age range lies for a baby of ``months``: earlier, now or ahead."""
    if months is None:
        return None
    if ages.includes(months):
        return "now"
    return "ahead" if ages.start > months else "earlier"


def load_ticks(conn, items):
    """``{milestone id: date it was ticked}``

    A tick from before titles or sources were kept takes them from ``items``.
    """
    conn.executemany(
        "UPDATE milestones_tick SET title = ? WHERE milestone_id = ? AND title IS NULL",
        [(item.title, item.id) for item in items],
    )
    conn.executemany(
        "UPDATE milestones_tick SET source = ? WHERE milestone_id = ? AND source IS NULL",
        [(_keep_source(item.source), item.id) for item in items],
    )
    rows = conn.execute("SELECT milestone_id, ticked_on FROM milestones_tick")
    return {row["milestone_id"]: date.fromisoformat(row["ticked_on"]) for row in rows}


def _anchor(item):
    # An id may hold any text; an HTML id may not hold spaces.
    return f"m-{quote(item.id, safe='')}"


def item_link(item):
    return f"/{SCREEN.slug}#{_anchor(item)}"


day_text = views.day_text


def sample_label(item):
    return "Sample, not medical information" if item.sample else ""


def source_line(source):
    return SCREEN.fragment(
        "source.html",
        name=source.name,
        url=source.url,
        fetched=day_text(source.fetched),
        extras=views.source_extras(source),
    )
