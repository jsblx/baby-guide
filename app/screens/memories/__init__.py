"""The Memories screen: a memory bank of firsts, kept in the local database."""

import re
from datetime import date

from app import views
from app.ages import current_age
from app.screens.milestones import source_line
from app.web import Safe, Screen, join, redirect

SCREEN = Screen(title="Memories", order=30)
MAX_TITLE = 120
MAX_NOTE = 5000
FIELDS = ("title", "happened_on", "note", "milestone_id")
NOTICES = {"saved": "Saved.", "deleted": "Memory deleted."}


@SCREEN.get()
def show(request):
    birth = request.profile().birth_date
    rows = request.db.execute(
        "SELECT * FROM memories_entry ORDER BY happened_on DESC, id DESC"
    ).fetchall()
    notice = NOTICES.get(request.query.get("done"))
    content = request.content
    fetched = content.milestones or content.activities or content.notes
    return request.page(
        notice=_notices("saved", [notice] if notice else []),
        hint=SCREEN.fragment("hint.html") if rows and birth is None else "",
        items=join(_item(request, row, birth) for row in rows) or SCREEN.fragment("empty.html"),
        missing="" if fetched else views.notice(views.NOTHING_FETCHED),
        links=views.links_section(content.links),
    )


@SCREEN.get("/new")
def new(request):
    values = dict.fromkeys(FIELDS, "")
    values["happened_on"] = date.today().isoformat()
    return _form_page(request, values)


@SCREEN.post("/new")
def add(request):
    values, errors = _read(request)
    if errors:
        return _form_page(request, values, errors=errors)
    request.db.execute(
        "INSERT INTO memories_entry (title, happened_on, note, milestone_id)"
        " VALUES (:title, :happened_on, :note, NULLIF(:milestone_id, ''))",
        values,
    )
    return redirect("/memories?done=saved")


@SCREEN.get("/{id}/edit")
def edit(request):
    row = _find(request)
    if row is None:
        return _gone(request)
    return _form_page(request, {key: row[key] or "" for key in FIELDS}, row)


@SCREEN.post("/{id}/edit")
def change(request):
    row = _find(request)
    if row is None:
        return _gone(request)
    values, errors = _read(request, row)
    if errors:
        return _form_page(request, values, row, errors)
    request.db.execute(
        "UPDATE memories_entry SET title = :title, happened_on = :happened_on,"
        " note = :note, milestone_id = NULLIF(:milestone_id, '') WHERE id = :id",
        {**values, "id": row["id"]},
    )
    return redirect("/memories?done=saved")


@SCREEN.get("/{id}/delete")
def confirm_delete(request):
    row = _find(request)
    if row is None:
        return _gone(request)
    return request.page(
        "delete.html", id=row["id"], title=row["title"], day=_day(row["happened_on"])
    )


@SCREEN.post("/{id}/delete")
def delete(request):
    row = _find(request)
    if row is None:
        return _gone(request)
    # Only the confirmation page sends this field.
    if request.form.get("confirm") != "yes":
        return redirect(f"/memories/{row['id']}/delete")
    request.db.execute("DELETE FROM memories_entry WHERE id = ?", (row["id"],))
    return redirect("/memories?done=deleted")


def _find(request):
    return request.db.execute(
        "SELECT * FROM memories_entry WHERE id = ?", (request.params["id"],)
    ).fetchone()


def _gone(request):
    return request.app.error(404, "That memory no longer exists")


def _read(request, row=None):
    """The posted fields, tidied, and what is wrong with them."""
    form = request.form
    values = {key: form.get(key, "").strip() for key in FIELDS}
    values["note"] = values["note"].replace("\r\n", "\n")  # browsers send CRLF
    # A request without the form's fields must not wipe a saved memory.
    if not all(key in form for key in FIELDS):
        return values, ["The form arrived incomplete. Please try again."]
    errors = []
    if not values["title"]:
        errors.append("Give the memory a title.")
    if len(values["title"]) > MAX_TITLE:
        errors.append(f"Use a title of at most {MAX_TITLE} characters.")
    if len(values["note"]) > MAX_NOTE:
        errors.append(f"Use a note of at most {MAX_NOTE} characters.")
    day = _to_date(values["happened_on"])
    if day is None:
        errors.append("Enter the date as a real date (YYYY-MM-DD).")
    elif day > date.today():
        errors.append("The date of a memory cannot be in the future.")
    allowed = {"", *(item.id for item in request.content.milestones)}
    if row is not None:
        allowed.add(row["milestone_id"])  # may have left the content since
    if values["milestone_id"] not in allowed:
        errors.append("Choose a milestone from the list.")
    return values, errors


def _to_date(text):
    if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", text):
        try:
            return date.fromisoformat(text)
        except ValueError:
            pass
    return None


def _day(text):
    day = date.fromisoformat(text)
    return f"{day.day} {day:%B} {day.year}"


def _age_then(birth, happened_on):
    """The baby's age on the day of the memory; empty without a birth date."""
    if birth is None:
        return ""
    age = current_age(birth, None, date.fromisoformat(happened_on))
    if age is None:
        return "Before birth"
    return "Day of birth" if age.days == 0 else age.text


def _item(request, row, birth):
    linked = row["milestone_id"]
    milestone = next((m for m in request.content.milestones if m.id == linked), None)
    if milestone:
        request.cite(milestone.source)
    return SCREEN.fragment(
        "item.html",
        id=row["id"],
        title=row["title"],
        happened_on=row["happened_on"],
        day=_day(row["happened_on"]),
        age=_age_then(birth, row["happened_on"]),
        note=row["note"],
        milestone=SCREEN.fragment(
            "milestone.html",
            title=milestone.title,
            label="Sample, not medical information" if milestone.sample else "",
            source=source_line(milestone.source),
        ) if milestone else "",
    )


def _notices(kind, texts):
    return join(SCREEN.fragment("notice.html", kind=kind, text=text) for text in texts)


def _form_page(request, values, row=None, errors=()):
    # The list holds every milestone's title.
    request.cite(*(item.source for item in request.content.milestones))
    options = [("", "None")]
    options += [
        (item.id, f"{item.title} (sample)" if item.sample else item.title)
        for item in request.content.milestones
    ]
    # Keep a link whose milestone has left the content, so saving never drops it.
    if row is not None and row["milestone_id"] and row["milestone_id"] not in dict(options):
        options.append((row["milestone_id"], "Linked milestone (no longer listed)"))
    return request.page(
        "form.html",
        status=400 if errors else 200,
        notice=_notices("error", errors),
        heading="Edit memory" if row else "Add a memory",
        action=f"/memories/{row['id']}/edit" if row else "/memories/new",
        today=date.today().isoformat(),
        max_title=MAX_TITLE,
        max_note=MAX_NOTE,
        options=join(
            SCREEN.fragment(
                "option.html",
                value=value,
                text=text,
                selected=Safe(" selected") if value == values["milestone_id"] else "",
            )
            for value, text in options
        ),
        **{key: values[key] for key in ("title", "happened_on", "note")},
    )
