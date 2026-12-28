"""Content from named sources: the NHS and MedlinePlus readers, and what each
screen says about where its text comes from. Every page here is made up;
nothing touches the network."""

import tempfile
import unittest
from datetime import date
from pathlib import Path

from app.application import App
from app.content import CONTENT_DIR, load_content
from app.update import run
from app.update.readers import MedlineSummary, NhsPage, NhsPick, Pick, ReadError, fingerprint
from app.update.sources import MEDLINEPLUS, NHS, SITES, Site
from tests.support import AppTestCase
from tests.test_milestones import ContentTestCase, milestone, note
from tests.test_update import SECOND, FakeWeb, fetcher

NHS_URL = "https://nhs.example/play/"
MLP_URL = "https://mlp.example/development.html"
TODAY = date(2026, 12, 28)


def nhs_page(more=""):
    return f"""<html><body><main><div><h1>Made-up play</h1></div><article><div>
<section><h2><b>Humming from 4 months</b></h2><p>Hum along:</p><ul><li>quietly</li><li>loudly</li></ul>
<p><a href="/elsewhere">Only a link</a></p></section>
<section><h2>Tummy games</h2><p>Lie down together.</p></section>
<section><h2>Toy warnings</h2><p>A made-up warning.</p></section>{more}
<section><div class="app-brightcove-video"><div><h2>Video: clapping (6 to 30 months)</h2>
<p>A made-up helper claps.</p></div><div><video></video></div>
<div class="app-brightcove-video--date"><p>Media last reviewed: never</p></div></div></section>
</div></article><aside><h2>More in</h2><ul><li>Another page</li></ul></aside></main></body></html>"""


MLP_PAGE = """<html><body><main><h1>Made-up development</h1>
<div id="topic-summary"><p>Made-up areas:</p><ul><li>Wiggling - a little</li><li>Chatter - a lot</li></ul>
<p>Made-up: babies differ.</p></div>
<div id="encyclopedia"><p>Copyrighted words.</p></div></main></body></html>"""


def nhs_reader(**options):
    options.setdefault(
        "take",
        (
            NhsPick("one", fingerprint("Humming from 4 months"), (4, 36), says=0),
            NhsPick("two", fingerprint("Tummy games"), (0, 12)),
            NhsPick("three", fingerprint("(video) Video: clapping (6 to 30 months)"), (6, 30), says=0),
        ),
    )
    options.setdefault("leave", (Pick("aside", fingerprint("Toy warnings")),))
    return NhsPage(NHS_URL, **options)


# The real attribution and licence, on made-up pages.
FAKE_NHS = Site("nhs", NHS.name, (nhs_reader(area="movement"),), NHS.attribution, NHS.licence,
                NHS.licence_url, NHS.note)
FAKE_MLP = Site("medlineplus", MEDLINEPLUS.name, (MedlineSummary(MLP_URL, ages=(0, 12)),),
                MEDLINEPLUS.attribution)


def web(**pages):
    return FakeWeb({NHS_URL: pages.get("nhs", nhs_page()), MLP_URL: pages.get("mlp", MLP_PAGE)})


class NhsReaderTest(unittest.TestCase):
    def test_text_is_kept_as_it_is_with_the_age_the_page_gives(self):
        found = nhs_reader().read(nhs_page())
        items = {item["title"]: item for item in found.activities}
        humming = items["Humming from 4 months"]
        self.assertEqual(["Hum along:", "quietly", "loudly"], humming["steps"])
        self.assertEqual(({"from": 4, "to": 36}, "Humming from 4 months"),
                         (humming["age_months"], humming["age_label"]))
        self.assertEqual("For babies (the page gives no age in months)", items["Tummy games"]["age_label"])
        video = items["Video: clapping (6 to 30 months)"]
        self.assertEqual((["A made-up helper claps."], NHS_URL, "6 to 30 months"),
                         (video["steps"], video["video_url"], video["age_label"]))
        self.assertNotIn("video_url", humming)
        self.assertEqual([], found.new)
        self.assertNotIn("warning", str(found.activities))

    def test_a_new_section_or_video_is_named_and_not_used(self):
        more = ('<section><h2>Spoons</h2><p>Tap.</p></section><section><div class="app-brightcove-video">'
                "<h2>Video: tapping</h2><p>Taps.</p></div></section>")
        found = nhs_reader().read(nhs_page(more))
        self.assertEqual({"Spoons", "Video: tapping"}, {name for name, _ in found.new})
        self.assertNotIn("Tap", str(found.activities))

    def test_a_missing_or_unreadable_part_is_an_error(self):
        for name, page in {
            "section gone": nhs_page().replace("Tummy games", "Other games"),
            "video gone": nhs_page().replace("app-brightcove-video", "other"),
            "odd layout": nhs_page().replace("<p>Lie down together.</p>", "<table><tr><td>x</td></tr></table>"),
            "no article": "<html><body><h1>New</h1></body></html>",
        }.items():
            with self.subTest(name), self.assertRaises(ReadError):
                nhs_reader().read(page)


class MedlineSummaryTest(unittest.TestCase):
    def test_only_the_summary_is_kept_whole(self):
        found = MedlineSummary(MLP_URL, ages=(0, 12)).read_note(MLP_PAGE)
        self.assertEqual("Made-up development", found["title"])
        self.assertEqual(
            ["Made-up areas:", ["Wiggling - a little", "Chatter - a lot"], "Made-up: babies differ."],
            found["body"],
        )
        self.assertNotIn("Copyrighted", str(found))

    def test_a_page_without_its_summary_is_an_error(self):
        with self.assertRaisesRegex(ReadError, "summary"):
            MedlineSummary(MLP_URL, ages=(0, 12)).read_note(MLP_PAGE.replace("topic-summary", "other"))


class FetchedSourcesTest(AppTestCase):
    def update(self, pages=None, sites=(FAKE_NHS, FAKE_MLP, SECOND)):
        ok = run.update(self.data_dir, sites, fetcher(pages or web()), TODAY, lambda line: None)
        self.app = App(self.data_dir)
        return ok

    def test_one_command_brings_in_every_source_with_what_its_terms_ask(self):
        self.assertTrue(self.update())
        content = self.app.content
        self.assertEqual((8, 6, 1), (len(content.milestones), len(content.activities), len(content.notes)))
        nhs = next(a for a in content.activities if a.id.startswith("nhs-"))
        self.assertEqual("Information from the NHS website, as at 281226", nhs.source.attribution)
        self.assertEqual("Up to 2 months", content.milestones[0].age_label)

        ideas = self.text("/ideas", "age=all")
        for text in (
            "Information from the NHS website, as at 281226",
            "Information from the NHS website is licensed under the Open Government Licence v3.0.",
            'href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"',
            "Written for people who live in England.",
            f'href="{NHS_URL}"',
            "Watch a video",
        ):
            self.assertIn(text, ideas)
        milestones = self.text("/milestones")
        for text in ("Made-up: babies differ.", "<li>Chatter - a lot</li>",
                     "Source: MedlinePlus, National Library of Medicine", f'href="{MLP_URL}"',
                     "Up to 4 months"):
            self.assertIn(text, milestones)
        self.assertNotIn("Open Government Licence", milestones)  # nothing from the NHS is on it

    def test_refreshing_again_does_not_double_anything_and_a_failure_keeps_each_part(self):
        self.update()
        ids = lambda: sorted(i.id for i in (*self.app.content.activities, *self.app.content.notes))
        before = ids()
        self.assertTrue(self.update())
        self.assertEqual(before, ids())
        broken = web(nhs="<html><body>New</body></html>", mlp="<html><body>New</body></html>")
        self.assertFalse(self.update(broken))
        self.assertEqual(before, ids())

    def test_every_screen_lists_the_sources_of_what_it_shows(self):
        self.update()
        self.post("/settings", {"name": "", "birth_date": date.today().isoformat(), "due_date": ""})
        first = self.app.content.milestones[0]
        self.post("/memories/new", {"title": "One", "happened_on": "2026-03-10", "note": "",
                                    "milestone_id": first.id})
        content = self.app.content
        items = (*content.milestones, *content.activities, *content.notes)
        for path, query in (("/now", ""), ("/milestones", ""), ("/ideas", "age=all"),
                            ("/memories", ""), ("/memories/new", ""), ("/memories/1/edit", ""),
                            ("/memories/1/delete", ""), ("/settings", "")):
            with self.subTest(path):
                page = self.text(path, query)
                self.assertEqual(1, page.count("Sources on this page"))
                body, listed = page.split("Sources on this page")
                # Everything from a source that is on the page is in its list.
                shown = {item.source.url for item in items if f">{item.title}<" in body}
                for url in shown:
                    self.assertIn(f'href="{url}"', listed)
                if shown:
                    self.assertIn('fetched <time datetime="2026-12-28">28 December 2026</time>', listed)
        self.assertIn("Nothing on this page comes from a health source", self.text("/settings"))
        memories = self.text("/memories").split("Sources on this page")
        self.assertIn(f'href="{first.source.url}"', memories[0])  # beside the linked milestone
        self.assertIn(f'href="{first.source.url}"', memories[1])


class MissingAndLinkedTest(ContentTestCase):
    def test_before_anything_is_fetched_the_screens_say_so_and_show_no_sample(self):
        self.born(5)
        for path in ("/now", "/milestones", "/ideas"):
            with self.subTest(path):
                page = self.text(path)
                self.assertIn("Nothing has been fetched from a health source yet", page)
                self.assertNotIn("Sample", page)

    def test_link_only_sources_are_shown_as_links(self):
        links = load_content(CONTENT_DIR).links
        for path in ("/now", "/milestones", "/ideas"):
            page = self.text(path)
            for link in links:
                self.assertIn(f'href="{link.url}"', page)
        fetched = {page.url.split("/")[2] for site in SITES for page in site.pages}
        for host in ("www.cdc.gov", "www.who.int", "www.unicef.org", "www.zerotothree.org",
                     "www.healthychildren.org", "caringforkids.cps.ca"):
            self.assertIn(host, {link.url.split("/")[2] for link in links})
            self.assertNotIn(host, fetched)

    def test_ages_without_content_are_named(self):
        activity = milestone("x", 3, 5, steps=["One"])
        del activity["area"]
        self.use([milestone("a", 0, 3), milestone("b", 6, 12)], [activity])
        self.assertIn("no milestone list for these ages: 4–5 months, 13–36 months.", self.text("/milestones"))
        ideas = self.text("/ideas", "age=4")
        self.assertIn("no ideas for these ages: 0–2 months, 6–36 months.", ideas)
        self.assertIn("link no video for what is shown here", ideas)
        self.born(40)
        for path in ("/now", "/milestones"):
            self.assertIn("This app is meant for birth to 3 years", self.text(path))

    def test_the_sources_age_words_are_shown_instead_of_a_range(self):
        self.use([milestone("a", 24, 36, age_label="By 3 years")])
        self.born(30)
        for path in ("/now", "/milestones"):
            page = self.text(path)
            self.assertIn("By 3 years", page)
            self.assertNotIn("24–36 months", page)

    def test_a_tick_on_a_milestone_that_has_gone_still_names_its_source(self):
        self.use([milestone("a", 0, 3)])
        self.post("/milestones/tick", {"id": "a"})
        self.use()
        page = self.text("/milestones")
        body, listed = page.split("Sources on this page")
        self.assertIn("Title a", body)
        self.assertIn('href="https://example.org/a"', body)
        self.assertIn('href="https://example.org/a"', listed)

    def test_a_note_is_escaped(self):
        self.use(notes=[note("n", 0, 36, "<script>a()</script>", ["<b>"])])
        page = self.text("/milestones")
        self.assertNotIn("<script>a", page)
        self.assertNotIn("<b>", page)


if __name__ == "__main__":
    unittest.main()
