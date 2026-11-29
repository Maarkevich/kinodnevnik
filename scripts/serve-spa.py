#!/usr/bin/env python3
"""Статический сервер с поведением GitHub Pages для SPA:
неизвестный путь -> 404.html (копия index.html), как на Pages."""
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/serve'
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8791


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def send_head(self):
        path = self.path.split('?')[0]
        full = os.path.join(ROOT, path.lstrip('/'))
        if os.path.isfile(full):
            return super().send_head()
        # как Pages: отдаём 404.html, но с кодом 200, чтобы приложение жило
        fallback = os.path.join(ROOT, 'kinodnevnik', '404.html')
        if os.path.isfile(fallback):
            self.path = '/kinodnevnik/404.html'
            return super().send_head()
        return super().send_head()

    def log_message(self, fmt, *args):
        pass


print(f'serving {ROOT} on {PORT} (SPA fallback -> 404.html)')
ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
