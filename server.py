#!/usr/bin/env python3
from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse


ROOT = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(ROOT, "leaderboard.sqlite")


def db():
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS scores (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          score INTEGER NOT NULL,
          created_at TEXT NOT NULL
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_scores_score ON scores(score DESC)")
    conn.commit()
    return conn


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Handler(SimpleHTTPRequestHandler):
    # Serve files from project directory
    def translate_path(self, path: str) -> str:
        # Keep SimpleHTTPRequestHandler behavior but force root
        path = urlparse(path).path
        if path == "/":
            path = "/index.html"
        local = os.path.normpath(os.path.join(ROOT, path.lstrip("/")))
        if not local.startswith(ROOT):
            return ROOT
        return local

    def _json(self, status: int, payload: dict):
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return None

    def do_GET(self):
        if self.path.startswith("/api/leaderboard"):
            try:
                conn = db()
                cur = conn.execute(
                    "SELECT name, score, created_at FROM scores ORDER BY score DESC, created_at ASC LIMIT 20"
                )
                rows = [{"name": r[0], "score": int(r[1]), "created_at": r[2]} for r in cur.fetchall()]
                conn.close()
                return self._json(HTTPStatus.OK, {"ok": True, "rows": rows})
            except Exception as e:
                return self._json(HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": str(e)})

        return super().do_GET()

    def do_POST(self):
        if self.path.startswith("/api/score"):
            body = self._read_json()
            if not isinstance(body, dict):
                return self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "Invalid JSON"})

            name = str(body.get("name", "")).strip()
            score = body.get("score", None)
            try:
                score = int(score)
            except Exception:
                score = None

            if not name or len(name) > 24:
                return self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "Name must be 1-24 chars"})
            if score is None or score < 0 or score > 10_000_000:
                return self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "Invalid score"})

            try:
                conn = db()
                conn.execute(
                    "INSERT INTO scores(name, score, created_at) VALUES(?,?,?)",
                    (name, score, now_iso()),
                )
                conn.commit()
                conn.close()
                return self._json(HTTPStatus.OK, {"ok": True})
            except Exception as e:
                return self._json(HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": str(e)})

        return self._json(HTTPStatus.NOT_FOUND, {"ok": False, "error": "Not found"})


def main():
    port = int(os.environ.get("PORT", "5173"))
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"Serving on http://127.0.0.1:{port}")
    httpd.serve_forever()


if __name__ == "__main__":
    main()

