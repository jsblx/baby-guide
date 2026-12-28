import json
import re
import tempfile
from datetime import date, timedelta
from pathlib import Path

from app.ages import add_months
from app.application import App
from tests.support import AppTestCase

SOURCE = {"name": "A source", "url": "https://example.org/a", "fetched": "2026-03-04"}


def activity(id, start, end, **extra):
    return {
        "id": id,
        "title": f"Idea {id}",
        "age_months": {"from": start, "to": end},
        "steps": [f"First {id}", f"Then {id}"],
        "source": SOURCE,
        **extra,
    }


ACTIVITIES = [
    activity("newborn", 0, 1, area="movement"),
    activity("talk", 3, 5, area="language", video_url="https://example.org/video?a=1&b=2"),
    activity("play", 4, 4, area="social", sample=True),
    activity("anyarea", 3, 8),
]


class IdeasTest(AppTestCase):
    def setUp(self):
        super().setUp()
        self.use(ACTIVITIES)

    def use(self, activities):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        Path(folder.name, "ideas.json").write_text(json.dumps({"format": 1, "activities": activities}))
        self.app = App(self.data_dir, content_dir=folder.name)

    def baby(self, months=None, due_date=""):
        birth = "" if months is None else add_months(date.today(), -months).isoformat()
        response = self.post("/settings", {"name": "", "birth_date": birth, "due_date": due_date})
        self.assertEqual(303, response.status)

    def shown(self, query=""):
        return re.findall(r"<h2>Idea (\w+)</h2>", self.text("/ideas", query))

    def test_defaults_to_the_babys_current_age(self):
        self.baby(4)
        self.assertEqual(["talk", "anyarea", "play"], self.shown())
        page = self.text("/ideas")
        self.assertIn('<option value="4" selected>4 months</option>', page)
        self.assertIn("current age", page)

    def test_without_a_date_all_ages_are_shown(self):
        self.assertEqual(["newborn", "talk", "anyarea", "play"], self.shown())
        self.assertIn('href="/settings">Add a birth date', self.text("/ideas"))

    def test_before_birth_the_newborn_ideas_are_shown(self):
        self.baby(due_date=(date.today() + timedelta(days=30)).isoformat())
        self.assertEqual(["newborn"], self.shown())

    def test_another_age_or_all_ages_can_be_picked(self):
        self.baby(4)
        self.assertEqual(["newborn"], self.shown("age=1"))
        self.assertIn('href="/ideas">Back to your baby', self.text("/ideas", "age=1"))
        self.assertEqual(["newborn", "talk", "anyarea", "play"], self.shown("age=all"))

    def test_areas_narrow_the_list_and_keep_a_picked_age(self):
        self.baby(4)
        self.assertEqual(["talk"], self.shown("area=language"))
        self.assertEqual(["newborn"], self.shown("age=0&area=movement"))
        # The age form sends the area along.
        self.assertIn('name="area" value="language"', self.text("/ideas", "area=language"))
        self.assertIn('href="/ideas?area=social"', self.text("/ideas"))
        self.assertIn('href="/ideas?age=1&amp;area=social"', self.text("/ideas", "age=1"))

    def test_bad_choices_fall_back_to_the_defaults(self):
        self.baby(4)
        for query in ("age=-1", "age=abc", "age=%C2%B2", "age=999", "age=" + "9" * 5000,
                      "area=flying", "age=&area="):
            with self.subTest(query=query[:20]):
                self.assertEqual(["talk", "anyarea", "play"], self.shown(query))

    def test_nothing_for_this_age_says_so(self):
        self.baby(30)
        self.assertEqual([], self.shown())
        page = self.text("/ideas")
        self.assertIn("No ideas for 30 months yet.", page)
        self.assertIn('href="/ideas?age=all"', page)
        self.assertIn("No Movement ideas for 4 months yet.", self.text("/ideas", "age=4&area=movement"))

    def test_an_item_opens_to_steps_source_date_and_video(self):
        card = self.text("/ideas", "area=language").split("<details>")[1].split("</details>")[0]
        opened = card.split("</summary>")[1]
        self.assertLess(opened.index("<li>First talk</li>"), opened.index("<li>Then talk</li>"))
        self.assertIn('href="https://example.org/a" rel="noopener noreferrer" target="_blank">A source</a>', opened)
        self.assertIn("fetched 2026-03-04", opened)
        self.assertIn(
            'href="https://example.org/video?a=1&amp;b=2" rel="noopener noreferrer" target="_blank"', opened
        )
        self.assertIn("opens outside the app", opened)

    def test_no_video_link_or_player_unless_the_item_has_one(self):
        page = self.text("/ideas", "area=social")
        self.assertNotIn("Watch a video", page)
        for tag in ("<iframe", "<video", "<embed", "<object"):
            self.assertNotIn(tag, self.text("/ideas", "age=all"))

    def test_samples_are_labelled_and_content_is_escaped(self):
        self.use([activity("x", 0, 1, sample=True, description="<script>a()</script>")])
        page = self.text("/ideas")
        self.assertIn("Sample, not medical advice", page.split("</summary>")[0])
        self.assertIn("&lt;script&gt;", page)
        self.assertNotIn("<script>a", page)

    def test_no_content_at_all(self):
        self.use([])
        self.assertIn("No ideas yet.", self.text("/ideas"))
