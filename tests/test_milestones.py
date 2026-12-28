import json
import re
import tempfile
from datetime import date
from pathlib import Path
from unittest import mock

from app.ages import add_months
from app.application import App
from app.db import connect
from tests.support import SAMPLES, AppTestCase

# Words that would turn an unticked box into a verdict.
VERDICTS = r"\b(diagnos\w*|delay\w*|behind|late|overdue|missed|abnormal|should)\b"


def note(id, start, end, *body):
    """A note from a source, such as its own words of reassurance."""
    return {
        "id": id,
        "title": f"Note {id}",
        "age_months": {"from": start, "to": end},
        "body": list(body),
        "source": {"name": f"Publisher {id}", "url": f"https://example.org/{id}", "fetched": "2026-12-01"},
    }


REASSURANCE = "Made-up source words: every baby differs, so talk to a doctor."


def milestone(id, start, end, **extra):
    return {
        "id": id,
        "title": f"Title {id}",
        "area": "movement",
        "age_months": {"from": start, "to": end},
        "source": {"name": f"Publisher {id}", "url": f"https://example.org/{id}", "fetched": "2026-12-01"},
        **extra,
    }


class ContentTestCase(AppTestCase):
    """The app with content of the test's own instead of the shipped files."""

    def use(self, milestones=(), activities=(), notes=()):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        data = {
            "format": 1,
            "milestones": list(milestones),
            "activities": list(activities),
            "notes": list(notes),
        }
        Path(folder.name, "test.json").write_text(json.dumps(data))
        self.app = App(self.data_dir, content_dir=folder.name)

    def born(self, months, name="Sam"):
        birth = add_months(date.today(), -months).isoformat()
        self.post("/settings", {"name": name, "birth_date": birth, "due_date": ""})


class MilestonesTest(ContentTestCase):
    def setUp(self):
        super().setUp()
        self.items = [
            milestone("c", 7, 9),
            milestone("a", 0, 3),
            milestone("b", 4, 6),
            milestone("b2", 4, 6, description="Longer text"),
        ]
        self.use(self.items)

    def page(self):
        return self.text("/milestones")

    def groups(self):
        """``[(ages, label, [item ids])]`` in page order."""
        return [
            (
                re.search(r"<h2>(.*?) <span", part).group(1),
                re.search(r'class="state [^>]*>(.*?)<', part).group(1),
                re.findall(r'id="m-([^"]+)"', part),
            )
            for part in self.page().split('<section class="group"')[1:]
        ]

    def ticked(self):
        return re.findall(r'action="/milestones/untick">.*?value="([^"]+)"', self.page(), re.S)

    def test_items_are_in_age_order_and_placed_around_the_babys_age(self):
        self.born(5)
        self.assertEqual(
            [
                ("0–3 months", "Earlier", ["a"]),
                ("4–6 months", "Now", ["b", "b2"]),
                ("7–9 months", "Ahead", ["c"]),
            ],
            self.groups(),
        )
        page = self.page()
        self.assertRegex(page, r'<section class="group" id="now">\s*<h2>4–6')
        self.assertIn("0 done · 2 at this age · 1 ahead · 1 from earlier ages", page)
        self.assertIn("Longer text", page)

    def test_an_age_between_two_ranges_points_to_the_next_one(self):
        self.use([milestone("a", 0, 1), milestone("b", 4, 4)])
        self.born(2)
        page = self.page()
        self.assertRegex(page, r'id="now">\s*<h2>4 months')
        self.assertIn("Go to what comes next", page)

    def test_past_the_last_range_there_is_nowhere_to_jump(self):
        self.born(30)
        self.assertNotIn("#now", self.page())

    def test_a_tick_keeps_its_date_through_a_restart_and_a_profile_change(self):
        self.born(5)
        with mock.patch("app.screens.milestones.date", wraps=date) as clock:
            clock.today.return_value = date(2026, 3, 9)
            response = self.post("/milestones/tick", {"id": "b"})
        self.assertEqual((303, "/milestones#m-b"), (response.status, response.headers["Location"]))
        self.post("/milestones/tick", {"id": "b"})  # a second tap, on a later day
        self.born(8, name="Alex")
        self.use(self.items)
        self.assertEqual(["b"], self.ticked())
        page = self.page()
        self.assertIn('Done, ticked <time datetime="2026-03-09">9 March 2026</time>', page)
        self.assertIn("1 done", page)

    def test_untick_removes_only_that_tick(self):
        for id in ("a", "b"):
            self.post("/milestones/tick", {"id": id})
        self.assertEqual(["a", "b"], self.ticked())
        for _ in range(2):
            self.assertEqual(303, self.post("/milestones/untick", {"id": "a"}).status)
            self.assertEqual(["b"], self.ticked())

    def test_a_tick_survives_its_item_leaving_the_content_for_a_while(self):
        self.post("/milestones/tick", {"id": "b"})
        self.use(self.items[:2])
        self.assertEqual([], self.ticked())
        self.use(self.items)
        self.assertEqual(["b"], self.ticked())

    def reword(self, id):
        """The content after its source reworded one milestone, which changes its id."""
        others = [item for item in self.items if item["id"] != id]
        self.use(others + [milestone(f"{id}-new", 4, 6, title="Other words")])

    def gone(self):
        page = self.page()
        if 'class="gone"' not in page:
            return ""
        return page.split('class="gone"')[1].split("</section>")[0]

    def tick_on(self, id, day):
        with mock.patch("app.screens.milestones.date", wraps=date) as clock:
            clock.today.return_value = day
            self.post("/milestones/tick", {"id": id})

    def test_a_tick_on_a_reworded_milestone_is_still_shown(self):
        self.assertEqual("", self.gone())
        self.tick_on("b", date(2026, 3, 9))
        self.assertEqual("", self.gone())
        self.reword("b")
        gone = self.gone()
        self.assertIn("Title b", gone)
        self.assertIn("9 March 2026", gone)
        self.assertNotIn("Title a", gone)

    def test_a_tick_from_before_wording_was_kept_learns_it_or_is_still_told(self):
        for seen in (True, False):
            with self.subTest(seen_before_the_rewording=seen):
                self.use(self.items)
                with connect(self.app.database) as conn:
                    conn.execute("DELETE FROM milestones_tick")
                    conn.execute("INSERT INTO milestones_tick (milestone_id, ticked_on) VALUES ('b', '2026-03-09')")
                conn.close()
                if seen:
                    self.born(5)
                    self.text("/now")
                self.reword("b")
                gone = self.gone()
                self.assertIn("9 March 2026", gone)
                self.assertIn("Title b" if seen else "wording was not kept", gone)

    def test_unknown_items_are_refused_and_change_nothing(self):
        self.post("/milestones/tick", {"id": "a"})
        for action in ("tick", "untick"):
            for fields in ({"id": "nope"}, {}):
                self.assertEqual(404, self.post(f"/milestones/{action}", fields).status)
            self.assertEqual(405, self.get(f"/milestones/{action}").status)
        self.assertEqual(["a"], self.ticked())

    def test_any_id_can_be_ticked_and_is_escaped(self):
        odd = 'a b/"<é>&'
        self.use([milestone(odd, 0, 3, title="<b>", source=self.items[0]["source"])])
        response = self.post("/milestones/tick", {"id": odd})
        target = response.headers["Location"].split("#")[1]
        page = self.page()
        self.assertIn(f'id="{target}"', page)
        self.assertIn("1 done", page)
        self.assertNotIn("<b>", page)

    def test_each_item_shows_its_source_and_fetch_date(self):
        page = self.page()
        for id in ("a", "b", "b2", "c"):
            card = page.split(f'id="m-{id}"')[1].split("</li>")[0]
            self.assertIn(f'href="https://example.org/{id}"', card)
            self.assertIn(f"Publisher {id}", card)
            self.assertIn('fetched <time datetime="2026-12-01">1 December 2026</time>', card)

    def test_without_a_birth_date_it_asks_for_one_and_can_still_tick(self):
        self.post("/settings", {"name": "", "birth_date": "", "due_date": date.today().isoformat()})
        page = self.page()
        self.assertIn('<a href="/settings">Add a birth date</a>', page)
        self.assertEqual({""}, {label for _, label, _ in self.groups()})
        self.post("/milestones/tick", {"id": "a"})
        self.assertIn("1 done · 3 not ticked", self.page())

    def test_it_reassures_only_in_a_sources_words_and_never_gives_a_verdict(self):
        self.born(30)  # everything lies behind and nothing is ticked
        page = self.page()
        self.assertNotIn("talk to a doctor", page)  # the app writes no advice of its own
        self.assertNotRegex(page.lower(), VERDICTS)
        self.use(self.items, notes=[note("calm", 0, 36, REASSURANCE)])
        page = self.page()
        self.assertIn(REASSURANCE, page)
        self.assertIn('href="https://example.org/calm"', page)
        self.assertNotRegex(page.lower(), VERDICTS)

    def test_no_content_still_gives_a_page(self):
        self.use()
        self.assertIn("No milestones are listed yet", self.page())


class SampleMilestonesTest(AppTestCase):
    def test_samples_are_labelled(self):
        self.app = App(self.data_dir, content_dir=SAMPLES)
        samples = sum(item.sample for item in self.app.content.milestones)
        self.assertTrue(samples)
        self.assertEqual(samples, self.text("/milestones").count("Sample, not medical information"))
