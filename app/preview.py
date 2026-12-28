"""The phone preview: the app with made-up data, behind a sign-in code.

Used only when the environment has ``PREVIEW=1``. It then also needs:

* ``PORT``: the port to listen on, on 127.0.0.1 only.
* ``HOME``: an empty folder; the database goes in ``preview-data/`` under it.
* ``PREVIEW_CODE``: the code to type before anything is shown.

A private Tailscale address forwards to that port.
"""

import base64
import hashlib
import hmac
import ipaddress
import os
import secrets
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import parse_qs

from app import db
from app.ages import add_months
from app.application import SHARED_STATIC
from app.profile import Profile, save_profile
from app.web import TEMPLATES, Response, Safe, redirect, render

HOST = "127.0.0.1"
MAX_FORM = 4096  # nobody has signed in yet, so read no more than a code needs
# The addresses Tailscale gives to devices.
TAILSCALE_NETWORKS = (
    ipaddress.ip_network("100.64.0.0/10"),
    ipaddress.ip_network("fd7a:115c:a1e0::/48"),
)

BABY_NAME = "Robin (example)"
BABY_MONTHS = 5
MAX_TICKS = 3
# Title, days ago, note, and whether to link the first ticked milestone.
MEMORIES = (
    ("First smile", 110, "Made-up example: a big smile during the morning nappy change.", False),
    ("First trip to the park", 75, "Made-up example: slept through nearly all of it.", False),
    ("A proud moment", 40, "Made-up example: a memory linked to a milestone.", True),
    ("First giggle", 12, "Made-up example: the dog sneezed, and that was very funny.", False),
)


@dataclass(frozen=True)
class Settings:
    port: int
    data_dir: Path
    code: str = field(repr=False)


def is_on(environ):
    return environ.get("PREVIEW") == "1"


def read_settings(environ):
    """What the preview needs from the environment; stops the app if it is not there."""
    code = environ.get("PREVIEW_CODE", "").strip()
    if not code:
        raise SystemExit("Preview not started: PREVIEW_CODE is empty.")
    port = environ.get("PORT", "")
    if not (port.isascii() and port.isdigit() and 0 < int(port) < 65536):
        raise SystemExit("Preview not started: PORT must be a port number.")
    home = Path(environ.get("HOME", ""))
    if not home.is_absolute():
        raise SystemExit("Preview not started: HOME must be the full path of a folder.")
    return Settings(int(port), home / "preview-data", code)


def is_tailscale_host(name):
    """Whether a host name (without port) is a private Tailscale address."""
    if not name:
        return False
    if name.endswith(".ts.net"):
        return True
    try:
        address = ipaddress.ip_address(name)
    except ValueError:
        return False
    return any(address in network for network in TAILSCALE_NETWORKS)


class Gate:
    """Asks for the code once, then knows the browser by a session cookie."""

    def __init__(self, code, port):
        if not code:
            raise ValueError("the preview needs a code")
        self._code = os.fsencode(code)
        # New at every start, so a restart asks for the code again.
        self._session = secrets.token_urlsafe(32)
        # Cookies are shared between ports, so two previews must not use one name.
        self._cookie = f"preview_session_{port}"

    def is_signed_in(self, headers):
        for header in headers.get_all("Cookie", []):
            for pair in header.split(";"):
                name, _, value = pair.strip().partition("=")
                if name == self._cookie and _same(value.encode(), self._session.encode()):
                    return True
        return False

    def sign_in(self, headers, body):
        """Answer the posted code form."""
        fields = parse_qs(body.decode("utf-8", "replace"))
        if not _same(fields.get("code", [""])[0].strip().encode(), self._code):
            return self.form("That code is not right. Please try again.")
        response = redirect("/")
        # Tailscale adds this header when the phone came in over https.
        secure = "; Secure" if headers.get("X-Forwarded-Proto") == "https" else ""
        response.headers["Set-Cookie"] = (
            f"{self._cookie}={self._session}; Path=/; HttpOnly; SameSite=Lax{secure}"
        )
        return response

    def form(self, error=""):
        # The style sheet itself is behind the code, so the form carries a copy.
        styles = (SHARED_STATIC / "base.css").read_text(encoding="utf-8")
        digest = base64.b64encode(hashlib.sha256(styles.encode()).digest()).decode()
        page = render(TEMPLATES / "preview_code.html", styles=Safe(styles), error=error)
        policy = (
            f"default-src 'none'; style-src 'sha256-{digest}'; img-src data:; "
            "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
        )
        return Response(page, 401, headers={"Content-Security-Policy": policy})


def _same(given, expected):
    return hmac.compare_digest(given, expected)


def add_examples(app, today=None):
    """Fill a new database with a made-up baby; a filled one is left as it is."""
    today = today or date.today()
    conn = db.connect(app.database)
    try:
        with conn:  # all of it or nothing
            # Any saved profile counts, also one whose fields were all cleared.
            if conn.execute("SELECT 1 FROM profile").fetchone():
                return
            birth = add_months(today, -BABY_MONTHS) - timedelta(days=10)
            save_profile(conn, Profile(BABY_NAME, birth, None))
            reached = [m for m in app.content.milestones if m.age.start <= BABY_MONTHS][:MAX_TICKS]
            conn.executemany(
                "INSERT INTO milestones_tick (milestone_id, ticked_on, title) VALUES (?, ?, ?)",
                [
                    (item.id, (today - timedelta(days=40 - 15 * index)).isoformat(), item.title)
                    for index, item in enumerate(reached)
                ],
            )
            linked = reached[0].id if reached else None
            conn.executemany(
                "INSERT INTO memories_entry (title, happened_on, note, milestone_id)"
                " VALUES (?, ?, ?, ?)",
                [
                    (title, (today - timedelta(days=ago)).isoformat(), note, linked if link else None)
                    for title, ago, note, link in MEMORIES
                ],
            )
    finally:
        conn.close()
