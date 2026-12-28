from datetime import date, timedelta

from tests.test_milestones import REASSURANCE, VERDICTS, ContentTestCase as _ContentTestCase, milestone, note


def activity(id, start, end, **extra):
    item = milestone(id, start, end, steps=[f"Step for {id}"], **extra)
    del item["area"]
    return item


class NowTest(_ContentTestCase):
    def setUp(self):
        super().setUp()
        self.use(
            [milestone("old", 0, 3), milestone("cur", 4, 6)]
            + [milestone(f"next{n}", 6 + n, 9 + n) for n in range(1, 6)],
            [activity("early", 0, 3), activity("fits", 3, 5), activity("later", 6, 8)],
        )

    def sections(self):
        page = self.text("/now")
        expected, rest = page.split("What to expect at this age</h2>")[1].split("Coming up</h2>")
        ahead, ideas = rest.split("What you can do to help</h2>")
        return expected, ahead, ideas

    def test_shows_this_age_the_next_few_and_how_to_help(self):
        self.born(5)
        expected, ahead, ideas = self.sections()
        self.assertIn("Title cur", expected)
        self.assertNotIn("Title old", expected)
        self.assertNotIn("Title next", expected)
        self.assertEqual(
            [True, True, True, False, False], [f"Title next{n}" in ahead for n in range(1, 6)]
        )
        self.assertIn("Step for fits", ideas)
        self.assertNotIn("Title early", ideas)
        self.assertNotIn("Title later", ideas)
        for part, id in ((expected, "cur"), (ahead, "next1"), (ideas, "fits")):
            self.assertIn(f'href="https://example.org/{id}"', part)
            self.assertIn('fetched <time datetime="2026-12-01">', part)

    def test_it_follows_the_babys_age(self):
        self.born(7)
        expected, ahead, ideas = self.sections()
        self.assertIn("Title next1", expected)
        self.assertNotIn("Title next1", ahead)
        self.assertIn("Title next2", ahead)
        self.assertIn("Title later", ideas)

    def test_links_lead_to_the_other_screens(self):
        self.born(5)
        page = self.text("/now")
        for link in ("/milestones#m-cur", "/milestones#now", "/ideas", "/memories", "/settings"):
            self.assertIn(f'href="{link}"', page)
        checklist = self.text("/milestones")
        self.assertIn('id="m-cur"', checklist)
        self.assertIn('id="now"', checklist)

    def test_ticked_milestones_are_done_here_and_no_longer_coming_up(self):
        self.born(5)
        for id in ("cur", "next1"):
            self.post("/milestones/tick", {"id": id})
        expected, ahead, _ = self.sections()
        self.assertIn("Done · Movement", expected)
        self.assertNotIn("Title next1", ahead)
        self.assertIn("Title next4", ahead)

    def test_a_long_list_folds_but_loses_nothing(self):
        self.use([milestone(f"m{n}", 4, 6) for n in range(8)])
        self.born(5)
        expected, _, _ = self.sections()
        self.assertIn("Show 3 more", expected)
        self.assertEqual(8, expected.count("Title m"))

    def test_an_age_without_content_says_so(self):
        self.use()
        self.born(5)
        page = self.text("/now")
        self.assertIn("No milestones are listed for exactly this age", page)
        self.assertIn("Nothing further is listed yet", page)
        self.assertIn("No ideas are listed for exactly this age", page)

    def test_without_a_birth_date_it_asks_for_one(self):
        due = (date.today() + timedelta(days=14)).isoformat()
        for due_date in ("", due):
            self.post("/settings", {"name": "", "birth_date": "", "due_date": due_date})
            page = self.text("/now")
            self.assertIn('href="/settings">Add a birth date</a>', page)
            self.assertNotIn("What to expect at this age", page)

    def test_it_reassures_only_in_a_sources_words_and_never_gives_a_verdict(self):
        self.born(5)
        page = self.text("/now")
        self.assertNotIn("talk to a doctor", page)  # the app writes no advice of its own
        self.assertNotRegex(page.lower(), VERDICTS)
        self.use(notes=[note("calm", 0, 12, REASSURANCE), note("older", 24, 36, "For later.")])
        page = self.text("/now")
        self.assertIn(REASSURANCE, page)
        self.assertIn('href="https://example.org/calm"', page)
        self.assertNotIn("For later.", page)
        self.assertNotRegex(page.lower(), VERDICTS)

    def test_samples_are_labelled(self):
        self.use([milestone("s", 4, 6, sample=True)], [activity("t", 4, 6, sample=True)])
        self.born(5)
        page = self.text("/now")
        self.assertIn("Sample, not medical information", page)
        self.assertIn("Sample, not medical advice", page)
