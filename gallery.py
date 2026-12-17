"""Serve this collection on loopback, check its files, or make a standalone picker."""
from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import http.server
import json
import mimetypes
import shutil
import struct
import subprocess
import tempfile
import threading
import webbrowser
from copy import deepcopy
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
BOOKMARK = ROOT / "outputs" / "Reaction-Gallery.html"


def read_catalog():
    source = (ROOT / "catalog.js").read_text(encoding="utf-8").strip()
    rows = json.loads(source.removeprefix("window.REACTIONS = ").removesuffix(";"))
    files = set()
    ids = set()
    for row in rows:
        assert row["id"] not in ids and row["title"]
        ids.add(row["id"])
        assert len(row["tags"]) >= 3
        supplied = row.get("collection") == "goobers" and "supplied" in row["tags"]
        if supplied:
            assert not row["source"] and row["credit"].startswith("Supplied ")
        else:
            assert row["source"].startswith("https://")
        if row.get("collection") == "goobers":
            assert "goober" in row["tags"] and "/goobers/" in row["file"]
            assert "examples" not in row["tags"] or "reference" in row["tags"]
        assert row["scene"] == (row["original"]["file"] == row["file"])
        assert row["scene"] == ("full scene" in row["tags"] or "original only" in row["tags"])
        assert bool(row.get("preserve")) == ("original only" in row["tags"])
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
    with (ROOT / "tags.csv").open(encoding="utf-8-sig", newline="") as fp:
        for record, row in zip(csv.DictReader(fp), rows, strict=True):
            assert record["id"] == row["id"]
            assert record["tags"].split(" | ") == row["tags"]
            assert record["collection"] == row.get("collection", "hamsters")
            assert record["png"] == row["file"] and record["original"] == row["original"]["file"]
            assert record["source"] == row["source"] and record["credit"] == row.get("credit", "")
    seen = set()
    fingerprint = hashlib.sha256()
    for name in ("gallery.py", "index.html", "catalog.js"):
        fingerprint.update(hashlib.sha256((ROOT / name).read_bytes()).digest())
    for row in rows:
        for asset in versions(row):
            data = (ROOT / asset["file"]).read_bytes()
            assert data[:8] == b"\x89PNG\r\n\x1a\n" and data[-8:-4] == b"IEND"
            assert struct.unpack(">II", data[16:24]) == (asset["width"], asset["height"])
            assert data[25] == (6 if asset is row and not row["scene"] else 2), asset["file"]
            digest = hashlib.sha256(data).digest()
            assert digest not in seen, asset["file"]
            seen.add(digest)
            fingerprint.update(digest)
    disk = {p.relative_to(ROOT).as_posix() for d in ("originals","transparent","scenes")
            for p in (ROOT / d).rglob("*.png")}
    assert disk == files
    scenes = sum("full scene" in r["tags"] for r in rows)
    originals = sum("original only" in r["tags"] for r in rows)
    print(f"{len(rows)} reactions, {len(files)} PNGs, {scenes} full scenes, {originals} original only")
    return fingerprint.hexdigest()


def write_html(rows, fp):
    before, sep, after = (ROOT / "index.html").read_text(encoding="utf-8").partition(
        '<script src="catalog.js"></script>')
    assert sep
    fp.write(before + "<script>window.REACTIONS = [\n")
    for i, source in enumerate(rows):
        row = deepcopy(source)
        for asset in versions(row):
            png = (ROOT / asset["file"]).read_bytes()
            asset["data"] = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
        if i:
            fp.write(",\n")
        fp.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"))
    fp.write("];</script>" + after)


def export(rows, target):
    # Keep the previous gallery usable even if the new export is interrupted.
    target.parent.mkdir(exist_ok=True, parents=True)
    temp = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=target.parent,
                                       prefix=".gallery-", suffix=".tmp", delete=False)
    pending = Path(temp.name)
    try:
        with temp:
            write_html(rows, temp)
        pending.replace(target)
    finally:
        pending.unlink(missing_ok=True)
    print(f"Saved {target.name} ({target.stat().st_size / 1048576:.1f} MiB)")


def refresh(rows, files):
    digest = check(rows, files)
    stamp = BOOKMARK.with_suffix(".stamp")

    def signature():
        stat = BOOKMARK.stat()
        return f"{digest} {stat.st_size} {stat.st_mtime_ns}".encode("ascii")

    if BOOKMARK.is_file() and stamp.is_file() and stamp.read_bytes() == signature():
        print("Bookmark is up to date.")
        return
    export(rows, BOOKMARK)
    stamp.write_bytes(signature())


def install_hooks():
    """Enable this checkout's export without changing shared Git configuration."""
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()

    if Path(git("rev-parse", "--show-toplevel")).resolve() != ROOT:
        raise SystemExit("Run this from the gallery repository.")
    if subprocess.run(["git", "config", "--get", "core.hooksPath"], cwd=ROOT,
                      stdout=subprocess.DEVNULL).returncode != 1:
        raise SystemExit("Custom Git hooks detected. Add gallery.py --refresh to those hooks manually.")
    folder = ROOT / git("rev-parse", "--git-path", "hooks")
    names = ("post-commit", "post-merge", "post-checkout", "post-rewrite")
    script = b"""#!/bin/sh
# Reaction Gallery offline export
[ -f gallery.py ] && grep -q 'def refresh(' gallery.py || exit 0
if command -v py >/dev/null 2>&1; then
    exec py -3 -B gallery.py --refresh
elif command -v python >/dev/null 2>&1; then
    exec python -B gallery.py --refresh
else
    exec python3 -B gallery.py --refresh
fi
"""
    hooks = [folder / name for name in names]
    for hook in hooks:
        if hook.is_symlink() or (hook.exists() and hook.read_bytes() != script):
            raise SystemExit(f"Existing hook left unchanged: {hook}")
    folder.mkdir(exist_ok=True, parents=True)
    for hook in hooks:
        if not hook.exists():
            with hook.open("xb") as fp:
                fp.write(script)
        hook.chmod(0o755)
    print("Enabled local gallery refresh after Git updates.")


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
    actions.add_argument("--refresh", action="store_true",
                         help="update outputs/Reaction-Gallery.html when its inputs change")
    actions.add_argument("--install-hooks", action="store_true",
                         help="enable automatic offline exports in this Git checkout")
    actions.add_argument("--portable", type=Path, metavar="PICKER.html")
    actions.add_argument("--json", type=Path, metavar="CATALOG.json")
    parser.add_argument("--collection", choices=("all", "hamsters", "goobers"), default="all",
                        help="choose a collection for --portable or --json")
    args = parser.parse_args()
    rows, files = read_catalog()
    if args.collection != "all":
        if not (args.portable or args.json):
            parser.error("--collection requires --portable or --json")
        rows = [r for r in rows if r.get("collection", "hamsters") == args.collection]
        if not rows:
            parser.error("no reactions found for that collection")
    if args.check:
        check(rows, files)
    elif args.refresh or args.install_hooks:
        refresh(rows, files)
        if args.install_hooks:
            install_hooks()
    elif args.portable:
        export(rows, args.portable)
    elif args.json:
        args.json.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        try:
            refresh(rows, files)
        except (OSError, AssertionError, ValueError, KeyError) as exc:
            print(f"Could not update the bookmark. Run gallery.py --refresh for details. {exc!r}")
        serve(files)
