import contextlib
import http.client
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest import mock
from urllib.parse import urlencode

from app import config, preview, server
from app.application import App
from app.server import make_server
from tests.support import FORM, SAMPLES, AppTestCase

ROOT = Path(__file__).resolve().parent.parent
CODE = "test-code-42"
TAILNET = "my-mac.tail1234.ts.net"


def ask(port, method, path, body=None, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        conn.request(method, path, body, headers or {})
        response = conn.getresponse()
        return response.status, dict(response.getheaders()), response.read().decode()
    finally:
        conn.close()


class ExamplesTest(AppTestCase):
    def test_every_screen_has_made_up_data(self):
        # The app ships no milestones to tick, so the made-up ones of the tests are used.
        self.app = App(self.data_dir, content_dir=SAMPLES)
        preview.add_examples(self.app)
        now = self.text("/now")
        self.assertIn(preview.BABY_NAME, now)
        self.assertIn("6 months, ", now)
        memories = self.text("/memories")
        for title, _, note, _ in preview.MEMORIES:
            self.assertIn(title, memories)
            self.assertIn("Made-up example", note)
        self.assertNotIn("Before birth", memories)
        self.assertIn("2 done", self.text("/milestones"))

    def test_with_nothing_fetched_the_preview_says_so_and_ticks_nothing(self):
        preview.add_examples(self.app)
        page = self.text("/milestones")
        self.assertIn("Nothing has been fetched from a health source yet", page)
        self.assertNotIn("Sample", page)
        self.assertNotIn(" done", page)

    def test_the_age_is_right_on_any_day(self):
        for day in (date(2027, 1, 1), date(2027, 7, 31), date(2028, 2, 29), date(2026, 12, 28)):
            with self.subTest(day), tempfile.TemporaryDirectory() as folder:
                app = type(self.app)(folder)
                preview.add_examples(app, day)
                conn = sqlite3.connect(app.database)
                self.addCleanup(conn.close)
                birth = date.fromisoformat(conn.execute("SELECT birth_date FROM profile").fetchone()[0])
                self.assertEqual(6, preview.Profile("", birth).age(day).months)
                first = conn.execute(
                    "SELECT min(happened_on) FROM memories_entry"
                ).fetchone()[0]
                self.assertLess(birth.isoformat(), first)

    def test_a_restart_keeps_what_was_changed(self):
        preview.add_examples(self.app)
        before = self.text("/memories")
        preview.add_examples(self.app)
        self.assertEqual(before, self.text("/memories"))
        for name in ("Changed", ""):  # "": every field of the profile cleared
            self.post("/settings", {"name": name, "birth_date": "", "due_date": ""})
            preview.add_examples(self.app)
            self.assertIn(name or "Your baby", self.text("/now"))
            self.assertNotIn(preview.BABY_NAME, self.text("/now"))


class StartTest(unittest.TestCase):
    """Every start of the preview, also over what an earlier one kept."""

    def start(self, environ):
        with mock.patch.dict(os.environ, environ, clear=True), mock.patch("builtins.print"):
            with mock.patch.object(server, "make_server"), mock.patch.object(preview, "start_fetch"):
                server.main([])

    def test_every_start_has_a_made_up_baby_of_six_months(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        data = Path(folder.name) / "preview-data"
        today = date.today()
        # Kept from an earlier preview: a baby of three weeks and a memory of then.
        App(data)
        with contextlib.closing(sqlite3.connect(data / "app.db")) as conn, conn:
            conn.execute(
                "INSERT INTO profile (id, name, birth_date) VALUES (1, ?, ?)",
                (preview.BABY_NAME, (today - timedelta(days=21)).isoformat()),
            )
            conn.execute(
                "INSERT INTO memories_entry (title, happened_on, note) VALUES ('Old', ?, '')",
                (today.isoformat(),),
            )
        self.start({"PREVIEW": "1", "PREVIEW_CODE": CODE, "PORT": "8123", "HOME": folder.name})
        with contextlib.closing(sqlite3.connect(data / "app.db")) as conn:
            birth = date.fromisoformat(conn.execute("SELECT birth_date FROM profile").fetchone()[0])
            memories = conn.execute("SELECT title, happened_on FROM memories_entry").fetchall()
        self.assertEqual(6, preview.Profile("", birth).age(today).months)
        self.assertEqual({memory[0] for memory in preview.MEMORIES}, {title for title, _ in memories})
        for _, day in memories:
            self.assertTrue(birth.isoformat() < day <= today.isoformat(), day)


class GateTest(AppTestCase):
    def setUp(self):
        super().setUp()
        preview.add_examples(self.app)
        self.server = make_server(self.app, port=0, gate=preview.Gate(CODE, 1))
        self.server.RequestHandlerClass.log_message = lambda *args: None
        thread = threading.Thread(target=self.server.serve_forever, args=(0.05,))
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def ask(self, method, path, fields=None, **headers):
        headers = {name.replace("_", "-"): value for name, value in headers.items()}
        body = None
        if fields is not None:
            body, headers = urlencode(fields), {**FORM, **headers}
        return ask(self.server.server_address[1], method, path, body, headers)

    def sign_in(self, **headers):
        status, answer, _ = self.ask("POST", "/", {"code": CODE}, **headers)
        self.assertEqual((303, "/"), (status, answer["Location"]))
        return answer["Set-Cookie"]

    def assert_locked(self, answer):
        status, _, body = answer
        self.assertEqual(401, status)
        self.assertIn('name="code"', body)
        self.assertNotIn(preview.BABY_NAME, body)
        self.assertNotIn("bottom-bar\"", body)

    def test_nothing_is_served_before_the_code(self):
        paths = ["/", "/nothing", "/static/shared/base.css", "/memories/1/edit"]
        for path in paths + [f"/{screen.slug}" for screen in self.app.screens]:
            with self.subTest(path):
                self.assert_locked(self.ask("GET", path))
        self.assertEqual((401, ""), self.ask("HEAD", "/now")[::2])

    def test_nothing_is_changed_before_the_code(self):
        self.assert_locked(self.ask("POST", "/settings", {"name": "X", "birth_date": "", "due_date": ""}))
        self.assert_locked(self.ask("POST", "/memories/1/delete", {"confirm": "yes"}))
        self.assertIn(preview.BABY_NAME, self.text("/now"))
        self.assertIn(preview.MEMORIES[0][0], self.text("/memories"))

    def test_wrong_codes_are_refused(self):
        for fields in ({"code": "wrong"}, {"code": ""}, {}, {"code": "é"}, {"code": CODE + "x"}):
            with self.subTest(fields):
                answer = self.ask("POST", "/", fields)
                self.assert_locked(answer)
                self.assertNotIn("Set-Cookie", answer[1])
        self.assertIn("not right", self.ask("POST", "/", {"code": "wrong"})[2])

    def test_wrong_cookies_are_refused(self):
        for value in ("", "wrong", CODE, "\xe9"):
            with self.subTest(value):
                self.assert_locked(self.ask("GET", "/now", Cookie=f"preview_session_1={value}"))

    def test_the_code_opens_the_app(self):
        cookie = self.sign_in()
        self.assertIn("HttpOnly", cookie)
        self.assertIn("SameSite=Lax", cookie)
        self.assertNotIn(CODE, cookie)
        cookie = f"other=a b{{; {cookie.split(';')[0]}"
        status, _, body = self.ask("GET", "/now", Cookie=cookie)
        self.assertEqual(200, status)
        self.assertIn(preview.BABY_NAME, body)
        self.assertEqual(200, self.ask("GET", "/static/shared/base.css", Cookie=cookie)[0])
        # A double tap on the form's button.
        self.assertEqual(303, self.ask("POST", "/", {"code": CODE}, Cookie=cookie)[0])

    def test_the_cookie_is_https_only_when_the_phone_uses_https(self):
        self.assertNotIn("Secure", self.sign_in())
        self.assertIn("; Secure", self.sign_in(Host=TAILNET, X_Forwarded_Proto="https"))

    def test_the_tailscale_address_works_and_other_names_do_not(self):
        cookie = self.sign_in(Host=TAILNET, Origin=f"https://{TAILNET}").split(";")[0]
        for host in (TAILNET, f"{TAILNET}:8443", "100.101.102.103:9000", "[fd7a:115c:a1e0::1]:9000", "localhost"):
            with self.subTest(host):
                self.assertEqual(200, self.ask("GET", "/now", Host=host, Cookie=cookie)[0])
        for host in ("evil.example", "ts.net.evil.example", "evilts.net", "100.1.2.3", "192.168.1.5", ""):
            with self.subTest(host):
                self.assertEqual(403, self.ask("GET", "/now", Host=host, Cookie=cookie)[0])
                status, _, body = self.ask("GET", "/now", Host=host)
                self.assertEqual(403, status)
                self.assertNotIn("<", body, "no page of the app before the code")

    def test_posts_from_other_sites_are_refused(self):
        cookie = self.sign_in(Host=TAILNET).split(";")[0]
        fields = {"name": "Changed", "birth_date": "", "due_date": ""}
        for origin in ("https://evil.example", "null", "https://other.tail1234.ts.net"):
            with self.subTest(origin):
                sent = {"Host": TAILNET, "Origin": origin}
                self.assertEqual(403, self.ask("POST", "/settings", fields, Cookie=cookie, **sent)[0])
                self.assertEqual(403, self.ask("POST", "/", {"code": CODE}, **sent)[0])
        self.assertNotIn("Changed", self.text("/now"))
        own = {"Host": TAILNET, "Origin": f"https://{TAILNET}"}
        self.assertEqual(303, self.ask("POST", "/settings", fields, Cookie=cookie, **own)[0])
        self.assertIn("Changed", self.text("/now"))

    def test_a_large_body_is_refused_before_the_code(self):
        self.assertEqual(413, self.ask("POST", "/", Content_Length="5000")[0])


class SettingsTest(unittest.TestCase):
    GOOD = {"PREVIEW": "1", "PORT": "8123", "HOME": "/some/home", "PREVIEW_CODE": CODE}

    def test_reads_the_environment(self):
        settings = preview.read_settings(self.GOOD)
        self.assertEqual((8123, Path("/some/home/preview-data")), (settings.port, settings.data_dir))
        self.assertNotIn(CODE, repr(settings))

    def test_refuses_to_start_without_what_it_needs(self):
        for name, values in {
            "PREVIEW_CODE": (None, "", "  "),
            "PORT": (None, "", "0", "x", "70000"),
            "HOME": (None, "", "relative"),
        }.items():
            for value in values:
                environ = {**self.GOOD, name: value}
                if value is None:
                    del environ[name]
                with self.subTest(name=name, value=value):
                    with mock.patch.dict(os.environ, environ, clear=True):
                        with mock.patch.object(server, "App") as app:
                            with self.assertRaisesRegex(SystemExit, name):
                                server.main([])
                    app.assert_not_called()

    def test_without_preview_nothing_changes(self):
        for extra in ({}, {"PREVIEW": ""}, {"PREVIEW": "0"}):
            environ = {"PORT": "8123", "PREVIEW_CODE": CODE, **extra}
            with self.subTest(extra), mock.patch.dict(os.environ, environ, clear=True):
                with mock.patch.object(server, "App") as app, mock.patch("builtins.print"):
                    with mock.patch.object(server, "make_server") as make:
                        with mock.patch.object(preview, "add_examples") as add:
                            with mock.patch.object(preview, "start_fetch") as fetch:
                                server.main([])
                app.assert_called_once_with(server.DEFAULT_DATA_DIR)
                make.assert_called_once_with(app.return_value, "127.0.0.1", 8000, None)
                add.assert_not_called()
                fetch.assert_not_called()


class RunTest(unittest.TestCase):
    """The real command, as the preview starts it."""

    def test_starts_on_this_computer_only_with_example_data(self):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        home, real = Path(folder.name) / "home", Path(folder.name) / "real"
        home.mkdir()
        environ = {
            **os.environ,
            "PREVIEW": "1",
            "PREVIEW_CODE": CODE,
            "PORT": str(port),
            "HOME": str(home),
            "APP_DATA_DIR": str(real),
            "PYTHONUNBUFFERED": "1",
            # Nothing listens there: every fetch fails at once, on this computer.
            "http_proxy": "http://127.0.0.1:9",
            "https_proxy": "http://127.0.0.1:9",
        }
        for name in ("no_proxy", "NO_PROXY", "HTTP_PROXY", "HTTPS_PROXY"):
            environ.pop(name, None)
        # Options must not open the preview to the network or to real data.
        command = [sys.executable, "-m", "app", "--host", "0.0.0.0", "--data-dir", str(real)]
        process = subprocess.Popen(
            command, cwd=ROOT, env=environ, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True
        )
        self.addCleanup(process.stdout.close)
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        self.assertEqual(
            f"{config.APP_NAME} is running at http://127.0.0.1:{port}\n", process.stdout.readline()
        )
        self.assertEqual(401, self.first_answer(port)[0])
        status, headers, _ = ask(port, "POST", "/", urlencode({"code": CODE}), FORM)
        self.assertEqual(303, status)
        cookie = headers["Set-Cookie"].split(";")[0]
        self.assertIn(preview.BABY_NAME, ask(port, "GET", "/now", headers={"Cookie": cookie})[2])
        # The first pages come while the sources are still being asked.
        for path in ("/now", "/milestones", "/ideas"):
            status, headers, page = ask(port, "GET", path, headers={"Cookie": cookie})
            self.assertEqual(200, status)
            self.assertIn("Fetching milestones and ideas from official health sources", page)
            self.assertNotIn("python3 -m app.update", page)
            self.assertIn("Refresh", headers)
        self.assertTrue((home / "preview-data" / "app.db").is_file())
        self.assertFalse(real.exists())

    def first_answer(self, port):
        for _ in range(50):
            try:
                return ask(port, "GET", "/")
            except ConnectionRefusedError:
                time.sleep(0.1)
        self.fail("the preview did not answer")
