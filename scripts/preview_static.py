"""Serve only the static site on localhost for development."""

import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / 'assets'
SUFFIXES = {'.html', '.css', '.js', '.json', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.otf', '.ttf', '.woff', '.woff2', '.ogg'}


class StaticHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def allowed(self):
        parsed = urlsplit(self.path)
        path = unquote(parsed.path)
        if path == '/':
            self.path = '/index.html' + ('?' + parsed.query if parsed.query else '')
            path = '/index.html'
        parts = Path(path.lstrip('/')).parts
        if any(part.startswith('.') for part in parts):
            return False
        target = (ROOT / path.lstrip('/')).resolve()
        if not target.is_relative_to(ROOT) or not target.is_file():
            return False
        if target.parent == ROOT:
            return target.suffix.lower() in {'.html', '.css', '.js'} or target.name == 'mapartist-logo.png'
        return target.is_relative_to(ASSETS) and (target.suffix.lower() in SUFFIXES or target == ASSETS / 'messages.txt')

    def do_GET(self):
        if not self.allowed():
            self.send_error(404)
            return
        super().do_GET()

    def do_HEAD(self):
        if not self.allowed():
            self.send_error(404)
            return
        super().do_HEAD()


def main():
    parser = argparse.ArgumentParser(description='Preview the static site on localhost.')
    parser.add_argument('--port', type=int, default=18766)
    args = parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1', args.port), StaticHandler) as server:
        print(f'Preview: http://127.0.0.1:{args.port}/', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
