import re
import sys
import tempfile
import textwrap
from pathlib import Path

from app.application import App
from tests.support import AppTestCase

BAR = ["now", "milestones", "memories", "ideas"]


class ShellTest(AppTestCase):
    def test_bottom_bar_has_the_four_screens_in_order(self):
        for slug in BAR:
            page = self.text(f"/{slug}")
            bar = page.split('<nav class="bottom-bar"')[1].split("</nav>")[0]
            self.assertEqual([f"/{s}" for s in BAR], re.findall(r'href="([^"]+)"', bar))
            self.assertEqual([f"/{slug}"], re.findall(r'href="([^"]+)" aria-current="page"', bar))
            self.assertIn('href="/settings"', page)

    def test_each_screen_has_its_own_template_and_styles(self):
        for screen in self.app.screens:
            self.assertTrue((screen.directory / "template.html").is_file(), screen.slug)
            self.assertIn(f"/static/{screen.slug}/styles.css", self.text(f"/{screen.slug}"))
            styles = self.get(f"/static/{screen.slug}/styles.css")
            self.assertEqual(200, styles.status)
            self.assertIn("text/css", styles.headers["Content-Type"])

    def test_pages_are_set_up_for_phones_and_dark_mode(self):
        page = self.text("/now")
        self.assertIn("width=device-width", page)
        self.assertIn("viewport-fit=cover", page)
        styles = self.get("/static/shared/base.css").body.decode()
        self.assertIn("prefers-color-scheme: dark", styles)
        self.assertIn("safe-area-inset-bottom", styles)

    def test_root_goes_to_now(self):
        response = self.get("/")
        self.assertEqual((303, "/now"), (response.status, response.headers["Location"]))

    def test_unknown_pages_and_methods(self):
        self.assertEqual(404, self.get("/nothing").status)
        self.assertEqual(404, self.get("/now/nothing").status)
        self.assertEqual(405, self.post("/now", {}).status)

    def test_static_files_stay_inside_their_folder(self):
        for path in (
            "/static/shared/../config.py",
            "/static/shared/..%2F..%2Fapp%2Fstatic%2Fbase.py",
            "/static/now/../__init__.py",
            "/static/now/../../settings/static/styles.css",
            "/static/now/%2E%2E/icon.svg",
            "/static/shared/%00.css",
            "/static/nobody/styles.css",
        ):
            self.assertEqual(404, self.get(path).status, path)


class NewScreenTest(AppTestCase):
    """A screen is added by creating its package, without editing shared files."""

    def test_a_new_package_brings_its_route_template_and_table(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        screen = Path(folder.name) / "extra_screens" / "diary"
        (screen / "migrations").mkdir(parents=True)
        (screen.parent / "__init__.py").write_text("")
        (screen / "__init__.py").write_text(textwrap.dedent("""
            from app.web import Screen

            SCREEN = Screen(title="Diary", order=1)

            @SCREEN.get("/{id}")
            def show(request):
                request.db.execute("INSERT INTO diary_entry (word) VALUES (?)", (request.params["id"],))
                return request.page(word=request.params["id"])
        """))
        (screen / "template.html").write_text("<p>${word}</p>")
        (screen / "migrations" / "0001_entry.sql").write_text("CREATE TABLE diary_entry (word TEXT);")
        sys.path.insert(0, folder.name)
        self.addCleanup(sys.path.remove, folder.name)
        self.addCleanup(lambda: [sys.modules.pop(m) for m in list(sys.modules) if m.startswith("extra_screens")])
        import extra_screens

        app = App(self.data_dir, package=extra_screens)
        response = app.handle("GET", "/diary/%3Cb%3E")
        self.assertEqual(200, response.status)
        self.assertIn("<p>&lt;b&gt;</p>", response.body.decode())
        self.assertIn('href="/diary"', response.body.decode())
