"""Download pages politely.

One request at a time with a pause between them, a generic client name, no
retries, and robots.txt is obeyed. A site that refuses is not asked again in
the same run.
"""

import http.client
import time
import urllib.error
import urllib.request
from urllib.parse import urljoin, urlsplit
from urllib.robotparser import RobotFileParser

CLIENT_NAME = "content-updater/1.0"
PAUSE_SECONDS = 5
TIMEOUT_SECONDS = 30
MAX_BYTES = 5 * 1024 * 1024
MAX_REDIRECTS = 3
REFUSALS = (401, 403, 429)
REDIRECTS = (301, 302, 303, 307, 308)


class FetchError(Exception):
    pass


class SiteRefused(FetchError):
    pass


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def send(url):
    """One request, redirects not followed: ``(status, headers, body)``."""
    opener = urllib.request.build_opener(_NoRedirect)
    request = urllib.request.Request(url, headers={"User-Agent": CLIENT_NAME})
    try:
        with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
            body = response.read(MAX_BYTES + 1)
            return response.status, response.headers, body
    except urllib.error.HTTPError as error:
        error.close()
        return error.code, error.headers, b""


class Fetcher:
    def __init__(self, send=send, sleep=time.sleep, pause=PAUSE_SECONDS):
        self._send = send
        self._sleep = sleep
        self._pause = pause
        self._asked = False
        self._robots = {}
        self._refused = {}

    def page(self, url):
        """The text of one HTML page."""
        for _ in range(MAX_REDIRECTS + 1):
            self._check_allowed(url)
            status, headers, body = self._request(url)
            if status in REDIRECTS:
                url = self._redirect(url, headers)
                continue
            if status != 200:
                raise FetchError(f"HTTP {status} for {url}")
            kind = headers.get("Content-Type", "")
            if "html" not in kind.lower():
                raise FetchError(f"{url} is not a web page ({kind or 'no type given'})")
            text = body.decode("utf-8", errors="replace")
            if "</html>" not in text[-2000:].lower():
                raise FetchError(f"{url} arrived incomplete")
            return text
        raise FetchError(f"too many redirects for {url}")

    def _redirect(self, url, headers):
        target = urljoin(url, headers.get("Location", ""))
        old, new = urlsplit(url), urlsplit(target)
        if (new.scheme, new.netloc) != (old.scheme, old.netloc) or target == url:
            raise FetchError(f"{url} redirects to {target}, which was not followed")
        return target

    def _request(self, url):
        host = urlsplit(url).netloc
        if host in self._refused:
            raise SiteRefused(self._refused[host])
        if self._asked:
            robots = self._robots.get(host)
            asked_delay = robots.crawl_delay(CLIENT_NAME) if robots else None
            self._sleep(max(self._pause, asked_delay or 0))
        self._asked = True
        try:
            status, headers, body = self._send(url)
        except (OSError, http.client.HTTPException) as error:
            raise FetchError(f"could not fetch {url}: {error}") from error
        if status in REFUSALS:
            self._refuse(host, f"HTTP {status} for {url}")
        if len(body) > MAX_BYTES:
            raise FetchError(f"{url} is too large")
        return status, headers, body

    def _refuse(self, host, reason):
        self._refused[host] = f"{host} refuses automated access ({reason})"
        raise SiteRefused(self._refused[host])

    def _check_allowed(self, url):
        parts = urlsplit(url)
        host = parts.netloc
        if host not in self._robots:
            address = f"{parts.scheme}://{host}/robots.txt"
            status, headers, body = self._request(address)
            if status in REDIRECTS:
                status, headers, body = self._request(self._redirect(address, headers))
            rules = RobotFileParser()
            if status == 200:
                rules.parse(body.decode("utf-8", errors="replace").splitlines())
            elif status in (404, 410):
                rules.parse([])
            else:
                raise FetchError(f"HTTP {status} for {address}, so its rules are unknown")
            self._robots[host] = rules
        if not self._robots[host].can_fetch(CLIENT_NAME, url):
            raise SiteRefused(f"{host} refuses automated access (robots.txt disallows {url})")
