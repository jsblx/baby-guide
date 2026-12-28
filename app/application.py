"""Ties the screens, database and content together; no networking here."""

import logging
from pathlib import Path
from urllib.parse import unquote

from app import db, screens as screens_package, views
from app.content import CONTENT_DIR, load_content
from app.web import TEMPLATES, Request, Response, Safe, join, redirect, render

DEFAULT_DATA_DIR = Path(__file__).resolve().parent.parent / "data"
SHARED_STATIC = Path(__file__).parent / "static"
STATIC_TYPES = {
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
}

log = logging.getLogger(__name__)


class App:
    def __init__(self, data_dir=DEFAULT_DATA_DIR, content_dir=CONTENT_DIR, package=screens_package):
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.database = self.data_dir / "app.db"
        self.screens = screens_package.discover(package)
        self.content_dir = content_dir
        self.load_content()
        self.fetch_status = None  # an app.web.FetchStatus while the preview fills itself
        features = [(db.CORE_FEATURE, db.CORE_MIGRATIONS)]
        features += [(screen.slug, screen.directory / "migrations") for screen in self.screens]
        db.migrate(self.database, features)

    def load_content(self):
        """Read the content files; requests already being answered keep what they had."""
        self.content = load_content(self.content_dir, self.data_dir / "content")

    def handle(self, method, path, query="", headers=None, body=b""):
        """Answer one request with a :class:`Response`."""
        try:
            return self._dispatch(method, path, query, headers, body)
        except Exception:
            log.exception("Error while answering %s %s", method, path)
            return self.error(500, "Something went wrong")

    def _dispatch(self, method, path, query, headers, body):
        if method == "HEAD":
            method = "GET"
        if path == "/":
            first = next(screen for screen in self.screens if screen.nav)
            return redirect(f"/{first.slug}")
        if path.startswith("/static/"):
            return self._static(method, path[len("/static/"):])
        slug, _, rest = path.strip("/").partition("/")
        screen = next((s for s in self.screens if s.slug == slug), None)
        if screen is None:
            return self.error(404, "Page not found")
        rest = f"/{rest}" if rest else ""
        wrong_method = False
        for route_method, pattern, handler in screen.routes:
            match = pattern.fullmatch(rest)
            if not match:
                continue
            if route_method != method:
                wrong_method = True
                continue
            request = Request(self, screen, method, path, query, headers, body)
            request.params = {key: unquote(value) for key, value in match.groupdict().items()}
            ok = False
            try:
                response = handler(request)
                ok = True
            finally:
                request.finish(ok)
            return response
        if wrong_method:
            return self.error(405, "Not allowed")
        return self.error(404, "Page not found")

    def _static(self, method, path):
        """``/static/shared/x`` or ``/static/<screen>/x``."""
        if method != "GET":
            return self.error(405, "Not allowed")
        owner, _, name = path.partition("/")
        name = unquote(name)
        folders = {"shared": SHARED_STATIC}
        folders.update({screen.slug: screen.directory / "static" for screen in self.screens})
        if owner in folders and name and "\0" not in name:
            root = folders[owner].resolve()
            file = (root / name).resolve()
            content_type = STATIC_TYPES.get(file.suffix)
            if content_type and root in file.parents and file.is_file():
                return Response(file.read_bytes(), content_type=content_type)
        return self.error(404, "Page not found")

    def error(self, status, message):
        body = render(TEMPLATES / "error.html", message=message)
        return self.shell(message, body, None, status)

    def shell(self, title, body, screen, status=200, cited=()):
        """Put ``body`` inside the header and bottom bar every page shares."""
        tabs = join(
            render(
                TEMPLATES / "tab.html",
                href=f"/{tab.slug}",
                label=tab.title,
                icon=_icon(tab),
                current=Safe(' aria-current="page"') if tab is screen else "",
            )
            for tab in self.screens
            if tab.nav
        )
        assets = []
        if screen is not None:
            static = screen.directory / "static"
            if (static / "styles.css").is_file():
                assets.append(Safe(f'<link rel="stylesheet" href="/static/{screen.slug}/styles.css">'))
            if (static / "script.js").is_file():
                assets.append(Safe(f'<script src="/static/{screen.slug}/script.js" defer></script>'))
        page = render(
            TEMPLATES / "layout.html",
            title=title,
            body=body,
            sources=views.sources_section(cited),
            tabs=tabs,
            assets=join(assets),
            screen=screen.slug if screen else "error",
        )
        return Response(page, status)


def _icon(screen):
    file = screen.directory / "icon.svg"
    return Safe(file.read_text(encoding="utf-8")) if file.is_file() else ""
