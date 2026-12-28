"""The source updater. Every page here is made up; nothing touches the network."""

import ast
import json
import re
import tempfile
import unittest
from dataclasses import replace
from datetime import date
from pathlib import Path
from unittest import mock

from app.application import App
from app.content import CONTENT_DIR, load_content
from app.update import fetch, run, sources
from app.update.fetch import CLIENT_NAME, Fetcher, FetchError, SiteRefused
from app.update.page import parse
from app.update.readers import (
    CdcChecklist,
    HseActivities,
    HseMilestones,
    NhsPage,
    Pick,
    ReadError,
    blocks,
    fingerprint,
    sections,
    shape,
    steps,
)
from app.update.sources import SITES, Site

AREA_HEADINGS = ("Wiggling", "Chatter", "Friendliness", "Puzzling")
AREAS = dict(zip(map(fingerprint, AREA_HEADINGS), ("movement", "language", "social", "cognitive")))
AGE_HEADINGS = {fingerprint("Up to # months"): 1, fingerprint("Up to # years"): 12}
MEDICAL = "If something seems wrong"
POINTERS = (fingerprint("read on to find"),)


def picks(*entries):
    """``Pick`` for each name, or ``(name, ages)``; labelled "part 1" and on."""
    found = []
    for number, entry in enumerate(entries, 1):
        name, ages = (entry, None) if isinstance(entry, str) else entry
        found.append(Pick(f"part {number}", fingerprint(name), ages))
    return tuple(found)


def milestones_reader(expect, **options):
    options.setdefault("leave", picks(MEDICAL))
    return HseMilestones(
        MILESTONES_URL,
        expect=expect,
        age_headings=AGE_HEADINGS,
        areas=AREAS,
        pointers=POINTERS,
        **options,
    )


def page(article):
    return f"""<!doctype html><html><head><script>var x = "<li>no</li>";</script></head><body>
<nav><ul><li>Menu</li></ul></nav>
<main><div class="hse-page-content">{article}</div>
<aside><h2>More in</h2><ul><li>Another page</li></ul></aside></main></body></html>"""


def age_section(age, mark="", areas=AREA_HEADINGS):
    parts = "".join(f"<h3>{area}</h3><p>Your baby may:</p><ul><li>wave {age} {area[:5]}{mark}</li></ul>" for area in areas)
    return f"""<details><summary><span> Up to {age} </span></summary><div>
<p>Made-up words about this age.</p>{parts}
<p>Read on to find <a href="/x">more</a></p>
<h2>{MEDICAL}</h2><p>Contact your GP if your baby:</p><ul><li>does not wave</li></ul>
</div></details>"""


def milestones_page(*ages, mark=""):
    return page(
        "<div class='hse-care-card'><h3>Social advice</h3><ul><li>care card text</li></ul></div>"
        + "".join(age_section(age, mark) for age in ages)
    )


ACTIVITIES_PAGE = page(
    """<p>Introduction.</p>
<h2>Humming time</h2><h3 class="hse-do-dont-list__label">Do</h3><ul><li><svg><title>tick</title></svg><p>hum a tune</p></li></ul>
<h3 class="hse-do-dont-list__label">Don't</h3><ul><li><p>rush</p></li></ul>
<h2>Spoon games</h2><p>Some ideas.</p>
<details><summary>Spoon in a tin</summary><div><p>Put a spoon in a tin.</p>
<p><a href="https://example.org/v">The tin game (video)</a></p></div></details>
<h2>For bigger ones</h2><h3>Sock pairs</h3><p>Match the socks.</p>
<h2>Worries</h2><p>Ring someone.</p>"""
)

CDC_TITLE = "A made-up page for 6 months"
CDC_TIPS = "Fun for a 6-month-old"
CDC_PAGE = f"""<html><body><main><h1>{CDC_TITLE}</h1>
<h2>Made-up social milestones</h2><ul><li>Made-up social</li></ul>
<h2>Made-up language milestones</h2><ul><li>Made-up language</li></ul>
<h2>Made-up cognitive milestones</h2><ul><li>Made-up thinking</li></ul>
<h2>Made-up movement milestones</h2><ul><li>Made-up movement</li></ul>
<p>Ask a helper:</p><ul><li>Not a milestone</li></ul>
<h2>{CDC_TIPS}</h2><ul><li>Made-up tip one.</li><li>Made-up tip two.</li></ul>
<h2>Elsewhere</h2><ul><li>A link</li></ul></main></body></html>"""

MILESTONES_URL = "https://health.example/milestones/"
ACTIVITIES_URL = "https://health.example/activities/"
CDC_URL = "https://first.example/6-months.html"


def cdc_reader(**options):
    options.setdefault("tips", (Pick("tips", fingerprint(shape(CDC_TIPS))),))
    return CdcChecklist(CDC_URL, age=6, until=8, **options)


FIRST = Site("cdc", "First source", (cdc_reader(),))
SECOND = Site(
    "hse",
    "Second source",
    (
        milestones_reader((2, 4)),
        HseActivities(
            ACTIVITIES_URL,
            ages=(0, 12),
            area="language",
            take=picks(
                "Humming time",
                "Spoon games > Spoon in a tin",
                ("For bigger ones > Sock pairs", (36, 60)),
            ),
            leave=picks("Spoon games", "Worries"),
        ),
    ),
)
TWO = (FIRST, SECOND)


class FakeWeb:
    """Stands in for ``fetch.send``: ``{url: text, status or exception}``."""

    def __init__(self, pages=None):
        self.pages = {
            MILESTONES_URL: milestones_page("2 months", "4 months"),
            ACTIVITIES_URL: ACTIVITIES_PAGE,
            CDC_URL: CDC_PAGE,
        }
        self.pages.update(pages or {})
        self.asked = []

    def __call__(self, url):
        self.asked.append(url)
        answer = self.pages.get(url, 404)
        if isinstance(answer, BaseException):
            raise answer
        if isinstance(answer, tuple):
            return answer
        if isinstance(answer, int):
            return answer, {}, b""
        return 200, {"Content-Type": "text/html; charset=utf-8"}, answer.encode()


def fetcher(web, **options):
    options.setdefault("sleep", lambda seconds: None)
    return Fetcher(send=web, **options)


class UpdateTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.data = Path(folder.name)
        self.target = self.data / run.FOLDER / run.FILE
        self.said = []

    def update(self, web=None, sites=(SECOND,), day=date(2025, 3, 14)):
        self.said = []
        return run.update(self.data, sites, fetcher(web or FakeWeb()), day, self.said.append)

    def fetched(self):
        return load_content(self.target.parent)

    def assert_said(self, *texts):
        for text in texts:
            self.assertIn(text, "\n".join(self.said))

    def test_milestones_and_activities_are_saved_with_their_source(self):
        self.assertTrue(self.update())
        content = self.fetched()
        self.assertEqual(8, len(content.milestones))
        first = content.milestones[0]
        self.assertEqual("Wave 2 months Chatt", [m for m in content.milestones if m.area == "language"][0].title)
        self.assertEqual("Up to 2 months. Your baby may:", first.description)
        self.assertEqual({(0, 2), (2, 4)}, {(m.age.start, m.age.end) for m in content.milestones})
        for item in content.milestones + content.activities:
            self.assertEqual(("Second source", "2025-03-14"), (item.source.name, item.source.fetched.isoformat()))
            self.assertFalse(item.sample)
        self.assertEqual({MILESTONES_URL}, {m.source.url for m in content.milestones})
        self.assertEqual({ACTIVITIES_URL}, {a.source.url for a in content.activities})

    def test_warning_signs_and_page_furniture_are_not_milestones(self):
        self.update()
        text = self.target.read_text()
        for unwanted in ("does not", "Contact your", "care card", "Read on", "Menu", "Another page", "Made-up words"):
            self.assertNotIn(unwanted, text)

    def test_activities_keep_their_steps_video_and_age(self):
        self.update()
        activities = {a.title: a for a in self.fetched().activities}
        self.assertEqual({"Humming time", "Spoon in a tin", "Sock pairs"}, set(activities))
        self.assertEqual(("hum a tune", "Don't: rush"), activities["Humming time"].steps)
        box = activities["Spoon in a tin"]
        self.assertEqual((("Put a spoon in a tin.",), "https://example.org/v"), (box.steps, box.video_url))
        self.assertEqual((36, 60), (activities["Sock pairs"].age.start, activities["Sock pairs"].age.end))
        self.assertEqual((0, 12, "language"), (box.age.start, box.age.end, box.area))

    def test_a_section_nobody_has_looked_at_is_named_and_not_saved(self):
        self.update()
        self.assertNotIn("New on", "\n".join(self.said))
        more = "<h2>Things to look for</h2><h3>Every day</h3><p>Is very quiet.</p>"
        web = FakeWeb({ACTIVITIES_URL: ACTIVITIES_PAGE.replace("<h2>Spoon", more + "<h2>Spoon")})
        self.assertTrue(self.update(web))
        code = fingerprint("Things to look for > Every day")
        self.assertIn(
            f"New on {ACTIVITIES_URL}, not used: Things to look for > Every day. "
            f'Add it to app/update/sources.py as "{code}".',
            self.said,
        )
        self.assertNotIn("quiet", self.target.read_text())

    def test_the_code_given_for_a_new_section_picks_it_and_its_title_comes_from_the_page(self):
        more = "<h2>Peekaboo behind a cloth</h2><p>Hide.</p>"
        web = FakeWeb({ACTIVITIES_URL: ACTIVITIES_PAGE.replace("<h2>Spoon", more + "<h2>Spoon")})
        self.update(web)
        code = re.search(r'as "([0-9a-f]+)"', "\n".join(self.said))[1]
        milestones, activities = SECOND.pages
        reader = replace(activities, take=(*activities.take, Pick("my own words", code)))
        self.assertTrue(self.update(web, (Site("hse", "Second source", (milestones, reader)),)))
        self.assertIn("Peekaboo behind a cloth", {a.title for a in self.fetched().activities})
        self.assertNotIn("my own words", self.target.read_text())
        self.assertNotIn("part 1", self.target.read_text())

    def test_blocks_left_out_of_milestones_are_said(self):
        self.assertTrue(self.update(sites=(FIRST,)))
        self.assert_said(
            f"Left out on {CDC_URL}, under {CDC_TITLE} > Made-up movement milestones, not saved: "
            "Ask a helper: Not a milestone"
        )
        self.assertNotIn("Not a milestone", self.target.read_text())

    def test_running_again_refreshes_everything_and_keeps_ids(self):
        self.update()
        before = {item.id for item in self.fetched().milestones}
        changed = milestones_page("2 months", "4 months", "5 months")
        self.assertTrue(self.update(FakeWeb({MILESTONES_URL: changed}), day=date(2025, 3, 21)))
        content = self.fetched()
        self.assertEqual(12, len(content.milestones))
        self.assertLess(before, {item.id for item in content.milestones})
        self.assertEqual({date(2025, 3, 21)}, {a.source.fetched for a in content.activities})
        self.update(FakeWeb({MILESTONES_URL: milestones_page("2 months", "4 months", mark="!")}))
        self.assertTrue(all(m.title.endswith("!") for m in self.fetched().milestones))
        self.assertEqual([self.target], list(self.target.parent.iterdir()))

    def test_a_failed_or_partial_fetch_keeps_the_last_good_content(self):
        self.update()
        good = self.target.read_bytes()
        one_area_short = page(age_section("2 months") + age_section("4 months", areas=AREA_HEADINGS[:3]))
        unmarked_warning = milestones_page("2 months", "4 months").replace(
            f"<h2>{MEDICAL}</h2><p>Contact your GP if your baby:</p>", ""
        )
        def missing(number, name):
            return f"'part {number}' ({fingerprint(name)}) is missing"

        broken = {
            "server error": (MILESTONES_URL, 500, "HTTP 500"),
            "no network": (MILESTONES_URL, OSError("network is down"), "network is down"),
            "cut off": (ACTIVITIES_URL, ACTIVITIES_PAGE[:300], "incomplete"),
            "page gone": (ACTIVITIES_URL, 404, "HTTP 404"),
            "age missing": (MILESTONES_URL, milestones_page("2 months"), "at 4 months"),
            "area missing": (MILESTONES_URL, one_area_short, "cognitive at 4 months"),
            "few activities": (ACTIVITIES_URL, page("<h2>One</h2><p>Only.</p>"), missing(1, "Humming time")),
            "section moved": (
                ACTIVITIES_URL,
                ACTIVITIES_PAGE.replace("<h2>Spoon games</h2>", "<h2>Other</h2>"),
                missing(2, "Spoon games > Spoon in a tin"),
            ),
            "section twice": (
                ACTIVITIES_URL,
                ACTIVITIES_PAGE.replace("<h2>Spoon", "<h2>Humming time</h2><p>Sing.</p><h2>Spoon"),
                f"'part 1' ({fingerprint('Humming time')}) is there more than once",
            ),
            "section empty": (
                ACTIVITIES_URL,
                ACTIVITIES_PAGE.replace("<p>Match the socks.</p>", ""),
                "'For bigger ones > Sock pairs' has no text",
            ),
            "odd layout in a section": (
                ACTIVITIES_URL,
                ACTIVITIES_PAGE.replace("<p>Match the socks.</p>", "<table><tr><td>Match</td></tr></table>"),
                "'For bigger ones > Sock pairs', there is a <table>",
            ),
            "new layout": (MILESTONES_URL, "<html><body>New</body></html>", "article text was not found"),
            "warning heading gone": (MILESTONES_URL, unmarked_warning, "a warning sign"),
        }
        for name, (url, answer, reason) in broken.items():
            with self.subTest(name):
                self.assertFalse(self.update(FakeWeb({url: answer})))
                self.assertEqual(good, self.target.read_bytes())
                self.assert_said("FAILED, Second source", url, reason, "Kept the last good content")

    def test_a_renamed_section_is_named_with_its_new_code(self):
        renamed = ACTIVITIES_PAGE.replace("<h2>Spoon games</h2>", "<h2>Other</h2>")
        self.assertFalse(self.update(FakeWeb({ACTIVITIES_URL: renamed})))
        self.assert_said(f'Other > Spoon in a tin. Add it to app/update/sources.py as "{fingerprint("Other > Spoon in a tin")}"')

    def test_a_malformed_link_or_redirect_is_a_plain_failure_that_keeps_the_content(self):
        self.update()
        good = self.target.read_bytes()
        bad = "http://[not-an-address"
        for name, answer in {
            "video link": ACTIVITIES_PAGE.replace("https://example.org/v", bad),
            "redirect": (302, {"Location": bad}, b""),
        }.items():
            with self.subTest(name):
                self.assertFalse(self.update(FakeWeb({ACTIVITIES_URL: answer})))
                self.assertEqual(good, self.target.read_bytes())
                failed = [line for line in self.said if line.startswith("FAILED, Second source: ")]
                self.assertEqual(1, len(failed), self.said)
                self.assertIn(ACTIVITIES_URL, failed[0])
                self.assert_said("Kept the last good content")

    def test_content_the_app_would_refuse_is_not_saved(self):
        self.update()
        good = self.target.read_bytes()
        unnamed = Site("hse", " ", SECOND.pages)
        self.assertFalse(self.update(sites=(unnamed,)))
        self.assertEqual(good, self.target.read_bytes())
        self.assert_said("source name must be text")
        self.assertEqual([self.target], list(self.target.parent.iterdir()))

    def names(self):
        content = self.fetched()
        return {item.source.name for item in (*content.milestones, *content.activities)}

    def test_every_source_is_used_and_saved_together(self):
        self.assertTrue(self.update(sites=TWO))
        self.assertEqual({"First source", "Second source"}, self.names())
        self.assertEqual(12, len(self.fetched().milestones))
        self.assertEqual([self.target], list(self.target.parent.iterdir()))

    def test_a_refusal_is_reported_respected_and_the_other_sources_still_used(self):
        web = FakeWeb({"https://first.example/robots.txt": 403})
        self.assertFalse(self.update(web, TWO))
        self.assertEqual(
            ["https://first.example/robots.txt"],
            [url for url in web.asked if "first.example" in url],
        )
        self.assert_said("FAILED, First source", "first.example refuses automated access", "HTTP 403")
        self.assertEqual({"Second source"}, self.names())

    def test_a_source_that_fails_keeps_its_own_content_while_the_others_refresh(self):
        self.update(sites=TWO)
        self.assertFalse(self.update(FakeWeb({CDC_URL: 500}), TWO, day=date(2025, 3, 21)))
        self.assert_said("HTTP 500", "Kept the last good content from First source.")
        fetched = {item.source.name: item.source.fetched for item in self.fetched().milestones}
        self.assertEqual({"First source": date(2025, 3, 14), "Second source": date(2025, 3, 21)}, fetched)
        self.assertEqual(12, len(self.fetched().milestones))

    def test_when_every_source_fails_the_file_is_left_untouched(self):
        self.update(sites=TWO)
        good = self.target.read_bytes()
        broken = FakeWeb({CDC_URL: 500, MILESTONES_URL: 500})
        self.assertFalse(self.update(broken, TWO, day=date(2025, 3, 21)))
        self.assertEqual(good, self.target.read_bytes())
        self.assert_said("Nothing was updated. The last good content was kept.")

    def test_a_source_joins_when_it_works_again(self):
        self.assertFalse(self.update(FakeWeb({CDC_URL: 500}), TWO))
        self.assert_said("There is no content from First source yet.")
        self.assertTrue(self.update(sites=TWO))
        self.assertEqual({"First source", "Second source"}, self.names())

    def test_when_every_source_fails_the_reasons_are_given(self):
        self.assertFalse(self.update(FakeWeb({CDC_URL: 500, MILESTONES_URL: 500}), TWO))
        self.assertFalse(self.target.exists())
        self.assert_said("FAILED, First source", "FAILED, Second source", "no fetched content yet")

    def test_the_app_shows_what_was_fetched(self):
        self.update()
        app = App(self.data)
        shipped = load_content(CONTENT_DIR)
        self.assertEqual(len(shipped.milestones) + 8, len(app.content.milestones))
        body = app.handle("GET", "/milestones").body.decode()
        for text in ("Wave 4 months Frien", "Second source", MILESTONES_URL, "2025-03-14"):
            self.assertIn(text, body)
        self.assertIn("Spoon in a tin", app.handle("GET", "/ideas").body.decode())

    def test_the_command_writes_to_the_given_data_folder(self):
        with mock.patch.object(run, "update", return_value=False) as update:
            self.assertEqual(1, run.main(["--data-dir", str(self.data)]))
        update.assert_called_once_with(str(self.data))
        with mock.patch.dict("os.environ", {"APP_DATA_DIR": str(self.data)}):
            with mock.patch.object(run, "update", return_value=True) as update:
                self.assertEqual(0, run.main([]))
        update.assert_called_once_with(str(self.data))


DO = '<h3 class="hse-do-dont-list__label">Do</h3>'
DONT = '<h3 class="hse-do-dont-list__label">Don\'t</h3>'


def bullets(*entries):
    return "<ul>" + "".join(f"<li><p>{entry}</p></li>" for entry in entries) + "</ul>"


def tree(body):
    return parse(f"<div>{body}</div>")


class SectionsTest(unittest.TestCase):
    def names(self, body):
        """``{path: text of its pieces}``; ``/`` marks where an expander was."""
        return [
            (" > ".join(path), " ".join("/" if p is None else p if isinstance(p, str) else p.text() for p in pieces))
            for path, pieces in sections(tree(body))
        ]

    def test_paths_follow_the_headings_through_boxes_and_expanders(self):
        self.assertEqual(
            [("", "intro"), ("A", "a / / again"), ("A > S", "s"), ("A > S > In", "in"), ("A > B", "b"), ("C", "c")],
            self.names(
                "<p>intro</p><section><div><h2>A</h2></div></section><div><p>a</p></div>"
                "<details><summary> S </summary><div><p>s</p><h2>In</h2><p>in</p></div></details>"
                "<p>again</p><h4>B</h4><p>b</p><h2>C</h2><p>c</p>"
            ),
        )

    def test_page_furniture_is_left_out(self):
        self.assertEqual(
            [("", ""), ("A", "a")],
            self.names(
                "<h2>A</h2><nav>x</nav><aside><h2>x</h2></aside><figure>x</figure><script>x</script>"
                "<div class='hse-care-card--urgent'><h3>x</h3></div><div class='hse-video'>x</div><p>&nbsp;</p><p>a</p>"
            ),
        )

    def test_a_heading_is_found_inside_an_unclosed_paragraph_or_another_element(self):
        for body in ("<h2>A</h2><p>a<h2>B</h2><p>b</p>", "<h2>A</h2><p>a</p><article><h2>B</h2><p>b</p></article>"):
            with self.subTest(body):
                self.assertEqual([("", ""), ("A", "a"), ("B", "b")], self.names(body))


class BlocksTest(unittest.TestCase):
    WARNING = "Contact a doctor if your child:"

    def steps(self, body):
        (_, pieces), = sections(tree(body))
        return steps(blocks(pieces, "Chatting"))

    def test_an_introduction_and_its_list_are_one_step(self):
        signs = bullets("is quiet", "falls over")
        both = "is quiet; falls over"
        for name, (body, step) in {
            "a warning": (f"<p>{self.WARNING}</p>{signs}", f"{self.WARNING} {both}"),
            "other wording": (f"<p>Ring the nurse if</p>{signs}", f"Ring the nurse if {both}"),
            "as a link": (f"<p><a href='/x'>{self.WARNING}</a></p>{signs}", f"{self.WARNING} {both}"),
            "in separate boxes": (
                f"<div><p>{self.WARNING}</p></div><section><div>{signs}</div></section>",
                f"{self.WARNING} {both}",
            ),
            "two lists": (
                f"<p>{self.WARNING}</p>{signs}<ol><li>cries</li></ol>",
                f"{self.WARNING} {both}; cries",
            ),
            "two introductions": (
                f"<p>{self.WARNING}</p><p>is under 2 and:</p>{signs}",
                f"{self.WARNING} is under 2 and: {both}",
            ),
            "an empty paragraph between": (
                f"<p>{self.WARNING}</p><p>&nbsp;</p>{signs}",
                f"{self.WARNING} {both}",
            ),
            "full sentences": ("<p>Try this:</p>" + bullets("Sit.", "Sing."), "Try this: Sit. Sing."),
            "a list inside an entry": (
                f"<p>{self.WARNING}</p><ul><li>is quiet<ul><li>at night</li></ul></li><li>cries</li></ul>",
                f"{self.WARNING} is quiet at night; cries",
            ),
        }.items():
            with self.subTest(name):
                self.assertEqual(["Hum.", step, "Sing."], self.steps(f"<p>Hum.</p>{body}<p>Sing.</p>"))

    def test_only_a_link_without_a_list_is_left_out(self):
        self.assertEqual(["Hum."], self.steps("<p>Hum.</p><p><a href='/x'>Read more</a></p>"))
        self.assertEqual(["Read this: More"], self.steps("<p>Read this:</p><p><a href='/x'>More</a></p>"))

    def test_what_does_not_fit_is_an_error_naming_the_section(self):
        expander = "<details><p>Hum.</p></details>"
        for name, (body, reason) in {
            "label, then text": (DONT + "<p>rush</p>", "no list right after it"),
            "label, then an expander": (DONT + expander + bullets("rush"), "no list right after it"),
            "label, then an empty list": (DONT + "<ul></ul>" + bullets("rush"), "no list right after it"),
            "unknown label": (DO.replace("Do<", "Avoid<") + bullets("rush"), "neither Do nor Don't"),
            "nothing after a colon": ("<p>Contact your GP if:</p>", "nothing follows"),
            "a label after a colon": ("<p>Try:</p>" + DO + bullets("hum"), "nothing follows"),
            "an expander after a colon": ("<p>Try:</p>" + expander + bullets("hum"), "nothing follows"),
            "a list after an expander": ("<p>Contact your GP if</p>" + expander + bullets("hum"), "nothing before it"),
            "loose text": ("<div>Contact your GP if</div>" + bullets("is quiet"), "not in a paragraph"),
            "a list in an unclosed paragraph": ("<p>Contact your GP if<ul><li>is quiet</ul>", "not in a paragraph"),
            "loose text in a list": ("<ul>Never<li>rush</li></ul>", "not in an entry"),
            "a table": ("<table><tr><td>rush</td></tr></table>", "<table>"),
            "a quotation": ("<blockquote>rush</blockquote>", "<blockquote>"),
        }.items():
            with self.subTest(name):
                with self.assertRaisesRegex(ReadError, "'Chatting'.*" + reason):
                    self.steps(body)


class HseActivitiesReaderTest(unittest.TestCase):
    def reader(self, *take, leave=()):
        return HseActivities(
            ACTIVITIES_URL, ages=(0, 12), area="language", take=picks(*take), leave=picks(*leave)
        )

    def read(self, article, *take):
        """``{title: steps}`` of a made-up page."""
        found = self.reader(*take).read(page(article)).activities
        self.assertEqual(len(found), len({item["title"] for item in found}))
        return {item["title"]: item["steps"] for item in found}

    def test_only_the_list_of_a_dont_label_is_marked(self):
        dont = DONT + bullets("rush", "shout")
        marked = ["Don't: rush", "Don't: shout"]
        cases = {
            "Do after Don't": (dont + DO + bullets("hum"), marked + ["hum"]),
            "plain list after Don't": (dont + bullets("clap"), marked + ["clap"]),
            "text and a list after Don't": (dont + "<p>Try:</p>" + bullets("clap"), marked + ["Try: clap"]),
            "Do and a plain list after Don't": (
                dont + DO + bullets("hum") + bullets("clap"),
                marked + ["hum", "clap"],
            ),
            "two pairs": (
                DO + bullets("hum") + dont + DO + bullets("sing") + DONT + bullets("push"),
                ["hum"] + marked + ["sing", "Don't: push"],
            ),
            "each list in its own box": (
                f"<div><div>{DONT}</div><div>{bullets('rush')}</div></div><div>{DO}{bullets('hum')}</div>",
                ["Don't: rush", "hum"],
            ),
            "a list inside the Don't list": (DONT + "<ul><li>rush</li><ul><li>shout</li></ul></ul>", marked),
            "Do not": (DONT.replace("Don't", "Do not") + bullets("rush"), ["Don't: rush"]),
            "curly Don’t": (DONT.replace("Don't", "Don’t") + bullets("rush"), ["Don't: rush"]),
        }
        for name, (article, steps) in cases.items():
            with self.subTest(name):
                self.assertEqual({"Chatting": steps}, self.read("<h2>Chatting</h2>" + article, "Chatting"))
                expander = f"<details><summary>Chatting</summary>{article}</details>"
                self.assertEqual({"Chatting": steps}, self.read("<h2>Ideas</h2>" + expander, "Ideas > Chatting"))

    def test_a_label_without_a_clear_list_is_an_error(self):
        for name, article in {
            "text instead of a list": DONT + "<p>rush</p>",
            "nothing": DONT + "<h2>Next</h2><p>Hum.</p>",
            "nothing at the end of the page": "<p>Hum.</p>" + DONT,
            "nothing in an expander": f"<details><summary>One</summary><p>Hum.</p>{DONT}</details>",
            "both labels before both lists": DO + DONT + bullets("hum") + bullets("rush"),
            "unknown label": DO.replace("Do<", "Avoid<") + bullets("rush"),
        }.items():
            take = ("Chatting", "Chatting > One") if "expander" in name else ("Chatting",)
            with self.subTest(name), self.assertRaisesRegex(ReadError, "label"):
                self.read("<h2>Chatting</h2><p>Sing.</p>" + article, *take)

    def test_nothing_under_a_concerns_heading_is_an_activity(self):
        signs = "<p>Is very quiet.</p>" + bullets("never looks up")
        subheading = "<h3>Signs to look for</h3>" + signs
        expander = f"<details><summary>Signs to look for</summary>{signs}</details>"
        inner_h2 = f"<details><summary>More</summary><h2>Signs to look for</h2>{signs}</details>"
        for title in ("Worries", "If something seems wrong", "Going backwards", "A quiet child"):
            for name, article in {
                "subheading": f"<h2>{title}</h2>{subheading}",
                "expander": f"<h2>{title}</h2>{expander}",
                "both, and text after": f"<h2>{title}</h2><p>Hello.</p>{subheading}{expander}{signs}",
                "h2 inside an expander": f"<h2>{title}</h2>{inner_h2}{signs}",
                "expander under an h3": f"<h2>Help</h2><h3>{title}</h3>{expander}{signs}",
                "expander with the title": f"<h2>Help</h2><details><summary>{title}</summary>"
                f"<h2>Signs to look for</h2>{signs}{subheading}</details>",
                "labels without a list": f"<h2>{title}</h2>{subheading}{DONT}<p>wait</p>",
            }.items():
                with self.subTest(title=title, layout=name):
                    around = "<h2>Before</h2><p>Hum.</p>", "<h2>After</h2><h3>Clapping</h3><p>Clap.</p>"
                    text = page(article.join(around))
                    take = "Before", "After > Clapping"
                    _, found, new, _ = self.reader(*take).read(text)
                    self.assertEqual(
                        [("Before", ["Hum."]), ("Clapping", ["Clap."])],
                        [(item["title"], item["steps"]) for item in found],
                    )
                    self.assertTrue(new)
                    self.assertTrue(all(title in section for section, _ in new), new)
                    left = "Help" if "<h2>Help" in article else title
                    self.assertEqual([], self.reader(*take, leave=(left,)).read(text).new)

    def test_a_warning_in_a_chosen_section_keeps_its_introduction(self):
        warning = "<p>Contact a doctor if your child:</p>" + bullets("never hums back", "is quiet")
        self.assertEqual(
            {"Chatting": ["Hum.", "Contact a doctor if your child: never hums back; is quiet"]},
            self.read("<h2>Chatting</h2><p>Hum.</p>" + warning, "Chatting"),
        )

    def test_an_odd_layout_in_a_section_that_is_not_chosen_is_no_error(self):
        for odd in ("<table><tr><td>x</td></tr></table>", DONT, "<p>Try:</p>", "loose", "<ul>x</ul>"):
            with self.subTest(odd):
                article = f"{odd}<h2>Chatting</h2><p>Hum.</p><h2>Other</h2>{odd}"
                self.assertEqual({"Chatting": ["Hum."]}, self.read(article, "Chatting"))

    def test_leaving_a_section_does_not_hide_new_ones_beside_a_chosen_one(self):
        games = "<h2>Games</h2><p>Some games.</p><h3>Box</h3><p>Hide.</p>"
        reader = self.reader("Games > Box", leave=("Games",))
        self.assertEqual([], reader.read(page(games)).new)
        self.assertEqual(
            [("Games > Bag", fingerprint("Games > Bag"))],
            reader.read(page(games + "<h3>Bag</h3><p>Guess.</p>")).new,
        )


class HseMilestonesReaderTest(unittest.TestCase):
    LIST = "<p>Your baby may:</p><ul><li>wave 2 months Wiggl</li></ul>"

    def read(self, replacement=LIST, more="", **options):
        """The page for 2 months with its first milestone list replaced."""
        text = milestones_page("2 months").replace(self.LIST, replacement + more, 1)
        return milestones_reader((2,), **options).read(text)

    def titles(self, *args, **options):
        return [m["title"] for m in self.read(*args, **options)[0] if m["area"] == "movement"]

    def test_known_introductions_are_accepted(self):
        for intro in (
            "Your baby:",
            "They may also:",
            "They might be able to:",
            "Watch how your child:",
        ):
            with self.subTest(intro):
                found = self.read(f"<p>{intro}</p>" + bullets("roll"), openings=(fingerprint("watch how"),))[0]
                self.assertIn(("Roll", f"Up to 2 months. {intro}"), [(m["title"], m["description"]) for m in found])
        self.assertEqual(["Roll"], self.titles(bullets("roll")))
        for sentence in ("Your baby will roll.", "They’ll roll.", "Watch how your baby can roll."):
            with self.subTest(sentence):
                found = self.titles(f"<p>{sentence}</p>", openings=(fingerprint("watch how"),))
                self.assertEqual([sentence], found)

    def test_unknown_wording_is_named_with_the_code_that_would_accept_it(self):
        for text in ("<p>Watch them:</p>" + bullets("roll"), "<p>Some babies roll.</p>"):
            with self.subTest(text):
                with self.assertRaisesRegex(ReadError, 'add "[0-9a-f]+" to intros') as raised:
                    self.read(text)
                code = re.search(r'add "([0-9a-f]+)"', str(raised.exception))[1]
                self.assertEqual(1, len(self.titles(text, intros=(code,))))

    def test_words_before_an_introduction_are_accepted_only_when_listed(self):
        openings = (fingerprint("watch how"), fingerprint("watch how closely"), fingerprint("from week # on"))
        self.assertEqual(["Roll"], self.titles("<p>Watch how closely your baby:</p>" + bullets("roll"), openings=openings))
        self.assertEqual(
            ["From week 6 on they can roll."], self.titles("<p>From week 6 on they can roll.</p>", openings=openings)
        )
        for text in ("<p>Watch how your baby:</p>" + bullets("roll"), "<p>From week 6 on they can roll.</p>"):
            with self.subTest(text), self.assertRaisesRegex(ReadError, "not known to be about"):
                self.read(text)

    def test_the_listed_milestone_pages_accept_an_age_range_in_months_before_a_milestone(self):
        pages = [entry for site in SITES for entry in site.pages if isinstance(entry, HseMilestones)]
        self.assertEqual(4, len(pages))
        sentence = "Between 3 and 5 months your baby may hum."
        intro = "<p>Between 3 and 5 months your baby may:</p>" + bullets("hum")
        for entry in pages:
            with self.subTest(entry.url):
                self.assertEqual([sentence], self.titles(f"<p>{sentence}</p>", openings=entry.openings))
                self.assertEqual(["Hum"], self.titles(intro, openings=entry.openings))

    def test_a_pages_own_wording_is_accepted_only_when_its_code_is_listed(self):
        intro = "<p>Your toddler may be able to wave a:</p>" + bullets("spoon")
        sentence = "<p>Your child’s humming will get louder.</p>"
        options = {
            "intros": (fingerprint("your baby may be able to wave a:"),),
            "subjects": (fingerprint("your baby's humming"),),
        }
        self.assertEqual(["Spoon"], self.titles(intro, **options))
        self.assertEqual(["Your child’s humming will get louder."], self.titles(sentence, **options))
        for text in (intro, sentence):
            with self.subTest(text), self.assertRaisesRegex(ReadError, "not known to be about"):
                self.read(text)

    def test_an_age_is_only_a_heading_of_a_listed_form(self):
        text = milestones_page("2 months").replace("Up to 2 months", "Worried at 2 months")
        with self.assertRaisesRegex(ReadError, "at 2 months"):
            milestones_reader((2,)).read(text)
        found = milestones_reader((12,)).read(milestones_page("1 years")).milestones
        self.assertEqual({12}, {m["by"] for m in found})

    def test_anything_else_is_an_error(self):
        for name, text in {
            "unknown introduction": "<p>Ring the nurse if your baby:</p>" + bullets("is floppy"),
            "negative introduction": "<p>Your baby may not:</p>" + bullets("roll"),
            "introduction without a colon": "<p>Ring the nurse if</p>" + bullets("is floppy"),
            "introduction in a link": "<p><a>Read on to find if your baby:</a></p>" + bullets("is floppy"),
            "unknown sentence": "<p>Some babies are floppy.</p>",
            "negative sentence": "<p>Your baby can’t roll.</p>",
            "warning sign": "<p>Your baby:</p>" + bullets("doesn’t roll"),
            "advice in a list": "<p>Your baby may:</p>" + bullets("contact your GP"),
            "label": DONT + bullets("rush"),
            "table": "<table><tr><td>roll</td></tr></table>",
        }.items():
            with self.subTest(name), self.assertRaisesRegex(ReadError, "Up to 2 months > Wiggling"):
                self.read(self.LIST, more=text)

    def test_advice_ends_the_age(self):
        advice = "<p>Contact your GP if your baby:</p>" + bullets("is floppy")
        with self.assertRaisesRegex(ReadError, "language at 2 months"):
            self.read(self.LIST, more=advice)
        text = milestones_page("2 months").replace("<p>Read on", advice + self.LIST + "<p>Read on")
        self.assertEqual(4, len(milestones_reader((2,)).read(text).milestones))

    def test_an_area_heading_below_medical_advice_is_not_read(self):
        text = milestones_page("2 months").replace(
            "<p>Contact your GP", "<h3>Wiggling</h3>" + bullets("is floppy") + "<p>Contact your GP"
        )
        found, _, new, _ = milestones_reader((2,)).read(text)
        self.assertEqual((4, []), (len(found), new))
        self.assertNotIn("Is floppy", [m["title"] for m in found])

    def test_a_new_section_is_named(self):
        self.assertEqual([], self.read().new)
        more = "<h3>Naps</h3><p>Dozing.</p>"
        found, _, new, _ = self.read(self.LIST, more=more)
        self.assertEqual((4, [("Up to 2 months > Naps", fingerprint("Naps"))]), (len(found), new))
        self.assertEqual([], self.read(self.LIST, more=more, leave=picks(MEDICAL, "Naps")).new)


class CdcReaderTest(unittest.TestCase):
    SOCIAL = "<ul><li>Made-up social</li></ul>"
    SECTION = f"{CDC_TITLE} > Made-up social milestones"

    def under_social(self, more):
        """The page read with ``more`` after its first list of social milestones."""
        found = cdc_reader().read(CDC_PAGE.replace(self.SOCIAL, self.SOCIAL + more))
        return (
            [m["title"] for m in found.milestones if m["area"] == "social"],
            [words for name, words in found.left_out if name == self.SECTION],
        )

    def test_four_areas_and_the_tips(self):
        milestones, activities, new, _ = cdc_reader().read(CDC_PAGE)
        self.assertEqual([f"{CDC_TITLE} > Elsewhere"], [name for name, _ in new])
        self.assertEqual([], cdc_reader(leave=picks("elsewhere")).read(CDC_PAGE).new)
        self.assertEqual(
            [("social", 6), ("language", 6), ("cognitive", 6), ("movement", 6)],
            [(m["area"], m["by"]) for m in milestones],
        )
        self.assertEqual(["Made-up tip one.", "Made-up tip two."], activities[0]["steps"])
        self.assertEqual(CDC_TIPS, activities[0]["title"])
        self.assertEqual({"from": 6, "to": 8}, activities[0]["age_months"])

    def test_one_entry_names_the_tips_of_every_age(self):
        older = CDC_PAGE.replace(CDC_TIPS, "Fun for a 18-Month-Old")
        self.assertEqual("Fun for a 18-Month-Old", cdc_reader().read(older).activities[0]["title"])

    def test_every_block_under_a_milestone_heading_is_read(self):
        more = (
            "<p>Your baby may also:</p><ul><li>clap</li></ul>"
            "<p>Your baby will hum.</p>"
            "<div><p>They can:</p></div><ol><li>point</li></ol>"
        )
        self.assertEqual(
            (["Made-up social", "Clap", "Your baby will hum.", "Point"], []), self.under_social(more)
        )

    def test_what_cannot_be_read_is_left_out_and_said(self):
        again = "<p>Your baby may:</p><ul><li>clap</li></ul>"
        for name, (more, left) in {
            "unknown introduction": (
                "<p>Ask a helper if your baby:</p><ul><li>is quiet</li></ul>",
                ["Ask a helper if your baby: is quiet"],
            ),
            "unknown sentence": ("<p>Some babies hum.</p>", ["Some babies hum."]),
            "only a link": ('<p><a href="/x">A film</a></p>', ["A film"]),
            "a link worded like a milestone": ('<p><a href="/x">They will sing</a></p>', ["They will sing"]),
            "a Don't list and a plain list after it": (
                DONT + bullets("rush") + bullets("shout"),
                ["Don't: rush", "shout"],
            ),
        }.items():
            with self.subTest(name):
                self.assertEqual((["Made-up social", "Clap"], left), self.under_social(more + again))

    def test_nothing_from_medical_advice_on_is_read(self):
        advice = "<p>Contact a doctor if your baby:</p><ul><li>is floppy</li></ul><p>Your baby may:</p><ul><li>clap</li></ul>"
        self.assertEqual(
            (["Made-up social"], ["Contact a doctor if your baby: is floppy", "Your baby may: clap"]),
            self.under_social(advice),
        )

    def test_a_warning_sign_or_an_odd_layout_in_a_later_block_is_an_error(self):
        for name, more in {
            "warning sign": "<p>Your baby may:</p><ul><li>Doesn’t smile</li></ul>",
            "table": "<table><tr><td>clap</td></tr></table>",
        }.items():
            with self.subTest(name), self.assertRaisesRegex(ReadError, "Made-up social milestones"):
                self.under_social(more)

    def test_what_is_skipped_under_a_milestone_heading_is_said(self):
        for name, (more, left) in {
            "aside": ("<aside><h2>Boxed</h2><p>Made-up aside.</p></aside>", ["Boxed Made-up aside."]),
            "nav": ("<nav><ul><li>Made-up way on</li></ul></nav>", ["Made-up way on"]),
            "figure and caption": (
                '<figure><img src="x" alt="Made-up picture"><figcaption>Made-up caption</figcaption></figure>',
                ["Made-up caption (picture: Made-up picture)"],
            ),
            "figure without words": ('<figure><img src="x"></figure>', ["(a <figure> with no text)"]),
            "in a box": ("<div><aside>Made-up aside.</aside></div>", ["Made-up aside."]),
            "inside a list": (
                "<ul><li>clap</li><figure><figcaption>Made-up caption</figcaption></figure></ul>",
                ["Made-up caption"],
            ),
        }.items():
            with self.subTest(name):
                titles, said = self.under_social(more)
                self.assertEqual(left, said)
                self.assertNotIn("Made-up caption", titles)

    def test_what_is_skipped_below_a_milestone_heading_is_said(self):
        aside = "<aside>Made-up aside.</aside>"
        figure = (
            '<figure><img src="x" alt="Made-up picture"><figcaption>Made-up caption</figcaption></figure>'
        )
        caption = "Made-up caption (picture: Made-up picture)"
        for name, (more, below, words, new) in {
            "smaller heading": (f"<h3>Extra</h3>{aside}", "Extra", "Made-up aside.", False),
            "expander": (f"<details><summary>More</summary>{figure}</details>", "More", caption, False),
            "two levels down": (f"<h3>Extra</h3><h4>Deeper</h4>{aside}", "Extra > Deeper", "Made-up aside.", False),
            "beside ordinary text": (f"<h3>Extra</h3><p>Made-up words.</p>{aside}", "Extra", "Made-up aside.", True),
            "nested below": (
                "<h3>Extra</h3><p><figure><img></figure></p>", "Extra", "(a <figure> with no text)", False
            ),
        }.items():
            with self.subTest(name):
                text = CDC_PAGE.replace(self.SOCIAL, self.SOCIAL + more)
                section = f"{self.SECTION} > {below}"
                found = cdc_reader().read(text)
                self.assertIn((section, words), found.left_out)
                self.assertEqual(new, section in [name for name, _ in found.new])

                parts = [shape(part) for part in ("Made-up social milestones", *below.split(" > "))]
                found = cdc_reader(leave=picks(" > ".join(parts))).read(text)
                self.assertNotIn(section, [name for name, _ in found.left_out + found.new])

    def test_what_is_skipped_inside_another_element_or_a_list_entry_is_said(self):
        picture = '<figure><img src="x" alt="Made-up picture"></figure>'
        seen = "(picture: Made-up picture)"
        captioned = "<figure><figcaption>Made-up caption</figcaption></figure>"
        hum = "Your baby will hum."
        for name, (more, titles, left) in {
            "in a link": (f"<a href='/x'>{picture}</a>", [], [seen]),
            "in a paragraph without text": ("<p><figure><img></figure></p>", [], ["(a <figure> with no text)"]),
            "caption in a paragraph": (f"<p>{captioned}</p>", [], ["Made-up caption"]),
            "in a paragraph with text": (f"<p>{hum}{picture}</p>", [hum], [seen]),
            "in a list entry": (f"<ul><li>clap{picture}</li></ul>", ["Clap"], [seen]),
            "caption in a list entry": (f"<ul><li>clap{captioned}</li></ul>", ["Clap"], ["Made-up caption"]),
            "deep in a list entry": (
                "<ul><li><div><span>clap</span><aside>Made-up aside.</aside></div></li></ul>",
                ["Clap"],
                ["Made-up aside."],
            ),
            "a whole list entry": (f"<ul><li>{picture}</li><li>clap</li></ul>", ["Clap"], [seen]),
        }.items():
            with self.subTest(name):
                self.assertEqual((["Made-up social", *titles], left), self.under_social(more))

    def test_scripts_and_what_is_skipped_elsewhere_are_not_said(self):
        self.assertEqual([], self.under_social("<script>var x;</script><style>p {}</style>")[1])
        page = CDC_PAGE.replace("<h2>Elsewhere</h2>", "<h2>Elsewhere</h2><aside>Made-up aside.</aside>")
        self.assertNotIn("Made-up aside.", [words for _, words in cdc_reader().read(page).left_out])

    def test_a_missing_part_is_an_error(self):
        for gone in ("cognitive milestones", CDC_TIPS):
            with self.subTest(gone), self.assertRaises(ReadError) as raised:
                cdc_reader().read(CDC_PAGE.replace(gone, "Other"))
            self.assertIn("Other", " ".join(name for name, _ in raised.exception.new))

    def tips(self, old, new):
        return cdc_reader().read(CDC_PAGE.replace(old, new)).activities[0]["steps"]

    def test_tips_with_an_introduced_list_stay_whole(self):
        more = "<p>Ask the doctor if your baby:</p><ul><li>is quiet</li><li>is floppy</li></ul>"
        self.assertEqual(
            ["Made-up tip one.", "Made-up tip two.", "Ask the doctor if your baby: is quiet; is floppy"],
            self.tips("<h2>Elsewhere", more + "<h2>Elsewhere"),
        )

    def test_tips_below_another_heading_or_with_another_title_are_not_used(self):
        for old, new in (
            (f"<h2>{CDC_TIPS}", f"<h2>Worries</h2><h3>{CDC_TIPS}"),
            (CDC_TIPS, "Fun things if worried"),
        ):
            with self.subTest(new), self.assertRaisesRegex(ReadError, "sections of tips"):
                self.tips(old, new)

    def test_only_a_list_that_is_about_milestones_is_read(self):
        read = cdc_reader().read
        first = self.SOCIAL
        known = read(CDC_PAGE.replace(first, "<p>Your baby may:</p>" + first)).milestones
        self.assertEqual("Made-up social", known[0]["title"])
        for name, article in {
            "unknown introduction": "<p>Ask the doctor if your baby:</p>" + first,
            "warning sign": "<ul><li>Doesn’t smile</li></ul>",
            "nothing": "",
        }.items():
            with self.subTest(name), self.assertRaisesRegex(ReadError, "Made-up social milestones"):
                read(CDC_PAGE.replace(first, article))
        with self.assertRaisesRegex(ReadError, "more than one section of social"):
            read(CDC_PAGE.replace("<h2>Elsewhere", "<h2>Further social milestones</h2>" + first + "<h2>Elsewhere"))


class FetcherTest(unittest.TestCase):
    URL = "https://health.example/milestones/"
    ROBOTS = "https://health.example/robots.txt"

    def robots(self, text):
        return 200, {"Content-Type": "text/plain"}, text.encode()

    def test_robots_rules_are_obeyed(self):
        web = FakeWeb({self.ROBOTS: self.robots("User-agent: *\nDisallow: /milestones/\n")})
        with self.assertRaisesRegex(SiteRefused, "robots.txt disallows"):
            fetcher(web).page(self.URL)
        self.assertEqual([self.ROBOTS], web.asked)

    def test_requests_are_spaced_out(self):
        pauses = []
        web = FakeWeb({self.ROBOTS: self.robots("User-agent: *\nCrawl-delay: 20\n")})
        client = fetcher(web, sleep=pauses.append)
        client.page(MILESTONES_URL)
        client.page(ACTIVITIES_URL)
        self.assertEqual([20, 20], pauses)

    def test_a_refused_site_is_not_asked_again(self):
        for status in (401, 403, 429):
            with self.subTest(status):
                web = FakeWeb({self.URL: status})
                client = fetcher(web)
                for url in (self.URL, ACTIVITIES_URL):
                    with self.assertRaisesRegex(SiteRefused, f"HTTP {status}"):
                        client.page(url)
                self.assertEqual([self.ROBOTS, self.URL], web.asked)

    def test_unknown_rules_mean_no_page_is_fetched(self):
        web = FakeWeb({self.ROBOTS: 503})
        with self.assertRaisesRegex(FetchError, "rules are unknown"):
            fetcher(web).page(self.URL)
        self.assertEqual([self.ROBOTS], web.asked)

    def test_redirects_stay_on_the_site(self):
        web = FakeWeb({self.URL: (301, {"Location": "https://elsewhere.example/"}, b"")})
        with self.assertRaisesRegex(FetchError, "not followed"):
            fetcher(web).page(self.URL)
        self.assertNotIn("https://elsewhere.example/", web.asked)
        web = FakeWeb({self.URL: (301, {"Location": "/activities/"}, b"")})
        self.assertIn("Spoon in a tin", fetcher(web).page(self.URL))

    def test_the_client_name_is_generic_and_is_sent(self):
        self.assertEqual("content-updater/1.0", CLIENT_NAME)
        with mock.patch.object(fetch.urllib.request, "build_opener") as build:
            response = build.return_value.open.return_value.__enter__.return_value
            response.read.return_value = b""
            fetch.send(self.URL)
        request = build.return_value.open.call_args.args[0]
        self.assertEqual({"User-agent": CLIENT_NAME}, request.headers)


class SourceListTest(unittest.TestCase):
    def test_the_nhs_comes_first_cdc_is_not_fetched_and_every_address_is_https(self):
        self.assertEqual(["nhs", "medlineplus", "hse"], [site.key for site in SITES])
        self.assertEqual(len(SITES), len({site.key for site in SITES}))
        for site in SITES:
            for entry in site.pages:
                self.assertTrue(entry.url.startswith("https://"), entry.url)

    def test_every_chosen_section_is_listed_once(self):
        for site in SITES:
            for entry in site.pages:
                if isinstance(entry, (HseActivities, NhsPage)):
                    with self.subTest(entry.url):
                        self.assertTrue(entry.take)
                        codes = [pick.code for pick in entry.take]
                        self.assertEqual(len(codes), len(set(codes)))
                        self.assertFalse(set(codes) & {pick.code for pick in entry.leave})

    def test_no_recorded_hse_code_is_lost(self):
        """Codes cannot be proofread, so tests/fixtures/hse_codes.json records them."""
        text = (Path(__file__).parent / "fixtures" / "hse_codes.json").read_text(encoding="utf-8")
        recorded = json.loads(text)
        self.assertEqual(10, len(recorded))
        entries = {entry.url: entry for site in SITES for entry in site.pages}
        lost = []
        for url, lists in recorded.items():
            for name, codes in lists.items():
                listed = getattr(entries.get(url), name, ())
                listed = {getattr(pick, "code", pick) for pick in listed}
                lost += [f"{code} from {name} of {url}" for code in codes if code not in listed]
        self.assertEqual([], lost)
        milestones = [lists for lists in recorded.values() if "openings" in lists]
        self.assertEqual(4, len(milestones))
        for lists in milestones:
            self.assertIn("09d6ac12c081", lists["openings"])

    def test_every_chosen_nhs_section_has_its_ages(self):
        entries = [entry for site in SITES for entry in site.pages if isinstance(entry, NhsPage)]
        self.assertEqual(3, len(entries))
        for pick in (pick for entry in entries for pick in entry.take):
            with self.subTest(pick.heading):
                self.assertLessEqual(pick.ages[0], pick.ages[1])

    def test_the_source_list_is_plain_text_in_short_lines_without_dates(self):
        text = Path(sources.__file__).read_text(encoding="utf-8")
        self.assertTrue(text.isascii())
        for number, line in enumerate(text.splitlines(), 1):
            with self.subTest(line=number):
                self.assertLessEqual(len(line), 100)
                self.assertNotRegex(line, r"\b20\d\d-\d\d-\d\d\b")

    def test_the_source_list_holds_no_wording_of_a_source(self):
        """Every text in it is an address, a name, a code, a label of ours, what a
        source's terms require to be said, or a heading of the NHS, whose licence
        allows it."""
        ours = re.compile(
            r"[0-9a-f]{12}|https://[\w./-]+|[a-z0-9/.-]+|movement|language|social|cognitive"
            r"|(talking|social), \d+-\d+ months, (part|aside) \d+|warning signs|tips guess "
            r"|NHS website|MedlinePlus, National Library of Medicine"
            r"|Source: MedlinePlus, National Library of Medicine"
            r"|Information from the NHS website, as at \{date:%d%m%y\}"
            r"|Information from the NHS website is licensed under the Open Government Licence v3\.0"
            r"|Written for people who live in England\."
            r"|"  # nothing required
            r"|CDC, Learn the Signs\. Act Early\. \(United States\)"
            r"|HSE, Health Service Executive \(Ireland\)"
        )
        module = ast.parse(Path(sources.__file__).read_text(encoding="utf-8"))
        nhs = [entry for site in SITES for entry in site.pages if isinstance(entry, NhsPage)]
        headings = {pick.heading for entry in nhs for pick in (*entry.take, *entry.leave)}
        for node in ast.walk(ast.Module(module.body[1:], [])):  # not the docstring
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value not in headings:
                self.assertRegex(node.value, rf"\A(?:{ours.pattern})\Z")
        label = re.compile(
            r"(talking|social), \d+-\d+ months, (part|aside) \d+|warning signs|tips guess \d+"
        )
        # Only this form, so that nobody labels a section with its heading.
        for site in SITES:
            for entry in site.pages:
                if isinstance(entry, NhsPage):
                    continue
                for field in ("take", "tips", "leave"):
                    for pick in getattr(entry, field, ()):
                        self.assertRegex(pick.label, rf"\A(?:{label.pattern})\Z")
                        self.assertRegex(pick.code, r"\A[0-9a-f]{12}\Z")
