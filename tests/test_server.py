import http.client
import threading
from pathlib import Path
from urllib.parse import urlencode

from app.application import DEFAULT_DATA_DIR
from app.server import make_server, parse_args
from tests.support import FORM, AppTestCase

ROOT = Path(__file__).resolve().parent.parent


class DefaultsTest(AppTestCase):
    def test_listens_on_this_computer_only_by_default(self):
        self.assertEqual("127.0.0.1", parse_args([]).host)

    def test_data_folder_is_ignored_by_git(self):
        self.assertEqual(ROOT / "data", DEFAULT_DATA_DIR)
        self.assertIn("/data/", (ROOT / ".gitignore").read_text().splitlines())


class ServerTest(AppTestCase):
    def setUp(self):
        super().setUp()
        self.server = make_server(self.app, port=0)
        self.server.RequestHandlerClass.log_message = lambda *args: None
        thread = threading.Thread(target=self.server.serve_forever, args=(0.05,))
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.host = f"127.0.0.1:{self.server.server_address[1]}"

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection(self.host, timeout=10)
        self.addCleanup(conn.close)
        conn.request(method, path, body, headers or {})
        response = conn.getresponse()
        return response.status, dict(response.getheaders()), response.read()

    def save(self, **extra):
        body = urlencode({"name": "Sam", "birth_date": "", "due_date": ""})
        return self.request("POST", "/settings", body, {**FORM, **extra})[0]

    def test_serves_pages_and_saves_over_http(self):
        status, headers, body = self.request("GET", "/now")
        self.assertEqual(200, status)
        self.assertIn("default-src 'self'", headers["Content-Security-Policy"])
        self.assertTrue(body)
        self.assertEqual((200, b""), self.request("HEAD", "/now")[::2])
        self.assertEqual(303, self.save(Origin=f"http://{self.host}"))
        self.assertIn(b"Sam", self.request("GET", "/now")[2])

    def test_other_sites_are_refused(self):
        self.assertEqual(403, self.save(Origin="http://evil.example"))
        self.assertEqual(403, self.save(Origin="null"))
        self.assertEqual(403, self.request("GET", "/now", headers={"Host": "evil.example"})[0])
        self.assertNotIn(b"Sam", self.request("GET", "/now")[2])

    def test_too_large_a_body_is_refused(self):
        status = self.request("POST", "/settings", headers={"Content-Length": str(10**9)})[0]
        self.assertEqual(413, status)
