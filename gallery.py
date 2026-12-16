"""Serve this collection on loopback, check its files, or make a standalone picker."""
from __future__ import annotations

import argparse
import base64
import hashlib
import http.server
import json
import mimetypes
import shutil
import struct
import threading
import webbrowser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent


def read_catalog():
    source = (ROOT / "catalog.js").read_text(encoding="utf-8").strip()
    rows = json.loads(source.removeprefix("window.REACTIONS = ").removesuffix(";"))
    files = set()
    ids = set()
    for row in rows:
        assert row["id"] not in ids and row["title"]
        ids.add(row["id"])
        assert row["source"].startswith("https://") and len(row["tags"]) >= 3
        assert row["scene"] == (row["original"]["file"] == row["file"])
        assert row["scene"] == ("full scene" in row["tags"])
        if {"tear", "tears", "frown", "cry", "crying"} & set(row["tags"]):
            assert "sad" in row["tags"], row["id"]
        for asset in versions(row):
            name = asset["file"]
            path = (ROOT / name).resolve()
            assert name not in files and path.is_relative_to(ROOT)
            assert name.split("/")[0] in {"transparent", "originals", "scenes"}
            assert path.is_file() and path.suffix == ".png"
            files.add(name)
    return rows, files


def versions(row):
    yield row
    if not row["scene"]:
        yield row["original"]


def check(rows, files):
    seen = set()
    for row in rows:
        for asset in versions(row):
            data = (ROOT / asset["file"]).read_bytes()
            assert data[:8] == b"\x89PNG\r\n\x1a\n" and data[-8:-4] == b"IEND"
            assert struct.unpack(">II", data[16:24]) == (asset["width"], asset["height"])
            assert data[25] == (6 if asset is row and not row["scene"] else 2), asset["file"]
            digest = hashlib.sha256(data).digest()
            assert digest not in seen, asset["file"]
            seen.add(digest)
    disk = {p.relative_to(ROOT).as_posix() for d in ("originals","transparent","scenes")
            for p in (ROOT / d).rglob("*.png")}
    assert disk == files
    print(f"{len(rows)} reactions, {len(files)} PNGs, {sum(r['scene'] for r in rows)} full scenes")


def export(rows, target):
    before, sep, after = (ROOT / "index.html").read_text(encoding="utf-8").partition(
        '<script src="catalog.js"></script>')
    assert sep
    target.parent.mkdir(exist_ok=True, parents=True)
    with target.open("w", encoding="utf-8") as fp:
        fp.write(before + "<script>window.REACTIONS = [\n")
        for i, row in enumerate(rows):
            for asset in versions(row):
                png = (ROOT / asset["file"]).read_bytes()
                asset["data"] = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
            if i:
                fp.write(",\n")
            fp.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"))
        fp.write("];</script>" + after)
    print(f"Saved {target.name} ({target.stat().st_size / 1048576:.1f} MiB)")


def serve(files):
    allowed = files | {"catalog.js", "index.html", "tags.csv"}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            name = urlsplit(self.path).path.removeprefix("/") or "index.html"
            if name not in allowed:
                self.send_error(404)
                return
            path = ROOT / name
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(name)[0] or "application/octet-stream")
            self.send_header("Content-Length", str(path.stat().st_size))
            self.send_header("Cache-Control", "private, max-age=3600" if name.endswith(".png") else "no-cache")
            self.end_headers()
            with path.open("rb") as fp:
                try:
                    shutil.copyfileobj(fp, self.wfile)
                except (ConnectionError, BrokenPipeError):
                    pass

        def log_message(self, *args):
            pass

    # A stable local origin keeps the same favorites across launches.
    try:
        listener = http.server.ThreadingHTTPServer(("127.0.0.1", 41827), Handler)
    except OSError:
        listener = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    with listener as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"Open {url}    Press Ctrl+C to stop.", flush=True)
        threading.Timer(0.25, webbrowser.open, args=(url,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument("--check", action="store_true")
    actions.add_argument("--portable", type=Path, metavar="PICKER.html")
    actions.add_argument("--json", type=Path, metavar="CATALOG.json")
    args = parser.parse_args()
    rows, files = read_catalog()
    if args.check:
        check(rows, files)
    elif args.portable:
        export(rows, args.portable)
    elif args.json:
        args.json.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        serve(files)
