"""The HTTP server."""

import argparse
import logging
import os
import socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from app import config
from app.application import DEFAULT_DATA_DIR, App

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
        url = urlsplit(self.path)
        refusal = self._refusal()
        if refusal:
            return self._send(app.error(*refusal))
        body = b""
        if self.command == "POST":
            length = self.headers.get("Content-Length", "0")
            if not (length.isascii() and length.isdigit()):
                return self._send(app.error(400, "Bad request"))
            if int(length) > MAX_BODY:
                return self._send(app.error(413, "That is too large"))
            body = self.rfile.read(int(length))
        self._send(app.handle(self.command, url.path, url.query, dict(self.headers), body))

    def _refusal(self):
        """Stop other websites from reading or changing the data.

        There is no login, so the browser is what has to be kept honest.
        """
        host = self.headers.get("Host", "")
        try:
            # A site can point its own name at 127.0.0.1; its name then shows here.
            if self.server.server_address[0] in LOOPBACK_NAMES:
                if urlsplit(f"//{host}").hostname not in LOOPBACK_NAMES:
                    return 403, "Open the app as localhost or 127.0.0.1"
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


def make_server(app, host=DEFAULT_HOST, port=DEFAULT_PORT):
    class Server(ThreadingHTTPServer):
        address_family = socket.AF_INET6 if ":" in host else socket.AF_INET

    server = Server((host, port), Handler)
    server.app = app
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
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    app = App(args.data_dir)
    server = make_server(app, args.host, args.port)
    print(f"{config.APP_NAME} is running at http://{args.host}:{server.server_address[1]}")
    if args.host not in LOOPBACK_NAMES:
        print("Warning: there is no login. Anyone who can reach this address can see and change the data.")
    print(f"Data is kept in {app.data_dir}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
