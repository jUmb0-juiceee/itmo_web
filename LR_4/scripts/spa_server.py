"""Serve the Angular build on loopback with safe SPA route fallback."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit
import argparse
import hashlib
import json
import mimetypes
import re

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'frontend/dist/browser'
PROJECT_ID = hashlib.sha256(str(ROOT).encode()).hexdigest()[:16]


def handler(api_port):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.serve(True)

        def do_HEAD(self):
            self.serve(False)

        def serve(self, body):
            name = unquote(urlsplit(self.path).path).removeprefix('/')
            if name == 'runtime-config.js':
                data = ('window.APP_CONFIG = Object.freeze(' + json.dumps({
                    'apiBaseUrl': f'http://127.0.0.1:{api_port}/api'
                }) + ');\n').encode()
                content_type = 'application/javascript'
            else:
                path = (DIST / name).resolve()
                if not path.is_relative_to(DIST.resolve()) or any(part.startswith('.') for part in Path(name).parts):
                    self.send_error(404)
                    return
                if re.fullmatch(r'(?:|login|register|profile|students(?:/new|/[0-9]+(?:/edit)?)?|admin|forbidden|connection)', name):
                    path = DIST / 'index.html'
                if not path.is_file() or path.suffix not in {'.html', '.js', '.css', '.png', '.svg', '.ico', '.woff', '.woff2'}:
                    self.send_error(404)
                    return
                data = path.read_bytes()
                content_type = mimetypes.guess_type(path)[0] or 'application/octet-stream'
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(data)))
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-LR3-Project', PROJECT_ID)
            self.end_headers()
            if body:
                self.wfile.write(data)
    return Handler


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, required=True)
    parser.add_argument('--api-port', type=int, required=True)
    args = parser.parse_args()
    if not (DIST / 'index.html').is_file():
        parser.error('Build Angular first: npm --prefix frontend run build')
    print(f'LR_4 Angular: http://127.0.0.1:{args.port}/', flush=True)
    ThreadingHTTPServer(('127.0.0.1', args.port), handler(args.api_port)).serve_forever()
