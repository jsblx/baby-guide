"""The Memories screen (placeholder)."""

from app.web import Screen

SCREEN = Screen(title="Memories", order=30)


@SCREEN.get()
def show(request):
    return request.page()
