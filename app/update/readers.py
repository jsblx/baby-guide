"""Pick milestones and activities out of each page layout.

``sections`` cuts a page up by its headings, ``blocks`` groups one section into
whole blocks and ``steps`` turns those into the steps of an activity. Two rules
keep a warning from looking like something to do:

* Only sections named in ``sources.py`` become activities.
* A list always stays with the sentence or label that explains it, and nothing
  in a chosen section is dropped because of its wording.

A reader is strict: if a page no longer has what it expects, it raises
:class:`ReadError` and the last good content is kept.

No wording of a source is written down here. ``sources.py`` holds the headings of
the NHS, whose licence allows that; whatever else has to be recognised exactly is
held as its :func:`fingerprint`.

``read`` returns a :class:`Reading`. A section is named by its headings,
outermost first, joined with ``" > "``.
"""

import hashlib
import json
import re
from dataclasses import dataclass
from typing import List, Mapping, NamedTuple, Optional, Tuple
from urllib.parse import urljoin, urlsplit

from app.update.page import UNSEEN, Node, parse


class ReadError(Exception):
    def __init__(self, reason, new=()):
        super().__init__(reason)
        self.new = tuple(new)  # as in ``Reading``


class Reading(NamedTuple):
    """What one page holds.

    A milestone says by what age it is expected (``by``, in months); ``run.py``
    turns that into a range.
    """

    milestones: List[dict]
    activities: List[dict]
    # Sections nobody has chosen or set aside: (name, how to list it), which is its
    # code or, for the NHS, the ``NhsPick`` to write.
    new: List[Tuple[str, str]]
    left_out: List[Tuple[str, str]]  # (section, text) of blocks that could not be used


class Pick(NamedTuple):
    """A section chosen or set aside in ``sources.py``."""

    label: str  # our own words for it
    code: str  # the fingerprint of its name
    ages: Optional[Tuple[int, int]] = None  # if not the page's


def fingerprint(text):
    """What stands for a source's wording in the code."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]


def shape(heading):
    """A heading without its numbers, case and punctuation."""
    return " ".join(re.findall(r"[a-z]+|#", re.sub(r"\d+", "#", heading.casefold())))


ALL_AREAS = ("movement", "language", "social", "cognitive")

# Sections ---------------------------------------------------------------------

_HEADINGS = frozenset(("h1", "h2", "h3", "h4", "h5", "h6", "summary"))
_LISTS = frozenset(("ul", "ol"))
_NOT_IN_P = _LISTS | {"div", "section", "table"}
_LEFT_OUT = UNSEEN | {"aside", "nav", "figure"}
# Parts of an HSE article that are not its text.
_HSE_ASIDES = ("hse-care-card", "hse-video", "hse-review-date")
_LABEL = "hse-do-dont-list__label"

# Stands in a section's pieces where an expander was, so that text before and
# after it is not taken to belong together.
BREAK = None


def _left_out(node):
    return node.tag in _LEFT_OUT or any(name.startswith(_HSE_ASIDES) for name in node.classes)


def _parts_a_page(node):
    return node.tag in _HEADINGS or node.tag == "details" or _LABEL in node.classes


def _is_wrapper(node):
    """Whether what is inside counts, not the element itself.

    An unclosed ``p`` swallows what follows it. Going through it leaves its own
    text loose, which ``blocks`` refuses.
    """
    if node.tag in ("div", "section") or node.find(_parts_a_page):
        return True
    return node.tag == "p" and bool(node.find(lambda inner: inner.tag in _NOT_IN_P))


def _skipped_words(node):
    """What to tell about an element that was left out, or "" if it held nothing."""
    if node.tag in UNSEEN - {"noscript"}:
        return ""
    words = node.text()
    pictures = "; ".join(n.attrs["alt"] for n in (node, *node.walk()) if n.tag == "img" and n.attrs.get("alt"))
    if pictures:
        return f"{words} (picture: {pictures})".strip()
    if not words and any(node.walk()):
        return f"(a <{node.tag}> with no text)"
    return words


def _take_out(node):
    """Take what is left out from anywhere inside ``node``, and return it."""
    taken, kept = [], []
    for child in node.children:
        if isinstance(child, Node):
            if _left_out(child):
                taken.append(child)
                if child.tag not in UNSEEN:
                    kept.append(" ")  # or the words on both sides would run together
                continue
            taken += _take_out(child)
        kept.append(child)
    node.children = kept
    return taken


def sections(article, skipped=None, within=None):
    """Every section as ``(path, pieces)``, in page order.

    ``path`` holds the headings around the section, outermost first, its own
    last; it is empty for what comes before the first heading. ``pieces`` are
    the section's own elements, loose strings and ``BREAK``, without what is
    under a smaller heading. Nothing is judged here.

    ``skipped``, a dict, gets the elements left out of each section, under the
    ``id`` of its ``pieces``. In a section whose path ``within`` accepts, this
    includes those deep inside another element: they are taken out of it, so
    that their words are not read as part of it.
    """
    found = [((), [])]
    open_ = []  # (level, title, pieces) of the headings around this point

    def start(level, heading, floor):
        while len(open_) > floor and open_[-1][0] >= level:
            open_.pop()
        title = heading.text() or "(no title)"
        found.append((tuple(entry[1] for entry in open_) + (title,), []))
        open_.append((level, title, found[-1][1]))

    def current():
        return open_[-1][2] if open_ else found[0][1]

    def add(piece):
        current().append(piece)

    def leave_out(elements):
        if skipped is not None and elements:
            skipped.setdefault(id(current()), []).extend(elements)

    def take_out(node):
        """Before ``node`` is used or dropped: see to what is left out inside it."""
        if within and within([entry[1] for entry in open_]):
            leave_out(_take_out(node))

    def walk(node, floor, done=None):
        """``floor``: how many headings are outside the expander we are in."""
        for child in node.children:
            if child is done:
                continue
            if isinstance(child, str):
                if child.strip():
                    add(child)
            elif _left_out(child):
                leave_out([child])
            elif _LABEL in child.classes:
                take_out(child)
                add(child)
            elif child.tag == "details":
                add(BREAK)
                outside = len(open_)
                summary = next(
                    (n for n in child.children if isinstance(n, Node) and n.tag == "summary"), None
                )
                if summary:
                    start(0, summary, outside)
                    take_out(summary)
                walk(child, outside, summary)
                del open_[outside:]
                add(BREAK)
            elif child.tag in _HEADINGS:
                start(0 if child.tag == "summary" else int(child.tag[1]), child, floor)
                take_out(child)
            elif child.tag in _LISTS:
                take_out(child)
                add(child)
            elif _is_wrapper(child):
                walk(child, floor)
            else:
                take_out(child)
                if child.text():
                    add(child)

    walk(article, 0)
    return found


def _name(path):
    return " > ".join(path)


def _has_text(pieces):
    return any(
        piece.strip() if isinstance(piece, str) else piece.text()
        for piece in pieces
        if piece is not BREAK
    )


def _codes(path):
    """The fingerprint of each section around this one, outermost first, then its own."""
    return [fingerprint(_name(path[:length])) for length in range(1, len(path) + 1)]


def _covered(codes, leave, taken=()):
    """Whether ``leave`` sets this section aside, itself or with one around it.

    ``codes`` and each of ``taken``, the chosen sections, are as from ``_codes``.
    An entry with a chosen section below it sets aside only its own text, or a
    new section next to the chosen one would never be noticed.
    """
    left = {pick.code for pick in leave}
    return codes[-1] in left or any(
        code in left and not any(code in chosen[:-1] for chosen in taken) for code in codes[:-1]
    )


# Blocks -----------------------------------------------------------------------


@dataclass(frozen=True)
class Block:
    kind: str  # "text", "do", "dont" or "list"
    intro: str = ""  # only for "text"
    items: Tuple[str, ...] = ()
    only_a_link: bool = False


def _only_a_link(node):
    links = [link.text() for link in node.walk() if link.tag == "a"]
    return bool(links) and "".join(node.text().split()) == "".join("".join(links).split())


def blocks(pieces, name):
    """The pieces of the section called ``name`` as whole blocks.

    A paragraph keeps every list that follows it, and one that ends in a colon
    also the next paragraph. A Do or Don't label has exactly the one list right
    after it. Anything that does not fit is an error, never a guess.
    """

    def fail(reason):
        raise ReadError(f"in the section {name!r}, {reason}")

    def is_a(tags, index):
        piece = pieces[index] if index < len(pieces) else None
        return isinstance(piece, Node) and _LABEL not in piece.classes and piece.tag in tags

    def items(node):
        found = []
        for child in node.children:
            if isinstance(child, str):
                if child.strip():
                    fail(f"text in a list is not in an entry: {child.strip()!r}")
            elif _left_out(child):
                continue
            elif child.tag in _LISTS:
                found += items(child)
            elif child.text():
                if child.tag != "li":
                    fail(f"a list has a <{child.tag}> in it: {child.text()!r}")
                found.append(child.text())
        return found

    found = []
    at = 0
    may_be_bare = True  # right under the heading, or right after another list
    while at < len(pieces):
        piece = pieces[at]
        at += 1
        if piece is BREAK:
            may_be_bare = False
        elif isinstance(piece, str):
            fail(f"text is not in a paragraph: {piece.strip()!r}")
        elif _LABEL in piece.classes:
            words = piece.text()
            if re.fullmatch(r"do:?", words, re.IGNORECASE):
                kind = "do"
            elif re.fullmatch(r"(don['’]?t|do not):?", words, re.IGNORECASE):
                kind = "dont"
            else:
                fail(f"a label is neither Do nor Don't: {words!r}")
            entries = items(pieces[at]) if is_a(_LISTS, at) else []
            if not entries:
                fail(f"the label {words!r} has no list right after it")
            at += 1
            found.append(Block(kind, items=tuple(entries)))
            may_be_bare = True
        elif piece.tag in _LISTS:
            if not may_be_bare:
                fail("a list has nothing before it that says what it is")
            entries = items(piece)
            if entries:
                found.append(Block("list", items=tuple(entries)))
        elif piece.tag == "p":
            paragraphs = [piece]
            while paragraphs[-1].text().endswith(":") and is_a(("p",), at):
                paragraphs.append(pieces[at])
                at += 1
            entries = []
            while is_a(_LISTS, at):
                entries += items(pieces[at])
                at += 1
            intro = " ".join(paragraph.text() for paragraph in paragraphs)
            if intro.endswith(":") and not entries:
                fail(f"nothing follows {intro!r}")
            link = not entries and len(paragraphs) == 1 and _only_a_link(piece)
            found.append(Block("text", intro, tuple(entries), link))
            may_be_bare = False
        else:
            fail(f"there is a <{piece.tag}>, which cannot be read: {piece.text()[:80]!r}")
    return found


def _sentence(block):
    """An introduction and its list as one text."""
    text = block.intro
    for number, item in enumerate(block.items):
        # "; " between entries, unless they are full sentences.
        text += ("; " if number and text[-1] not in ".!?" else " ") + item
    return text


def steps(found):
    result = []
    for block in found:
        if block.kind == "dont":
            result += [f"Don't: {item}" for item in block.items]
        elif block.kind in ("do", "list"):
            result += block.items
        elif not block.only_a_link:
            result.append(_sentence(block))
    return result


def _video(pieces, base):
    """The address of the first link that is labelled a video."""
    for piece in pieces:
        if isinstance(piece, Node):
            for link in (piece, *piece.walk()):
                if link.tag == "a" and link.text().lower().endswith("(video)"):
                    address = urljoin(base, link.attrs.get("href") or "")
                    if urlsplit(address).scheme in ("http", "https"):
                        return address
    return None


def _activity(path, pieces, ages, url):
    """The section as one activity, titled with its own heading."""
    found = steps(blocks(pieces, _name(path)))
    if not found:
        raise ReadError(f"the section {_name(path)!r} has no text to use")
    item = {"title": path[-1], "age_months": {"from": ages[0], "to": ages[1]}, "steps": found}
    video = _video(pieces, url)
    return {**item, "video_url": video} if video else item


# Milestones -------------------------------------------------------------------

# Guards in case a warning-sign list loses the heading that marks it.
_ADVICE = re.compile(
    r"\b(contact|talk to|speak to|see) (your|a) (gp|doctor|public health)|\bif you notice\b",
    re.IGNORECASE,
)
_WARNING_SIGN = re.compile(r"(does not|doesn['’]t|cannot|can['’]t|loses)\b", re.IGNORECASE)

# What introduces milestones. Anything else is not guessed at: a page's other
# ways of saying it are listed in ``sources.py``, as fingerprints.
_CHILD = r"your? (?:baby|child|toddler)"
_MILESTONE_INTRO = re.compile(
    rf"(?:{_CHILD}|they)"
    r"(?: (?:may|can|might|will)(?: also)?(?: be able to)?)?\s*:",
    re.IGNORECASE,
)
_MILESTONE_SENTENCE = re.compile(
    r"(?P<subject>.{1,60}?)"
    r"(?: (?:may|can|might|will)\b(?!['’]| not\b)|['’]ll\b(?! not\b)| develop\b)",
    re.IGNORECASE,
)


def _plain(words):
    """One spelling for what differs only in case, apostrophe or who the child is."""
    return re.sub(rf"\b{_CHILD}\b", "your baby", words.casefold().replace("’", "'"))


def _unopened(words, openings):
    """``words`` without the listed opening they start with, if they do."""
    parts = words.split()
    for length in range(len(parts) - 1, 0, -1):
        if fingerprint(re.sub(r"\d+", "#", _plain(" ".join(parts[:length])))) in openings:
            return " ".join(parts[length:])
    return words


def _is_known(block, intros=(), subjects=(), openings=()):
    """Whether this block is known to be about milestones.

    ``intros``, ``subjects`` and ``openings``: fingerprints of other whole
    introductions or sentences, of other things a sentence about a milestone may
    open with, and of words that may come before either (numbers written "#").
    """
    if block.kind != "text":
        return block.kind == "list"
    if fingerprint(_plain(block.intro)) in intros:
        return True
    words = _unopened(block.intro, openings)
    if block.items:
        return bool(_MILESTONE_INTRO.fullmatch(words))
    sentence = _MILESTONE_SENTENCE.match(words)
    if not sentence:
        return False
    subject = sentence["subject"]
    return bool(re.fullmatch(rf"{_CHILD}|they", subject, re.IGNORECASE)) or (
        fingerprint(_plain(subject)) in subjects
    )


def _milestones_in(block, name, by, area, label="", **wording):
    """The milestones in one block, or an error if it may be something else."""
    entries = block.items or (block.intro,)
    for words in entries:
        if _WARNING_SIGN.match(words) or _ADVICE.search(words):
            raise ReadError(f"in {name!r}, a warning sign is where milestones should be: {words!r}")
    if not _is_known(block, **wording):
        reason = f"in {name!r}, this is not known to be about milestones: {_sentence(block)!r}"
        if block.kind == "text":
            code = fingerprint(_plain(block.intro))
            reason += f'. If it is, add "{code}" to intros in app/update/sources.py'
        raise ReadError(reason)
    lead = block.intro if block.items else ""
    return [
        {
            "by": by,
            "area": area,
            "title": words[0].upper() + words[1:],
            "description": f"{label} {lead}".strip(),
        }
        for words in entries
    ]


# HSE --------------------------------------------------------------------------


def _hse_sections(text):
    article = parse(text).find(lambda node: "hse-page-content" in node.classes)
    if article is None:
        raise ReadError("the article text was not found")
    return sections(article)


@dataclass(frozen=True)
class HseMilestones:
    """A page with a section for each age and, right below it, one for each area.

    ``expect``: the ages (months) that must have all four areas.
    ``age_headings``: the fingerprint of each form of an age's heading, its
    number written as ``#``, and the months in one of its units.
    ``areas``: the fingerprint of each area heading, and its area.
    ``leave``: sections looked at and not used, named from below the age.
    ``intros``, ``subjects``, ``openings``: see ``_is_known``.
    ``pointers``: fingerprints of the first four words of a paragraph that only
    points to another page.
    """

    url: str
    expect: Tuple[int, ...]
    age_headings: Mapping[str, int]
    areas: Mapping[str, str]
    leave: Tuple[Pick, ...] = ()
    intros: Tuple[str, ...] = ()
    subjects: Tuple[str, ...] = ()
    openings: Tuple[str, ...] = ()
    pointers: Tuple[str, ...] = ()

    def _age(self, heading):
        """The months an age's heading stands for, or None if it is not one."""
        unit = self.age_headings.get(fingerprint(re.sub(r"\d+", "#", heading)))
        numbers = re.findall(r"\d+", heading)
        return int(numbers[0]) * unit if unit and len(numbers) == 1 else None

    def read(self, text):
        found, new = [], []
        ended = False  # medical advice was reached: nothing more at this age
        for path, pieces in _hse_sections(text):
            age = self._age(path[0]) if path else None
            if len(path) == 1:
                ended = False
            if not path or (age is not None and len(path) == 1):
                continue  # Only introduces what is below it.
            area = None
            if age is not None and len(path) == 2:
                area = self.areas.get(fingerprint(path[1]))
            if area is None:
                codes = _codes(path if age is None else path[1:])
                if _has_text(pieces) and not _covered(codes, self.leave):
                    new.append((_name(path), codes[-1]))
                continue
            if ended:
                continue
            for block in blocks(pieces, _name(path)):
                if _ADVICE.search(block.intro):
                    ended = True
                    break
                if block.kind == "text" and not block.items:
                    opening = " ".join(_plain(block.intro).split()[:4])
                    if block.only_a_link or fingerprint(opening) in self.pointers:
                        continue
                found += [
                    {**item, "age_label": path[0]}
                    for item in _milestones_in(
                        block,
                        _name(path),
                        age,
                        area,
                        f"{path[0]}.",
                        intros=self.intros,
                        subjects=self.subjects,
                        openings=self.openings,
                    )
                ]
        have = {(item["by"], item["area"]) for item in found}
        missing = [
            f"{area} at {age} months"
            for age in self.expect
            for area in ALL_AREAS
            if (age, area) not in have
        ]
        if missing:
            raise ReadError(f"milestones are missing: {', '.join(missing[:6])}", new)
        return Reading(found, [], new, [])


@dataclass(frozen=True)
class HseActivities:
    """A page whose sections are things a parent can do.

    ``ages``: the months the page is for.
    ``take``: the sections to use. Each must be there exactly once. An activity's
    title is its heading, as read from the page.
    ``leave``: sections looked at and not used, with everything below them; if
    a section below one is taken, only the text of the entry itself.
    """

    url: str
    ages: Tuple[int, int]
    area: str
    take: Tuple[Pick, ...]
    leave: Tuple[Pick, ...] = ()

    def read(self, text):
        chosen = {pick.code: pick for pick in self.take}
        found = [(path, pieces, _codes(path)) for path, pieces in _hse_sections(text) if path]
        own = [codes[-1] for _, _, codes in found]
        taken = [codes for _, _, codes in found if codes[-1] in chosen]

        def unused(covered):
            return [
                (_name(path), codes[-1])
                for path, pieces, codes in found
                if codes[-1] not in chosen and _has_text(pieces) and not covered(codes)
            ]

        for pick in self.take:
            if own.count(pick.code) != 1:
                problem = "is there more than once" if pick.code in own else "is missing"
                # With a chosen section gone, what is around it may hide its new name.
                left = {entry.code for entry in self.leave}
                raise ReadError(
                    f"the section {pick.label!r} ({pick.code}) {problem}",
                    unused(lambda codes: codes[-1] in left),
                )
        activities = [
            {
                **_activity(path, pieces, chosen[codes[-1]].ages or self.ages, self.url),
                "area": self.area,
            }
            for path, pieces, codes in found
            if codes[-1] in chosen
        ]
        new = unused(lambda codes: _covered(codes, self.leave, taken))
        return Reading([], activities, new, [])


# NHS --------------------------------------------------------------------------

_NHS_VIDEO = "app-brightcove-video"
_NHS_VIDEO_DATE = "app-brightcove-video--date"


_PLAIN_CHARACTERS = str.maketrans(
    {
        **dict.fromkeys("\u2018\u2019\u201b\u2032", "'"),
        **dict.fromkeys("\u201c\u201d\u201f\u2033", '"'),
        **dict.fromkeys("\u2010\u2011\u2012\u2013\u2014\u2015\u2212", "-"),
    }
)


def plain_heading(heading):
    """A heading with straight quotes, simple dashes and single spaces."""
    return " ".join(heading.translate(_PLAIN_CHARACTERS).split())


def _nhs_code(heading, video=False):
    return plain_heading(heading).casefold(), video


class NhsPick(NamedTuple):
    """A section or video of an NHS page, chosen or set aside in ``sources.py``."""

    heading: str  # as on the page, after the headings around it, joined with " > "
    ages: Optional[Tuple[int, int]] = None  # needed for one that is chosen
    # How many headings up from its own the source says the age: 0 is its own,
    # 1 the one above. None: the page gives no age, and ``ages`` is our choice.
    says: Optional[int] = None
    video: bool = False

    @property
    def code(self):
        """What it is matched by, as ``Pick.code`` is elsewhere: here, the words."""
        return _nhs_code(self.heading, self.video)


def _nhs_entry(name, code):
    """How to list a section or video in ``sources.py``."""
    return f"NhsPick({json.dumps(plain_heading(name))}{', video=True' if code[1] else ''})"


def _take_videos(node):
    """Take the video boxes out of ``node``, and return them."""
    found, kept = [], []
    for child in node.children:
        if isinstance(child, Node):
            if _NHS_VIDEO in child.classes:
                found.append(child)
                continue
            found += _take_videos(child)
        kept.append(child)
    node.children = kept
    return found


@dataclass(frozen=True)
class NhsPage:
    """A page of the NHS website: things to do, under headings, and videos.

    ``take``: the sections and videos to use. Each must be there exactly once.
    A section's text is kept as the page has it: each paragraph and each list
    entry is a step of its own, in page order.
    ``leave``: looked at and not used, with everything below.
    ``titled``: start each title with the page's own heading.
    """

    url: str
    take: Tuple[NhsPick, ...]
    leave: Tuple[NhsPick, ...] = ()
    area: Optional[str] = None
    titled: bool = False

    def read(self, text):
        page = parse(text)
        article = page.find(lambda node: node.tag == "article")
        heading = page.find(lambda node: node.tag == "h1")
        if article is None or heading is None:
            raise ReadError("the article text was not found")
        videos = []
        for box in _take_videos(article):
            title = box.find(lambda node: node.tag == "h2")
            if title is None:
                raise ReadError("a video has no heading")
            words = [
                node.text()
                for node in box.walk()
                if node.tag == "p" and _NHS_VIDEO_DATE not in node.parent.classes and node.text()
            ]
            videos.append(((title.text(),), words))
        found = [
            (path, pieces, [_nhs_code(_name(path[:length])) for length in range(1, len(path) + 1)])
            for path, pieces in sections(article)
            if path
        ]
        # A video's code is its own, so a heading alone can never stand in for it.
        found += [(path, words, [_nhs_code(path[0], video=True)]) for path, words in videos]
        is_video = {id(words) for _, words in videos}
        chosen = {pick.code: pick for pick in self.take}
        own = [codes[-1] for _, _, codes in found]
        taken = [codes for _, _, codes in found if codes[-1] in chosen]

        def unused(covered):
            return [
                (_name(path), _nhs_entry(_name(path), codes[-1]))
                for path, pieces, codes in found
                if codes[-1] not in chosen
                and (id(pieces) in is_video or _has_text(pieces))
                and not covered(codes)
            ]

        for pick in self.take:
            if own.count(pick.code) != 1:
                problem = "is there more than once" if pick.code in own else "is missing"
                left = {entry.code for entry in self.leave}
                raise ReadError(
                    f"the {'video' if pick.video else 'section'} {pick.heading!r} {problem}",
                    unused(lambda codes: codes[-1] in left),
                )
        activities = []
        for path, pieces, codes in found:
            pick = chosen.get(codes[-1])
            if not pick:
                continue
            video = id(pieces) in is_video
            words = pieces if video else _verbatim(blocks(pieces, _name(path)))
            if not words:
                raise ReadError(f"the section {_name(path)!r} has no text to use")
            title = f"{heading.text()}: {path[-1]}" if self.titled else path[-1]
            item = {
                "title": title,
                "age_months": {"from": pick.ages[0], "to": pick.ages[1]},
                "age_label": _age_words(path, pick),
                "steps": words,
            }
            if not self.titled:
                item["description"] = " · ".join((heading.text(), *path[:-1]))
            if video:
                item["video_url"] = self.url
            if self.area:
                item["area"] = self.area
            activities.append(item)
        return Reading([], activities, unused(lambda codes: _covered(codes, self.leave, taken)), [])


def _verbatim(found):
    """Each paragraph and list entry as it is, not joined into sentences."""
    result = []
    for block in found:
        if block.kind in ("do", "dont"):
            result += steps([block])
        else:
            if block.intro and not block.only_a_link:
                result.append(block.intro)
            result += block.items
    return result


def _age_words(path, pick):
    """The heading that says the age, or else that the page says none."""
    if pick.says is None:
        who = "babies" if pick.ages[1] <= 12 else "toddlers"
        return f"For {who} (the page gives no age in months)"
    if pick.says >= len(path):
        raise ReadError(f"the section {_name(path)!r} is no longer under the heading with its age")
    heading = path[-1 - pick.says]
    stated = re.search(r"\(([^()]*\d[^()]*)\)$", heading)  # "... (6 to 30 months)"
    return stated[1] if stated else heading


# MedlinePlus ------------------------------------------------------------------


@dataclass(frozen=True)
class MedlineSummary:
    """The summary of a MedlinePlus health topic, which is in the public domain.

    Only that summary is read: the rest of a page may be someone's copyright.
    It is kept whole, as a note to read.
    """

    url: str
    ages: Tuple[int, int]

    def read_note(self, text):
        page = parse(text)
        summary = page.find(lambda node: node.attrs.get("id") == "topic-summary")
        heading = page.find(lambda node: node.tag == "h1")
        if summary is None or heading is None:
            raise ReadError("the topic summary was not found")
        body = []
        for child in summary.children:
            if isinstance(child, str):
                if child.strip():
                    raise ReadError(f"text in the summary is not in a paragraph: {child.strip()!r}")
                continue
            if child.tag == "ul":
                entries = [node.text() for node in child.walk() if node.tag == "li" and node.text()]
                if entries:
                    body.append(entries)
            elif child.tag in ("p", "h2", "h3", "h4"):
                if child.text():
                    body.append(child.text())
            else:
                raise ReadError(f"there is a <{child.tag}> in the summary, which cannot be read")
        if not body:
            raise ReadError("the topic summary is empty")
        return {
            "title": heading.text(),
            "age_months": {"from": self.ages[0], "to": self.ages[1]},
            "body": body,
        }


# CDC --------------------------------------------------------------------------


def _under_milestones(path):
    return any(map(_cdc_area, path))


def _cdc_area(heading):
    words = heading.lower()
    if "milestones" in words:
        for area, clues in (
            ("social", ("social",)),
            ("language", ("communication", "language")),
            ("cognitive", ("cognitive", "problem-solving")),
            ("movement", ("motor", "movement", "physical")),
        ):
            if any(clue in words for clue in clues):
                return area
    return None


@dataclass(frozen=True)
class CdcChecklist:
    """One "Milestones by N" page: four milestone lists and a list of tips.

    Written without sight of the real pages: CDC refused automated access.
    A section is named here without the page's title, each heading in the form
    ``shape`` gives, so that one entry serves every age.
    ``tips``: the names the tips section may have.
    ``leave``: sections looked at and not used, with everything below them.
    """

    url: str
    age: int
    until: int
    tips: Tuple[Pick, ...] = ()
    leave: Tuple[Pick, ...] = ()

    def read(self, text):
        page = parse(text)
        main = page.find(lambda node: node.tag == "main") or page
        page_titles = {node.text() for node in main.walk() if node.tag == "h1"}
        tips = {pick.code for pick in self.tips}
        milestones, activities, new, left_out = [], [], [], []
        areas = []
        skipped = {}
        for path, pieces in sections(main, skipped, _under_milestones):
            if not path or (len(path) == 1 and path[0] in page_titles):
                continue  # Only introduces what is below it.
            name = _name(path)
            below = path[1:] if path[0] in page_titles else path
            codes = _codes([shape(heading) for heading in below])
            area = _cdc_area(path[-1])
            if area:
                if area in areas:
                    raise ReadError(f"there is more than one section of {area} milestones")
                areas.append(area)
                milestones += self._section(pieces, name, area, left_out)
            elif len(below) == 1 and codes[-1] in tips:
                activities.append(_activity(path, pieces, (self.age, self.until), self.url))
            elif _has_text(pieces) and not _covered(codes, self.leave):
                new.append((name, codes[-1]))
            # A milestone section is read even if listed in ``leave``.
            if _under_milestones(path) and (area or not _covered(codes, self.leave)):
                words = filter(None, map(_skipped_words, skipped.get(id(pieces), [])))
                left_out += [(name, text) for text in words]
        missing = [area for area in ALL_AREAS if area not in {m["area"] for m in milestones}]
        if missing:
            raise ReadError(f"no {', '.join(missing)} milestones found", new)
        if len(activities) != 1:
            raise ReadError(f"found {len(activities)} sections of tips and activities, expected one", new)
        return Reading(milestones, activities, new, left_out)

    def _section(self, pieces, name, area, left_out):
        """The milestones of one section, from every block in it.

        A block that is not known to be about milestones is added to
        ``left_out``; so is everything from medical advice on.
        """
        found, unread = [], []
        ended = False
        follows = True  # a list with no words of its own goes with what is before it
        for block in blocks(pieces, name):
            ended = ended or bool(_ADVICE.search(block.intro))
            taken = not ended and not block.only_a_link and _is_known(block)
            taken = taken and (block.kind != "list" or follows)
            if taken:
                found += _milestones_in(block, name, self.age, area)
            else:
                unread.append("; ".join(steps([block])) or block.intro)
            follows = taken
        if not found:
            what = f": {unread[0]!r}" if unread else ""
            raise ReadError(f"in {name!r}, nothing is known to be about milestones{what}")
        left_out += [(name, words) for words in unread]
        return found
