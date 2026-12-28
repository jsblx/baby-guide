"""How sources, link-only sources, notes and missing content look on every screen.

The words here are about the app and where its text comes from. They never give
advice about a child: that comes only from the content, with its source.
"""

from urllib.parse import urlsplit

from app.web import TEMPLATES, Safe, join, render

# "Birth to 3 years": the ages the app says whether it has content for.
LAST_MONTH = 36


def day_text(day):
    return render(TEMPLATES / "day.html", iso=day.isoformat(), text=f"{day.day} {day:%B %Y}")


def months_text(start, end):
    if start != end:
        return f"{start}–{end} months"
    return f"{start} month" if start == 1 else f"{start} months"


def age_text(item):
    """The age as the source words it, or else the range in months."""
    return item.age_label or months_text(item.age.start, item.age.end)


def source_extras(source):
    """What a source's terms ask to be said, after its name and date."""
    parts = []
    if source.attribution:
        # A link back to the page, as the NHS terms ask of each attribution.
        parts.append(render(TEMPLATES / "attribution.html", url=source.url, text=source.attribution))
    if source.note:
        parts.append(render(TEMPLATES / "source_note.html", text=source.note))
    return join(parts)


def sources_section(cited):
    """The list, at the end of a page, of the sources of everything on it."""
    found = list(dict.fromkeys(cited))
    if not found:
        return render(TEMPLATES / "sources_none.html")
    entries = join(
        render(
            TEMPLATES / "source_entry.html",
            url=source.url,
            name=source.name,
            address=_address(source.url),
            fetched=day_text(source.fetched),
            extras=source_extras(source),
        )
        for source in found
    )
    licences = dict.fromkeys((s.licence, s.licence_url) for s in found if s.licence)
    statements = join(
        render(
            TEMPLATES / "licence.html",
            text=text,
            link=render(TEMPLATES / "licence_link.html", url=url) if url else "",
        )
        for text, url in licences
    )
    return render(TEMPLATES / "sources.html", entries=entries, licences=statements)


def _address(url):
    parts = urlsplit(url)
    return f"{parts.netloc}{parts.path}".removeprefix("www.")


def links_section(links):
    if not links:
        return ""
    entries = join(
        render(
            TEMPLATES / "link_entry.html",
            url=link.url,
            name=link.name,
            title=link.title,
            address=_address(link.url),
            reason=link.reason,
        )
        for link in links
    )
    return render(TEMPLATES / "links.html", entries=entries)


def note_card(note, opened=False):
    body = join(
        render(TEMPLATES / "note_list.html", entries=join(
            render(TEMPLATES / "note_entry.html", text=entry) for entry in part
        ))
        if isinstance(part, tuple)
        else render(TEMPLATES / "note_text.html", text=part)
        for part in note.body
    )
    return render(
        TEMPLATES / "note.html",
        title=note.title,
        ages=age_text(note),
        opened=Safe(" open") if opened else "",
        body=body,
        url=note.source.url,
        name=note.source.name,
        fetched=day_text(note.source.fetched),
        extras=source_extras(note.source),
    )


def uncovered(items):
    """The ages, birth to ``LAST_MONTH``, that none of ``items`` is for, as text."""
    spans = []
    for month in range(LAST_MONTH + 1):
        if any(item.age.includes(month) for item in items):
            continue
        if spans and spans[-1][1] == month - 1:
            spans[-1][1] = month
        else:
            spans.append([month, month])
    return ", ".join(months_text(start, end) for start, end in spans)


def notice(text):
    return render(TEMPLATES / "notice.html", text=text)


NO_VIDEO = (
    "The sources used link no video for what is shown here. "
    "This app only links to videos and copies none."
)
NOTHING_FETCHED = (
    "Nothing has been fetched from a health source yet. "
    "Run python3 -m app.update, then restart the app."
)
# In the preview, which fetches by itself and says at the top how that is going.
NOTHING_HERE_YET = "There is nothing from a health source to show here yet."


def nothing_fetched(request):
    return notice(NOTHING_FETCHED if request.fetch_status is None else NOTHING_HERE_YET)
