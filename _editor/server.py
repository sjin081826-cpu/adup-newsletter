# -*- coding: utf-8 -*-
"""뉴스레터 편집기 로컬 서버.

프로모션 뉴스레터 폴더의 HTML 파일을 브라우저에서 직접 수정하고 저장한다.
  python _editor/server.py [port]
저장할 때마다 원본을 _editor/_backup/ 에 시간별로 백업한다.
"""
import json
import os
import shutil
import sys
import time
import urllib.parse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

EDITOR_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(EDITOR_DIR)  # 프로모션 뉴스레터 폴더
BACKUP_DIR = os.path.join(EDITOR_DIR, "_backup")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765


def safe_path(rel):
    """ROOT 밖으로 나가는 경로를 막는다."""
    full = os.path.abspath(os.path.join(ROOT, rel))
    if os.path.commonpath([full, ROOT]) != ROOT:
        raise ValueError("bad path")
    return full


def list_html():
    out = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if not d.startswith((".", "_"))]
        for fn in filenames:
            if fn.lower().endswith(".html"):
                full = os.path.join(dirpath, fn)
                out.append({
                    "path": os.path.relpath(full, ROOT).replace("\\", "/"),
                    "mtime": os.path.getmtime(full),
                })
    out.sort(key=lambda x: -x["mtime"])
    return out


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        sys.stderr.write("[editor] " + (fmt % args) + "\n")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        if u.path in ("/", "/editor"):
            self.send_response(302)
            self.send_header("Location", "/_editor/editor.html")
            self.end_headers()
            return
        if u.path == "/api/files":
            return self._json(list_html())
        if u.path == "/api/mtime":
            try:
                return self._json({"mtime": os.path.getmtime(safe_path(q["path"][0]))})
            except Exception as e:
                return self._json({"error": str(e)}, 400)
        return super().do_GET()

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        if u.path != "/api/save":
            return self._json({"error": "not found"}, 404)
        try:
            length = int(self.headers.get("Content-Length", 0))
            data = json.loads(self.rfile.read(length).decode("utf-8"))
            full = safe_path(data["path"])
            if not full.lower().endswith(".html"):
                raise ValueError("html only")
            if os.path.exists(full):
                os.makedirs(BACKUP_DIR, exist_ok=True)
                stamp = time.strftime("%Y%m%d_%H%M%S")
                name = os.path.basename(full)
                shutil.copy2(full, os.path.join(BACKUP_DIR, f"{stamp}__{name}"))
            with open(full, "w", encoding="utf-8", newline="\n") as f:
                f.write(data["html"])
            return self._json({"ok": True, "mtime": os.path.getmtime(full)})
        except Exception as e:
            return self._json({"error": str(e)}, 500)


if __name__ == "__main__":
    print(f"뉴스레터 편집기: http://localhost:{PORT}/  (root: {ROOT})", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
