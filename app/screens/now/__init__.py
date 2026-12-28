"""The Now screen (placeholder)."""

from app.web import Screen

SCREEN = Screen(title="Now", order=10)


@SCREEN.get()
def show(request):
    profile = request.profile()
    age = profile.age()
    return request.page(
        name=profile.name or "Your baby",
        age=age.text if age else "Add a birth date or due date to see the age.",
    )
