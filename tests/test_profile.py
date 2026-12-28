import unittest
from datetime import date, timedelta

from app.ages import add_months, current_age
from app.application import App
from tests.support import AppTestCase


class AgeTest(unittest.TestCase):
    def age(self, birth=None, due=None, today=date(2026, 12, 28)):
        return current_age(birth, due, today).text

    def test_age_after_birth(self):
        self.assertEqual("Born today", self.age(date(2026, 12, 28)))
        self.assertEqual("1 day old", self.age(date(2026, 12, 27)))
        self.assertEqual("2 weeks, 3 days old", self.age(date(2026, 12, 11)))
        self.assertEqual("3 months old", self.age(date(2026, 9, 28)))
        self.assertEqual("2 months, 29 days old", self.age(date(2026, 9, 29)))
        self.assertEqual("2 years, 1 month old", self.age(date(2024, 11, 20)))

    def test_month_ends(self):
        self.assertEqual(date(2027, 2, 28), add_months(date(2027, 1, 31), 1))
        self.assertEqual("1 month old", self.age(date(2027, 1, 31), today=date(2027, 2, 28)))
        self.assertEqual("1 month, 1 day old", self.age(date(2027, 1, 31), today=date(2027, 3, 1)))
        self.assertEqual("12 months old", self.age(date(2028, 2, 29), today=date(2029, 2, 28)))

    def test_before_birth(self):
        self.assertEqual("Due in 2 weeks, 1 day", self.age(due=date(2027, 1, 12)))
        self.assertEqual("Due today", self.age(due=date(2026, 12, 28)))
        self.assertEqual("3 days past the due date", self.age(due=date(2026, 12, 25)))

    def test_birth_date_wins_and_nothing_means_no_age(self):
        self.assertEqual("1 day old", self.age(date(2026, 12, 27), date(2027, 3, 1)))
        self.assertIsNone(current_age(None, None, date(2026, 12, 28)))


class SettingsTest(AppTestCase):
    def fields(self, name="", birth_date="", due_date=""):
        return {"name": name, "birth_date": birth_date, "due_date": due_date}

    def test_saved_profile_is_shown_with_its_age_after_a_restart(self):
        born = (date.today() - timedelta(days=10)).isoformat()
        response = self.post("/settings", self.fields("Sam <3", born))
        self.assertEqual(303, response.status)
        self.app = App(self.data_dir)
        for path in ("/now", "/settings"):
            page = self.text(path)
            self.assertIn("1 week, 3 days old", page)
            self.assertIn("Sam &lt;3", page)
        self.assertIn(f'value="{born}"', self.text("/settings"))

    def test_due_date_only(self):
        due = (date.today() + timedelta(days=14)).isoformat()
        self.post("/settings", self.fields(due_date=due))
        self.assertIn("Due in 2 weeks", self.text("/now"))

    def test_everything_is_optional_and_can_be_cleared(self):
        self.post("/settings", self.fields("Sam", date.today().isoformat()))
        self.assertEqual(303, self.post("/settings", self.fields()).status)
        page = self.text("/now")
        self.assertIn("Your baby", page)
        self.assertIn("Add a birth date or due date", page)

    def test_bad_input_is_refused_and_nothing_is_changed(self):
        self.post("/settings", self.fields("Kept"))
        tomorrow = (date.today() + timedelta(days=1)).isoformat()
        for fields in (
            self.fields(birth_date=tomorrow),
            self.fields(birth_date="2026-02-30"),
            self.fields(due_date="20260101"),
            self.fields("x" * 81),
            {},
        ):
            self.assertEqual(400, self.post("/settings", fields).status, fields)
        self.assertIn("Kept", self.text("/now"))
