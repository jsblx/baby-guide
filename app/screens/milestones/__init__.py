"""The Milestones screen (placeholder)."""

from app.content import AREAS
from app.web import Screen, join

SCREEN = Screen(title="Milestones", order=20)


@SCREEN.get()
def show(request):
    items = join(
        SCREEN.fragment(
            "item.html",
            title=item.title,
            label="Sample, not medical information" if item.sample else "",
            area=AREAS[item.area],
            start=item.age.start,
            end=item.age.end,
            description=item.description,
            source_name=item.source.name,
            source_url=item.source.url,
            fetched=item.source.fetched.isoformat(),
        )
        for item in request.content.milestones
    )
    return request.page(items=items)
