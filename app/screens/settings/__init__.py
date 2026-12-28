"""Settings: the baby profile. Reached from the top bar, not the bottom bar."""

import re
from datetime import date

from app.profile import Profile, save_profile
from app.web import Screen, join, redirect

SCREEN = Screen(title="Settings", order=100, nav=False)
MAX_NAME = 80


@SCREEN.get()
def show(request):
    profile = request.profile()
    age = profile.age()
    notice = []
    if request.query.get("saved"):
        notice.append(SCREEN.fragment("notice.html", kind="saved", text="Saved."))
    if age:
        notice.append(SCREEN.fragment("notice.html", kind="age", text=age.text))
    return _page(
        request,
        {
            "name": profile.name,
            "birth_date": profile.birth_date.isoformat() if profile.birth_date else "",
            "due_date": profile.due_date.isoformat() if profile.due_date else "",
        },
        join(notice),
    )


@SCREEN.post()
def save(request):
    form = request.form
    values = {key: form.get(key, "").strip() for key in ("name", "birth_date", "due_date")}
    errors = []
    # A request without the form's fields must not wipe the saved profile.
    if not all(key in form for key in values):
        errors.append("The form arrived incomplete. Please try again.")
    if len(values["name"]) > MAX_NAME:
        errors.append(f"Use a name of at most {MAX_NAME} characters.")
    birth = _date(values["birth_date"], "birth date", errors)
    due = _date(values["due_date"], "due date", errors)
    if birth and birth > date.today():
        errors.append("A birth date cannot be in the future. Use the due date field.")
    if errors:
        notice = join(SCREEN.fragment("notice.html", kind="error", text=text) for text in errors)
        return _page(request, values, notice, status=400)
    save_profile(request.db, Profile(values["name"], birth, due))
    return redirect("/settings?saved=1")


def _date(text, label, errors):
    if not text:
        return None
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        try:
            return date.fromisoformat(text)
        except ValueError:
            pass
    errors.append(f"Enter the {label} as a real date (YYYY-MM-DD).")
    return None


def _page(request, values, notice, status=200):
    return request.page(status=status, notice=notice, max_name=MAX_NAME, **values)
