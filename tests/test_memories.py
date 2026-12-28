import re
import sqlite3
import tempfile
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path

from app import db
from app.application import App
from tests.support import SAMPLES, AppTestCase


class MemoriesTest(AppTestCase):
    def setUp(self):
        super().setUp()
        self.app = App(self.data_dir, content_dir=SAMPLES)

    def fields(self, title="First roll", happened_on="2026-03-10", note="", milestone_id=""):
        return {"title": title, "happened_on": happened_on, "note": note, "milestone_id": milestone_id}

    def add(self, *args, **kwargs):
        response = self.post("/memories/new", self.fields(*args, **kwargs))
        self.assertEqual(303, response.status)

    def rows(self):
        with closing(sqlite3.connect(Path(self.data_dir) / "app.db")) as conn:
            return conn.execute(
                "SELECT id, title, happened_on, note, milestone_id FROM memories_entry ORDER BY id"
            ).fetchall()

    def born(self, birth_date="", due_date=""):
        self.post("/settings", {"name": "", "birth_date": birth_date, "due_date": due_date})

    def ages(self):
        return re.findall(r'class="memory-age">([^<]*)<', self.text("/memories"))

    def test_empty_screen_invites_a_first_memory(self):
        page = self.text("/memories")
        self.assertIn("No memories yet", page)
        self.assertIn('href="/memories/new"', page)
        self.assertIn(f'value="{date.today().isoformat()}"', self.text("/memories/new"))

    def test_an_added_memory_is_kept_after_a_restart(self):
        self.add(note="On the mat.\r\nTwice!", milestone_id="sample-milestone-movement")
        self.app = App(self.data_dir, content_dir=SAMPLES)
        self.assertEqual(
            [(1, "First roll", "2026-03-10", "On the mat.\nTwice!", "sample-milestone-movement")],
            self.rows(),
        )
        page = self.text("/memories")
        for part in ("First roll", "10 March 2026", "On the mat.\nTwice!",
                     "Sample placeholder: a movement milestone", "Sample, not medical information"):
            self.assertIn(part, page)

    def test_newest_first_by_date_then_by_entry(self):
        self.add("Middle", "2026-02-01")
        self.add("Newest", "2026-03-01")
        self.add("Oldest", "2025-12-31")
        self.add("Middle, added later", "2026-02-01")
        self.assertEqual(
            ["Newest", "Middle, added later", "Middle", "Oldest"],
            re.findall(r"<h2>([^<]*)</h2>", self.text("/memories")),
        )

    def test_shows_the_age_on_the_day_of_the_memory(self):
        self.born("2026-01-31")
        for day in ("2026-01-30", "2026-01-31", "2026-02-10", "2026-05-02"):
            self.add(happened_on=day)
        self.assertEqual(
            ["3 months, 2 days old", "1 week, 3 days old", "Day of birth", "Before birth"], self.ages()
        )
        self.born("2026-01-30")
        self.assertEqual("Day of birth", self.ages()[-1], "ages follow a corrected birth date")

    def test_without_a_birth_date_no_age_is_claimed(self):
        self.born(due_date="2026-03-01")
        self.add()
        self.assertEqual([""], self.ages())
        self.assertIn("Add a birth date in", self.text("/memories"))

    def test_edit_changes_only_that_memory(self):
        self.add("One", milestone_id="sample-milestone-movement")
        self.add("Two")
        page = self.text("/memories/1/edit")
        self.assertIn('value="One"', page)
        self.assertIn('value="2026-03-10"', page)
        self.assertIn('value="sample-milestone-movement" selected', page)
        response = self.post("/memories/1/edit", self.fields("Changed", "2026-03-11", "New note"))
        self.assertEqual(303, response.status)
        self.assertEqual(
            [(1, "Changed", "2026-03-11", "New note", None), (2, "Two", "2026-03-10", "", None)],
            self.rows(),
        )

    def test_deleting_needs_confirmation(self):
        self.add("One")
        self.add("Two")
        page = self.text("/memories/2/delete")
        self.assertIn("Delete this memory?", page)
        self.assertIn("Two", page)
        response = self.post("/memories/2/delete", {})
        self.assertEqual("/memories/2/delete", response.headers["Location"])
        self.assertEqual(2, len(self.rows()), "nothing is deleted before the confirmation")

        self.assertEqual(303, self.post("/memories/2/delete", {"confirm": "yes"}).status)
        self.assertEqual(["One"], [row[1] for row in self.rows()])
        self.add("Three")
        self.assertEqual(404, self.post("/memories/2/delete", {"confirm": "yes"}).status)
        self.assertEqual(["One", "Three"], [row[1] for row in self.rows()], "an id is never reused")

    def test_bad_input_is_refused_and_nothing_is_changed(self):
        self.add("Kept", note="Kept note")
        before = self.rows()
        tomorrow = (date.today() + timedelta(days=1)).isoformat()
        for fields in (
            self.fields(title="  "),
            self.fields(title="x" * 121),
            self.fields(note="x" * 5001),
            self.fields(happened_on=""),
            self.fields(happened_on="2026-02-30"),
            self.fields(happened_on="20260301"),
            self.fields(happened_on=tomorrow),
            self.fields(milestone_id="no-such-milestone"),
            {"title": "Only a title"},
            {},
        ):
            for path in ("/memories/new", "/memories/1/edit"):
                self.assertEqual(400, self.post(path, fields).status, (path, fields))
        self.assertEqual(before, self.rows())

    def test_a_refused_form_keeps_what_was_typed(self):
        page = self.post("/memories/new", self.fields(
            "", "2026-03-10", "Long story", "sample-milestone-language")).body.decode()
        self.assertIn("Give the memory a title.", page)
        self.assertIn("Long story</textarea>", page)
        self.assertIn('value="sample-milestone-language" selected', page)

    def test_text_is_escaped_everywhere(self):
        self.add("<b>$title</b>", note="</textarea><i>")
        for path in ("/memories", "/memories/1/edit", "/memories/1/delete"):
            page = self.text(path)
            self.assertIn("&lt;b&gt;$title&lt;/b&gt;", page)
            self.assertNotIn("<b>", page)
            self.assertNotIn("<i>", page)

    def test_unknown_memories_are_not_found(self):
        for path in ("/memories/9/edit", "/memories/x/edit", "/memories/9/delete"):
            self.assertEqual(404, self.get(path).status, path)
            self.assertEqual(404, self.post(path, {**self.fields(), "confirm": "yes"}).status, path)

    def test_a_milestone_that_left_the_content_keeps_its_link(self):
        self.add(milestone_id="sample-milestone-movement")
        with tempfile.TemporaryDirectory() as no_content:
            self.app = App(self.data_dir, content_dir=no_content)
        self.assertIn("First roll", self.text("/memories"))
        self.assertIn('value="sample-milestone-movement" selected', self.text("/memories/1/edit"))
        response = self.post("/memories/1/edit", self.fields("Renamed", milestone_id="sample-milestone-movement"))
        self.assertEqual(303, response.status)
        self.assertEqual("sample-milestone-movement", self.rows()[0][4])


class MemoriesMigrationTest(AppTestCase):
    def test_a_database_from_before_this_screen_is_upgraded_and_keeps_its_profile(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / "app.db"
            db.migrate(database, [(db.CORE_FEATURE, db.CORE_MIGRATIONS)])
            with closing(sqlite3.connect(database)) as conn:
                conn.execute("INSERT INTO profile (id, name) VALUES (1, 'Sam')")
                conn.commit()
            app = App(folder)
            self.assertEqual(200, app.handle("GET", "/memories").status)
            with closing(sqlite3.connect(database)) as conn:
                self.assertEqual([("Sam",)], conn.execute("SELECT name FROM profile").fetchall())
                self.assertEqual([(0,)], conn.execute("SELECT count(*) FROM memories_entry").fetchall())
