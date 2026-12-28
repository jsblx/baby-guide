"""What a screen works with: routes, requests, responses and templates.

Templates are HTML files with ``${name}`` placeholders (write ``$$`` for a
dollar sign). Every value is HTML-escaped unless it is already ``Safe``, which
is what ``fragment`` and ``join`` return. ``${app_name}`` is always available.
"""

import html
import json
import re
from dataclasses import dataclass
from pathlib import Path
from string import Template
from urllib.parse import parse_qs

from app import config, db
from app.profile import load_profile

TEMPLATES = Path(__file__).parent / "templates"
REFRESH_SECONDS = 10  # how often a page reloads while content is being fetched


class Safe(str):
    """Text that is already HTML and must not be escaped again."""


def escape(value):
    if isinstance(value, Safe):
        return value
    return Safe("" if value is None else html.escape(str(value), quote=True))


def join(parts):
    return Safe("".join(escape(part) for part in parts))


def render(path, **context):
    context.setdefault("app_name", config.APP_NAME)
    values = {key: escape(value) for key, value in context.items()}
    return Safe(Template(Path(path).read_text(encoding="utf-8")).substitute(values))


class Response:
    def __init__(self, body=b"", status=200, content_type="text/html; charset=utf-8", headers=None):
        self.body = body.encode("utf-8") if isinstance(body, str) else body
        self.status = status
        self.headers = {"Content-Type": content_type, **(headers or {})}


@dataclass(frozen=True)
class FetchStatus:
    """How the preview's own fetching of content is going (see app/preview.py)."""

    text: str = ""  # shown at the top of the main screens
    running: bool = False


def redirect(location):
    return Response(status=303, headers={"Location": location})


def json_response(data, status=200):
    return Response(json.dumps(data), status, "application/json; charset=utf-8")


class Screen:
    """One screen: its place in the app and its routes.

    ``slug`` and ``directory`` are filled in from the screen's package name.
    Routes are relative to ``/<slug>``; ``{word}`` captures one path segment
    into ``request.params["word"]``.
    """

    def __init__(self, title, order, nav=True):
        self.title = title
        self.order = order
        self.nav = nav
        self.slug = None
        self.directory = None
        self.routes = []

    def _route(self, method, path):
        pattern = "".join(
            f"(?P<{piece[1:-1]}>[^/]+)" if piece.startswith("{") else re.escape(piece)
            for piece in re.split(r"(\{\w+\})", path.rstrip("/"))
        )

        def register(handler):
            self.routes.append((method, re.compile(pattern), handler))
            return handler

        return register

    def get(self, path=""):
        return self._route("GET", path)

    def post(self, path=""):
        return self._route("POST", path)

    def fragment(self, template_name, **context):
        """Render one of this screen's templates without the page around it."""
        return render(self.directory / template_name, **context)


class Request:
    """One request, as handed to a screen's handler."""

    def __init__(self, app, screen, method, path, query="", headers=None, body=b""):
        self.app = app
        # Both can change while a page is made. The status is read first, so that
        # a page without the last content still says that more is coming.
        self.fetch_status = app.fetch_status
        self.content = app.content
        self.screen = screen
        self.method = method
        self.path = path
        # Header names are lower-cased.
        self.headers = {key.lower(): value for key, value in (headers or {}).items()}
        self.body = body
        self.params = {}
        self.query = self._first_values(query)
        self._db = None
        self._cited = []

    @staticmethod
    def _first_values(encoded):
        return {key: values[0] for key, values in parse_qs(encoded, keep_blank_values=True).items()}

    @property
    def form(self):
        """Fields of an ordinary form post. For file uploads, parse ``body``."""
        kind = self.headers.get("content-type", "").split(";")[0].strip().lower()
        if kind != "application/x-www-form-urlencoded":
            return {}
        return self._first_values(self.body.decode("utf-8", "replace"))

    @property
    def db(self):
        """A database connection, committed when the handler returns."""
        if self._db is None:
            self._db = db.connect(self.app.database)
        return self._db

    def finish(self, ok):
        if self._db is None:
            return
        try:
            if ok:
                self._db.commit()
            else:
                self._db.rollback()
        finally:
            self._db.close()
            self._db = None

    @property
    def data_dir(self):
        """Where personal data goes. Keep uploaded files under this folder."""
        return self.app.data_dir

    def profile(self):
        return load_profile(self.db)

    def cite(self, *sources):
        """Say where something shown on this page comes from.

        Call it for everything from a source: the page lists them at its end.
        """
        self._cited += sources

    def page(self, template_name="template.html", status=200, **context):
        """Render a template of this screen inside the app's shell."""
        body = self.screen.fragment(template_name, **context)
        fetch = self.fetch_status
        # Not on other pages: reloading a form would lose what was typed.
        main = fetch is not None and self.screen.nav and template_name == "template.html"
        if main and fetch.text:
            body = join((render(TEMPLATES / "fetch_status.html", text=fetch.text), body))
        response = self.app.shell(self.screen.title, body, self.screen, status, self._cited)
        if main and fetch.running:
            response.headers["Refresh"] = str(REFRESH_SECONDS)
        return response
