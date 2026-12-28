"""Helpers shared by the tests. Each test gets its own throwaway data folder."""

import tempfile
import unittest
from pathlib import Path
from urllib.parse import urlencode

from app.application import App

FORM = {"Content-Type": "application/x-www-form-urlencoded"}
# Made-up placeholders, labelled as samples. The app itself ships none.
SAMPLES = Path(__file__).parent / "fixtures" / "content"


class AppTestCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.data_dir = folder.name
        self.app = App(self.data_dir)

    def get(self, path, query=""):
        return self.app.handle("GET", path, query)

    def post(self, path, fields):
        return self.app.handle("POST", path, "", FORM, urlencode(fields).encode())

    def text(self, path, query=""):
        response = self.get(path, query)
        self.assertEqual(200, response.status, path)
        return response.body.decode()
