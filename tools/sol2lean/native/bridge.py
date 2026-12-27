"""Authenticated loopback bridge. Only the operator selects source, target and RPC."""

import json
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

ADDR = "127.0.0.1"
PORT = 8765
SITES = {
    "https://lamoo.app",
    "https://www.lamoo.app",
    "https://question-cow-living-lab.lovable.app",
}


def local_origin(origin):
    try:
        parsed = urlsplit(origin)
        return (
            parsed.scheme == "http"
            and parsed.hostname in ("localhost", ADDR)
            and parsed.netloc == f"{parsed.hostname}:{parsed.port}"
            and not (parsed.path or parsed.query or parsed.fragment)
        )
    except ValueError:
        return False


def make_server(execute, key):
    lock = threading.Lock()
    state = {"phase": "idle"}

    def update(**v):
        with lock:
            state.clear()
            state.update(v)

    def worker():
        try:
            result = execute(lambda label: update(phase="running", message=label))
            update(phase="complete", result=result)
        except Exception as e:  # noqa: BLE001 - always resolve the polling state, keep diagnostics local
            print("Native task failed:", e, flush=True)
            update(
                phase="error",
                message="Run stopped. Check the local terminal for details.",
            )

    class Request(BaseHTTPRequestHandler):
        def reply(self, status, obj=None):
            data = json.dumps(obj).encode() if obj else b""
            self.send_response(status)
            if self.allowed():
                self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
                self.send_header("Access-Control-Allow-Headers", "X-Lab-Key")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def allowed(self):
            origin = self.headers.get("Origin", "")
            return (
                self.path == "/run"
                and self.headers.get("Host") == f"{ADDR}:{PORT}"
                and (origin in SITES or local_origin(origin))
            )

        def do_OPTIONS(self):
            self.reply(204 if self.allowed() else 403)

        def do_GET(self):
            if not self.allowed() or not secrets.compare_digest(
                self.headers.get("X-Lab-Key", "").encode(), key.encode()
            ):
                return self.reply(403)
            if self.headers.get("Content-Length", "0") != "0" or self.headers.get(
                "Transfer-Encoding"
            ):
                return self.reply(400)
            with lock:
                if self.command == "POST" and state["phase"] != "running":
                    state.clear()
                    state.update(phase="running", message="Starting local runner")
                    threading.Thread(target=worker, daemon=True).start()
                result = state.copy()
            self.reply(200, result)

        do_POST = do_GET

    return ThreadingHTTPServer((ADDR, PORT), Request)


def serve(execute):
    key = secrets.token_urlsafe(24)
    with make_server(execute, key) as server:
        print(
            f"Local runner on http://{ADDR}:{PORT}. Paste this one-session key in the Native tab:\n{key}",
            flush=True,
        )
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
