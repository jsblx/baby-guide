"""The Now screen: what to expect at the baby's age, what is next, how to help."""

from app import views
from app.content import AREAS
from app.screens.milestones import (
    age_state,
    born_months,
    item_link,
    load_ticks,
    sample_label,
    source_line,
)
from app.web import Screen, join

SCREEN = Screen(title="Now", order=10)

# The rest of a longer list folds away under "Show more".
SHOWN_EXPECTED = 5
SHOWN_IDEAS = 3
COMING_UP = 3


@SCREEN.get()
def show(request):
    profile = request.profile()
    age = profile.age()
    months = born_months(profile)
    return request.page(
        name=profile.name or "Your baby",
        age=age.text if age else "Add a birth date or due date to see the age.",
        missing=_missing(request, months),
        guide=SCREEN.fragment("ask.html") if months is None else _guide(request, months),
        links=views.links_section(request.content.links),
    )


def _guide(request, months):
    milestones = request.content.milestones
    ticks = load_ticks(request.db, milestones)
    expected = [item for item in milestones if age_state(item.age, months) == "now"]
    # Content is sorted by age, so the first ones are the next ones.
    ahead = [
        item
        for item in milestones
        if age_state(item.age, months) == "ahead" and item.id not in ticks
    ]
    ideas = [item for item in request.content.activities if item.age.includes(months)]
    notes = [note for note in request.content.notes if note.age.includes(months)]
    shown = (*expected, *ahead[:COMING_UP], *ideas, *notes)
    request.cite(*(item.source for item in shown))
    return SCREEN.fragment(
        "guide.html",
        notes=join(views.note_card(note) for note in notes),
        expected=_list(
            [_milestone(item, item.id in ticks) for item in expected],
            SHOWN_EXPECTED,
            "No milestones are listed for exactly this age in the sources used.",
        ),
        ahead=_list(
            [_milestone(item, False) for item in ahead[:COMING_UP]],
            COMING_UP,
            "Nothing further is listed yet in the sources used.",
        ),
        ideas=_list(
            [_idea(item) for item in ideas],
            SHOWN_IDEAS,
            "No ideas are listed for exactly this age in the sources used.",
        ),
        no_video=""
        if not ideas or any(item.video_url for item in ideas)
        else SCREEN.fragment("empty.html", text=views.NO_VIDEO),
    )


def _missing(request, months):
    content = request.content
    if not (content.milestones or content.activities or content.notes):
        return views.nothing_fetched(request)
    if months is not None and months > views.LAST_MONTH:
        return views.notice("This app is meant for birth to 3 years: content for older children is incomplete.")
    return ""


def _list(rows, shown, empty):
    if not rows:
        return SCREEN.fragment("empty.html", text=empty)
    more = ""
    if len(rows) > shown:
        more = SCREEN.fragment("more.html", count=len(rows) - shown, rows=join(rows[shown:]))
    return SCREEN.fragment("list.html", rows=join(rows[:shown]), more=more)


def _milestone(item, done):
    return SCREEN.fragment(
        "milestone.html",
        link=item_link(item),
        title=item.title,
        label=sample_label(item),
        done="Done · " if done else "",
        area=AREAS[item.area],
        ages=views.age_text(item),
        source=source_line(item.source),
    )


def _idea(item):
    return SCREEN.fragment(
        "idea.html",
        title=item.title,
        label="Sample, not medical advice" if item.sample else "",
        description=item.description,
        steps=join(SCREEN.fragment("step.html", text=step) for step in item.steps),
        video=SCREEN.fragment("video.html", url=item.video_url) if item.video_url else "",
        source=source_line(item.source),
    )
