"""The HTTP server."""

import argparse
import logging
import os
import socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from app import config, preview
from app.application import DEFAULT_DATA_DIR, App
from app.web import Response

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8000
MAX_BODY = 20 * 1024 * 1024  # room for a photo from a phone
LOOPBACK_NAMES = ("127.0.0.1", "localhost", "::1")

SECURITY_HEADERS = {
    # Screens keep scripts and styles in their static files, never inline.
    "Content-Security-Policy": (
        "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; "
        "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    ),
    "X-Content-Type-Options": "nosniff",
    # Not "no-referrer": that makes browsers send "Origin: null" on form posts.
    "Referrer-Policy": "same-origin",
    "Cache-Control": "no-store",
}


class Handler(BaseHTTPRequestHandler):
    timeout = 30

    def do_GET(self):
        self._answer()

    do_HEAD = do_GET

    def do_POST(self):
        self._answer()

    def _answer(self):
        app = self.server.app
        gate = self.server.gate
        locked = gate is not None and not gate.is_signed_in(self.headers)
        url = urlsplit(self.path)
        refusal = self._refusal()
        if refusal:
            return self._send(self._error(locked, *refusal))
        if locked and not (self.command == "POST" and url.path == "/"):
            return self._send(gate.form())
        body = b""
        if self.command == "POST":
            length = self.headers.get("Content-Length", "0")
            if not (length.isascii() and length.isdigit()):
                return self._send(self._error(locked, 400, "Bad request"))
            if int(length) > (preview.MAX_FORM if locked else MAX_BODY):
                return self._send(self._error(locked, 413, "That is too large"))
            body = self.rfile.read(int(length))
        if locked:
            return self._send(gate.sign_in(self.headers, body))
        self._send(app.handle(self.command, url.path, url.query, dict(self.headers), body))

    def _error(self, locked, status, message):
        """An error page; without the app around it before the preview's code is given."""
        if locked:
            return Response(message, status, "text/plain; charset=utf-8")
        return self.server.app.error(status, message)

    def _refusal(self):
        """Stop other websites from reading or changing the data.

        There is no login (only the preview asks for a code), so the browser is
        what has to be kept honest.
        """
        host = self.headers.get("Host", "")
        try:
            # A site can point its own name at 127.0.0.1; its name then shows here.
            if self.server.server_address[0] in LOOPBACK_NAMES:
                name = urlsplit(f"//{host}").hostname
                if name not in LOOPBACK_NAMES:
                    if self.server.gate is None:
                        return 403, "Open the app as localhost or 127.0.0.1"
                    if not preview.is_tailscale_host(name):
                        return 403, "Open the preview at its private Tailscale address"
            origin = self.headers.get("Origin")
            if self.command == "POST" and origin is not None and urlsplit(origin).netloc != host:
                return 403, "That request came from another site"
        except ValueError:
            return 400, "Bad request"
        return None

    def _send(self, response):
        self.send_response(response.status)
        for name, value in {**SECURITY_HEADERS, **response.headers}.items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(response.body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(response.body)


def make_server(app, host=DEFAULT_HOST, port=DEFAULT_PORT, gate=None):
    """``gate`` is the preview's :class:`app.preview.Gate`, or None for the app itself."""
    class Server(ThreadingHTTPServer):
        address_family = socket.AF_INET6 if ":" in host else socket.AF_INET

    server = Server((host, port), Handler)
    server.app = app
    server.gate = gate
    return server


def parse_args(argv=None):
    parser = argparse.ArgumentParser(prog="python3 -m app", description=f"Run {config.APP_NAME}.")
    parser.add_argument(
        "--host",
        default=DEFAULT_HOST,
        help="address to listen on (default %(default)s: this computer only)",
    )
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="default %(default)s")
    parser.add_argument(
        "--data-dir",
        default=os.environ.get("APP_DATA_DIR") or DEFAULT_DATA_DIR,
        help="folder for the database (default: %(default)s, or $APP_DATA_DIR)",
    )
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    gate = None
    if preview.is_on(os.environ):
        # Wins over every option and APP_DATA_DIR: a preview never opens real data.
        settings = preview.read_settings(os.environ)
        args.host, args.port, args.data_dir = preview.HOST, settings.port, settings.data_dir
        gate = preview.Gate(settings.code, settings.port)
        preview.forget(settings.data_dir)
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    app = App(args.data_dir)
    if gate is not None:
        preview.add_examples(app)
    server = make_server(app, args.host, args.port, gate)
    print(f"{config.APP_NAME} is running at http://{args.host}:{server.server_address[1]}")
    if args.host not in LOOPBACK_NAMES:
        print("Warning: there is no login. Anyone who can reach this address can see and change the data.")
    print(f"Data is kept in {app.data_dir}")
    if gate is not None:
        preview.start_fetch(app)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
