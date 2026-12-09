"""Static server plus a mock API, for development only.

Deliberately the standard library and nothing else. A contributor
fixing a button should not install a toolchain first, and a dev server
that needs `npm install` is a dev server that rots.

Not for production. It is single threaded, it does not cache, and it
trusts the filesystem it is pointed at.
"""
import json
import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(os.environ.get("OSK_ROOT", ".")).resolve()
THEME = os.environ.get("OSK_THEME", "default")
PUBLIC = ROOT / "public"
MOCK = ROOT / "scripts" / "mock"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def log_message(self, fmt, *args):
        # One line per request, without the date noise.
        sys.stderr.write("  %s\n" % (fmt % args))

    def _json(self, payload, status=200):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _mock(self, name):
        path = MOCK / name
        if not path.is_file():
            self._json({"error": "no fixture %s" % name}, 500)
            return
        self._json(json.loads(path.read_text()))

    def _serve_src(self, route):
        """Serve the module graph, which lives outside public/.

        src/ is not inside public/ because the layer story is the
        point of this repo: core, adapters, app. Burying it under a
        directory called public would make that harder to see, for one
        less line here. Production serves it the same way; the deploy
        copies both directories.
        """
        rel = route[len("/src/"):]
        target = (ROOT / "src" / rel).resolve()
        # Never serve outside src/, whatever the path spells.
        if not str(target).startswith(str((ROOT / "src").resolve())) or not target.is_file():
            self.send_error(404)
            return
        body = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        route = self.path.split("?", 1)[0]

        if route.startswith("/src/"):
            self._serve_src(route)
            return

        if route == "/api/servers":
            self._mock("servers.json")
            return
        if route == "/api/ranking":
            self._mock("ranking.json")
            return
        if route.startswith("/api/"):
            # Say so loudly rather than serving an index.html that the
            # caller will then fail to parse as JSON.
            self._json({"error": "no mock for %s" % route}, 404)
            return

        # The theme the dev server was started with, so switching is a
        # flag rather than an edit.
        if route == "/api/theme":
            self._json({"theme": THEME})
            return

        super().do_GET()

    def end_headers(self):
        # Development only: never cache, so a reload always shows the
        # edit that was just made.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    if not PUBLIC.is_dir():
        sys.exit("no public/ directory under %s" % ROOT)
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.stderr.write("\nstopped\n")


if __name__ == "__main__":
    main()
