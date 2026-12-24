#!/usr/bin/env python3
"""Abre la web de sorteos en este ordenador. Solo sirve los archivos de public/."""
import os
import sys
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PUBLIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")
ADDRESS = "http://localhost:8420"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=PUBLIC, **k)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    abrir = "--no-abrir" not in sys.argv
    try:
        server = ThreadingHTTPServer(("127.0.0.1", 8420), Handler)
    except OSError:
        print("Ya hay algo abierto en %s. Si es esta web, úsala directamente." % ADDRESS)
        if abrir:
            webbrowser.open(ADDRESS)
        sys.exit(1)
    print("Web de sorteos abierta en %s\nCierra esta ventana para apagarla." % ADDRESS)
    if abrir:
        threading.Timer(0.5, webbrowser.open, [ADDRESS]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
