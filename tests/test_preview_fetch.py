"""The preview fills itself with content. The pages are the made-up samples of
the updater's tests; nothing touches the network."""

import logging
import threading
from unittest import mock

from app import preview
from app.application import App
from app.update import run
from app.update.sources import Site
from tests.support import AppTestCase
from tests.test_sources import FAKE_NHS, MLP_PAGE, MLP_URL, NHS_URL, nhs_page
from tests.test_update import MILESTONES_URL, SECOND, FakeWeb, fetcher, milestones_page, milestones_reader

# The sample milestones, for ages around the made-up baby's.
MILESTONES = Site("hse", "Second source", (milestones_reader((6, 8)), *SECOND.pages[1:]))
SITES = (FAKE_NHS, MILESTONES)
SCREENS = ("/now", "/milestones", "/ideas")
MAIN = (*SCREENS, "/memories")
FETCHING = "Fetching milestones and ideas from official health sources"


def web(pages=None):
    return FakeWeb({
        NHS_URL: nhs_page(),
        MLP_URL: MLP_PAGE,
        MILESTONES_URL: milestones_page("6 months", "8 months"),
        **(pages or {}),
    })


class Held:
    """A web that waits, at one address, until it is let go."""

    def __init__(self, url):
        self.url = url
        self.web = web()
        self.reached = threading.Event()
        self.go = threading.Event()

    def __call__(self, url):
        if url == self.url:
            self.reached.set()
            self.go.wait(10)
        return self.web(url)


class FetchTest(AppTestCase):
    def setUp(self):
        super().setUp()
        preview.add_examples(self.app)

    def start(self, send, sites=SITES):
        thread = preview.start_fetch(self.app, sites=sites, fetcher=fetcher(send), say=lambda text: None)
        self.addCleanup(thread.join, 10)
        return thread

    def fetch(self, send=None, sites=SITES):
        thread = self.start(send or web(), sites)
        thread.join(10)
        self.assertFalse(thread.is_alive())

    def hold(self, url):
        held = Held(url)
        thread = self.start(held)
        self.addCleanup(held.go.set)
        self.assertTrue(held.reached.wait(10))
        return held, thread

    def test_every_screen_has_content_for_the_baby_without_a_restart(self):
        self.fetch()
        now = self.text("/now")
        self.assertIn("6 months, ", now)
        self.assertIn("Wave 6 months", now)
        self.assertIn("Spoon in a tin", now)
        self.assertNotIn("No milestones are listed for exactly this age", now)
        self.assertIn("Wave 8 months", self.text("/milestones"))
        self.assertIn("Humming time", self.text("/ideas"))
        for path in MAIN:
            with self.subTest(path):
                page = self.text(path)
                self.assertNotIn('role="status"', page)
                self.assertNotIn("nothing from a health source", page)
                self.assertNotIn("Refresh", self.get(path).headers)

    def test_the_app_answers_while_fetching_and_says_so(self):
        held, thread = self.hold(f"{NHS_URL}")
        for path in MAIN:
            with self.subTest(path):
                page = self.text(path)
                self.assertIn(FETCHING, page)
                self.assertIn("nothing from a health source to show here yet", page)
                self.assertNotIn("app.update", page)
                self.assertIn("Refresh", self.get(path).headers)
        held.go.set()
        thread.join(10)
        self.assertNotIn(FETCHING, self.text("/now"))

    def test_a_page_with_a_form_never_reloads_by_itself(self):
        self.hold(NHS_URL)
        for path in ("/settings", "/memories/new", "/memories/1/edit"):
            self.assertNotIn("Refresh", self.get(path).headers)

    def test_each_source_is_shown_as_soon_as_it_is_fetched(self):
        self.hold(MILESTONES_URL)
        self.assertIn("Tummy games", self.text("/ideas"))
        self.assertIn(FETCHING, self.text("/ideas"))
        self.assertNotIn("Wave", self.text("/milestones"))

    def test_a_restart_shows_all_of_the_last_content_while_it_fetches_again(self):
        self.fetch()
        self.app = App(self.data_dir)
        self.hold(MILESTONES_URL)  # the first source has been saved again by now
        self.assertIn("Wave 6 months", self.text("/milestones"))
        self.assertIn("Tummy games", self.text("/ideas"))

    def test_when_every_source_fails_the_screens_say_so_and_work(self):
        self.fetch(web({NHS_URL: 500, MILESTONES_URL: OSError("no network")}))
        for path in MAIN:
            with self.subTest(path):
                page = self.text(path)
                self.assertIn(f"Could not fetch from: {FAKE_NHS.name}; Second source.", page)
                self.assertIn(preview.TRY_AGAIN, page)
                self.assertNotIn(FETCHING, page)
                self.assertNotIn("Refresh", self.get(path).headers)

    def test_when_one_source_fails_it_is_named_and_the_other_shown(self):
        self.fetch(web({NHS_URL: 500}))
        page = self.text("/milestones")
        self.assertIn(f"Could not fetch from: {FAKE_NHS.name}. {preview.TRY_AGAIN}", page)
        self.assertIn("Wave 6 months", page)

    def test_an_unexpected_error_is_said_and_the_app_keeps_running(self):
        logging.disable(logging.CRITICAL)
        self.addCleanup(logging.disable, logging.NOTSET)
        with mock.patch.object(run, "update", side_effect=RuntimeError("made-up")):
            self.fetch()
        for path in MAIN:
            self.assertIn("Fetching from the official health sources failed.", self.text(path))

    def test_the_made_up_ticks_come_with_the_milestones_and_only_once(self):
        self.assertNotIn(" done", self.text("/milestones"))
        self.fetch()
        self.assertIn("3 done", self.text("/milestones"))
        self.assertIn("Wave 6 months", self.text("/memories"))  # the linked memory
        for item in self.app.content.milestones:
            self.post("/milestones/untick", {"id": item.id})
        self.fetch()
        self.assertIn("0 done", self.text("/milestones"))

    def test_a_changed_baby_gets_no_made_up_ticks(self):
        self.post("/settings", {"name": "Changed", "birth_date": "", "due_date": ""})
        self.fetch()
        self.assertIn("0 done", self.text("/milestones"))

    def test_without_the_preview_there_is_no_status_and_no_reload(self):
        for path in SCREENS:
            page = self.text(path)
            self.assertIn("Run python3 -m app.update, then restart the app.", page)
            self.assertNotIn('role="status"', page)
            self.assertNotIn("Refresh", self.get(path).headers)
