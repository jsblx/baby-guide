import json
import tempfile
import unittest
from pathlib import Path

from app.content import CONTENT_DIR, ContentError, load_content
from tests.support import SAMPLES

SOURCE = {"name": "A source", "url": "https://example.org/a", "fetched": "2025-03-14"}
MILESTONE = {"id": "m", "title": "T", "area": "movement", "age_months": {"from": 1, "to": 2}, "source": SOURCE}
ACTIVITY = {"id": "a", "title": "T", "age_months": {"from": 0, "to": 0}, "steps": ["One"], "source": SOURCE}


class ContentTest(unittest.TestCase):
    def load(self, **files):
        with tempfile.TemporaryDirectory() as folder:
            for name, data in files.items():
                Path(folder, f"{name}.json").write_text(json.dumps(data))
            return load_content(folder)

    def test_the_app_ships_links_and_no_text_to_show_as_fact(self):
        content = load_content(CONTENT_DIR)
        self.assertEqual(((), (), ()), (content.milestones, content.activities, content.notes))
        self.assertTrue(content.links)

    def test_the_samples_load_and_are_labelled(self):
        content = load_content(SAMPLES)
        self.assertTrue(content.milestones and content.activities)
        for item in content.milestones + content.activities:
            self.assertTrue(item.sample, item.id)
            self.assertIn("Sample placeholder", item.title)
            self.assertIn("not a real source", item.source.name)
            self.assertIn("example.com", item.source.url)

    def test_every_content_file_in_the_repository_is_valid(self):
        load_content()

    def test_items_keep_their_fields(self):
        content = self.load(one={"format": 1, "milestones": [MILESTONE], "activities": [ACTIVITY]})
        milestone, activity = content.milestones[0], content.activities[0]
        self.assertEqual(("movement", 1, 2), (milestone.area, milestone.age.start, milestone.age.end))
        self.assertTrue(milestone.age.includes(2))
        self.assertFalse(milestone.age.includes(3))
        self.assertEqual("2025-03-14", milestone.source.fetched.isoformat())
        self.assertEqual((("One",), None, None), (activity.steps, activity.video_url, activity.area))

    def test_broken_items_are_refused(self):
        broken = {
            "milestones": [
                {k: v for k, v in MILESTONE.items() if k != "source"},
                {**MILESTONE, "source": {"name": "A", "url": "https://example.org"}},
                {**MILESTONE, "source": {**SOURCE, "url": "javascript:alert(1)"}},
                {**MILESTONE, "source": {**SOURCE, "fetched": "yesterday"}},
                {**MILESTONE, "area": "flying"},
                {**MILESTONE, "age_months": {"from": 3, "to": 2}},
                {**MILESTONE, "titel": "typo"},
            ],
            "activities": [
                {**ACTIVITY, "steps": []},
                {**ACTIVITY, "video_url": "data:text/html,x"},
            ],
        }
        for kind, items in broken.items():
            for item in items:
                with self.subTest(item=item), self.assertRaisesRegex(ContentError, "bad.json"):
                    self.load(bad={"format": 1, kind: [item]})

    def test_a_link_with_a_date_is_refused(self):
        link = {"id": "l", "name": "N", "title": "T", "url": "https://example.org/", "reason": "R"}
        self.assertEqual("T", self.load(one={"format": 1, "links": [link]}).links[0].title)
        with self.assertRaisesRegex(ContentError, "links.json, .*unknown checked"):
            self.load(links={"format": 1, "links": [{**link, "checked": "2025-03-14"}]})

    def test_ids_are_unique_across_files(self):
        data = {"format": 1, "milestones": [MILESTONE]}
        with self.assertRaisesRegex(ContentError, "already used in one.json"):
            self.load(one=data, two=data)
