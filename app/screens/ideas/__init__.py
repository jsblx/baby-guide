"""The Ideas screen (placeholder)."""

from app.web import Screen, join

SCREEN = Screen(title="Ideas", order=40)


@SCREEN.get()
def show(request):
    return request.page(items=join(_item(item) for item in request.content.activities))


def _item(item):
    video = ""
    if item.video_url:
        video = SCREEN.fragment("video.html", url=item.video_url)
    return SCREEN.fragment(
        "item.html",
        title=item.title,
        label="Sample, not medical advice" if item.sample else "",
        start=item.age.start,
        end=item.age.end,
        description=item.description,
        steps=join(SCREEN.fragment("step.html", text=step) for step in item.steps),
        video=video,
        source_name=item.source.name,
        source_url=item.source.url,
        fetched=item.source.fetched.isoformat(),
    )
