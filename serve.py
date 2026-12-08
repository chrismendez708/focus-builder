"""Local server for Focus Builder.

    py serve.py          ->  http://localhost:5290  (this computer only)
    py serve.py --open   ->  same, and opens it in your browser
    py serve.py --lan    ->  also reachable from a phone on the same Wi-Fi

Files are sent with no-cache headers so every refresh shows your latest edits.
"""
import functools
import http.server
import os
import socket
import sys
import threading
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
# Your saved data belongs to this exact address, so keep the port the same from now on.
PORT = 5290


class Handler(http.server.SimpleHTTPRequestHandler):
    # Explicit types: Windows sometimes maps .js to text/plain, which breaks JavaScript modules.
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Server(http.server.ThreadingHTTPServer):
    # On Windows, address reuse would let a second copy share the port; fail cleanly instead.
    allow_reuse_address = os.name != "nt"


def lan_address():
    """This computer's address on the local network (no data is sent anywhere)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


def main():
    lan = "--lan" in sys.argv
    open_browser = "--open" in sys.argv
    host = "0.0.0.0" if lan else "127.0.0.1"
    url = f"http://localhost:{PORT}"
    handler = functools.partial(Handler, directory=str(ROOT))
    try:
        server = Server((host, PORT), handler)
    except OSError:
        print(f"Port {PORT} is already in use, so Focus Builder is probably already running.", flush=True)
        print(f"Open {url}", flush=True)
        if open_browser:
            webbrowser.open(url)
        return
    with server:
        print(f"Focus Builder is running at {url}", flush=True)
        if lan:
            address = lan_address()
            if address:
                print(f"On your phone (same Wi-Fi): http://{address}:{PORT}", flush=True)
        print("Keep this window open while you use it. Press Ctrl+C to stop.", flush=True)
        if open_browser:
            threading.Timer(0.6, webbrowser.open, args=(url,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")


if __name__ == "__main__":
    main()
