import html
import unittest
from pathlib import Path
from unittest import mock

from app import config, server
from tests.support import AppTestCase

APP = Path(config.__file__).parent


class AppNameTest(AppTestCase):
    def pages(self):
        responses = [self.get(f"/{screen.slug}") for screen in self.app.screens]
        responses.append(self.get("/no-such-page"))
        return [response.body.decode() for response in responses]

    def test_changing_the_name_changes_every_page(self):
        old = config.APP_NAME
        new = "Renamed <App> & Co"
        shown = html.escape(new)
        with mock.patch.object(config, "APP_NAME", new):
            for page in self.pages():
                self.assertIn(f"· {shown}</title>", page)
                self.assertIn(f'<span class="app-name">{shown}</span>', page)
                self.assertIn(f'name="apple-mobile-web-app-title" content="{shown}"', page)
                self.assertNotIn(old, page)
                self.assertNotIn(new, page, "the name must be escaped")
            self.assertIn(f"{shown} keeps this", self.text("/settings"))
            self.assertIn(f"Back to {shown}", self.get("/no-such-page").body.decode())

    def test_command_line_help_uses_the_name(self):
        with mock.patch.object(config, "APP_NAME", "Renamed App"):
            with mock.patch("sys.stdout") as out:
                with self.assertRaises(SystemExit):
                    server.parse_args(["--help"])
        written = "".join(call.args[0] for call in out.write.call_args_list)
        self.assertIn("Run Renamed App.", written)


class NameIsSetOnceTest(unittest.TestCase):
    def test_no_other_file_of_the_app_spells_the_name(self):
        name = config.APP_NAME.lower()
        variants = {name, name.replace(" ", ""), name.replace(" ", "-"), name.replace(" ", "_")}
        found = {}
        for path in APP.rglob("*"):
            if not path.is_file() or "__pycache__" in path.parts:
                continue
            text = path.read_text(encoding="utf-8", errors="ignore").lower()
            count = sum(text.count(variant) for variant in variants)
            if count:
                found[path.relative_to(APP).as_posix()] = count
        self.assertEqual({"config.py": 1}, found, "read config.APP_NAME instead")
