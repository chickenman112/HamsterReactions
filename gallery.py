"""Serve this collection on loopback, check its files, or make a standalone picker."""
from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import http.server
import json
import mimetypes
import re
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
VISUALS = "visual-matches.js"
SEARCH = "reaction-search.js"
BROWSER_PACKS = "browser-packs.js"
PROFILE = "profile.js"
SCRIPTS = (SEARCH, BROWSER_PACKS, PROFILE)
PUBLIC = ("goobers", "hamsters")


def read_catalog():
    catalog = ROOT / "catalog.js"
    if catalog.resolve() != catalog:
        raise ValueError("Redirected public catalog")
    source = catalog.read_text(encoding="utf-8").strip()
    rows = json.loads(source.removeprefix("window.REACTIONS = ").removesuffix(";"))
    files = set()
    ids = set()
    for row in rows:
        if (not re.fullmatch(r"[a-z0-9-]{1,100}", row["id"]) or row["id"] in ids
                or re.fullmatch(r"discord-[0-9]+", row["id"]) or row["id"].startswith("pack-")):
            raise ValueError("Invalid public reaction ID")
        if (row.get("collection", "hamsters") not in PUBLIC
                or any(field in row for field in ("animation", "data", "url", "visual", "collectionName", "browserPack"))
                or set(row["original"]) != {"file", "width", "height"}):
            raise ValueError("Unexpected public media or collection")
        assert row["title"]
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
            path = ROOT / name
            if (name in files or name.split("/")[0] not in {"transparent", "originals", "scenes"}
                    or not path.is_relative_to(ROOT) or path.resolve() != path
                    or not path.is_file() or path.suffix != ".png"):
                raise ValueError(f"Unexpected public media for {row['id']}")
            files.add(name)
    return rows, files


def versions(row):
    yield row
    if not row["scene"]:
        yield row["original"]


def validate_pack_slug(slug):
    """Collection keys are also folder names and JS object keys."""
    if (not isinstance(slug, str) or len(slug) > 40
            or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug)
            or slug in (*PUBLIC, "chickens", "all", "constructor", "prototype")
            or slug.startswith("local-")
            or re.fullmatch(r"con|prn|aux|nul|com[1-9]|lpt[1-9]", slug)):
        raise ValueError(f"Invalid or reserved pack name: {slug!r}")
    return slug


def check_local_media(name, still=None):
    """Only validated, pack-relative media enter the loopback server's allowlist."""
    path = ROOT / name
    if path.resolve() != path or not path.is_file():
        raise ValueError(f"Missing or redirected local media: {name}")
    with path.open("rb") as fp:
        header = fp.read(24)
        if still is not None:
            if len(header) == 24:
                fp.seek(-8, 2)
            valid = (len(header) == 24 and header.startswith(b"\x89PNG\r\n\x1a\n")
                     and struct.unpack(">II", header[16:24]) == (still["width"], still["height"])
                     and fp.read(4) == b"IEND")
        elif name.endswith(".gif"):
            valid = header.startswith((b"GIF87a", b"GIF89a"))
        else:
            valid = header.startswith(b"RIFF") and header[8:12] == b"WEBP"
    if not valid:
        raise ValueError(f"Invalid local media: {name}")


def read_packs(existing_rows):
    """Read only installed packs. Folder imports must never become public gallery inputs."""
    base = ROOT / "private/packs"
    if not base.exists():
        return [], set()
    if base.resolve() != base or not base.is_dir():
        raise ValueError("Expected private/packs to be a local directory")
    ids = {row["id"] for row in existing_rows}
    rows, files = [], set()
    for folder in sorted(base.iterdir()):
        if folder.name.startswith(".") or not folder.is_dir():
            continue
        catalog = folder / "catalog.json"
        if catalog.resolve() != catalog:
            raise ValueError("Redirected pack catalog")
        if not catalog.exists():
            continue
        slug = validate_pack_slug(folder.name)
        pack = json.loads(catalog.read_text(encoding="utf-8"))
        if not isinstance(pack, list) or not 1 <= len(pack) <= 2000:
            raise ValueError(f"Invalid pack catalog: {slug}")
        for row in pack:
            validate_pack_row(row, slug, ids)
            if row["collectionName"] != pack[0]["collectionName"]:
                raise ValueError(f"Inconsistent collection name in {slug}")
            ids.add(row["id"])
            check_local_media(row["file"], row)
            files.add(row["file"])
            if "animation" in row:
                animation = row["animation"]["file"]
                check_local_media(animation)
                files.add(animation)
            rows.append(row)
        print(f"{len(pack)} local reactions in {slug}")
    return rows, files


def validate_pack_row(row, slug, ids):
    # Limit a local catalog to the importer's schema. In particular, no inline
    # data, external links, image URLs or additional source files are accepted.
    fields = {"id", "collection", "collectionName", "title", "category", "tags", "file",
              "width", "height", "scene", "preserve", "original", "source", "credit"}
    if not isinstance(row, dict) or set(row) - {"animation"} != fields:
        raise ValueError(f"Unexpected pack fields in {slug}")
    key = row["id"]
    if (not isinstance(key, str) or not re.fullmatch(rf"pack-{slug}-[0-9a-f]{{16}}", key)
            or key in ids or row["collection"] != slug):
        raise ValueError(f"Invalid or duplicate reaction ID in {slug}")

    def text(value, limit):
        return (isinstance(value, str) and 0 < len(value) <= limit and value.strip()
                and not re.search(r"[\x00-\x1f\x7f\ud800-\udfff]", value))

    name, tags = row["collectionName"], row["tags"]
    if (not text(name, 60) or not text(row["title"], 120) or not text(row["category"], 60)
            or not isinstance(tags, list) or not 1 <= len(tags) <= 64
            or not all(text(tag, 120) for tag in tags) or row["source"] != ""
            or row["credit"] != f"Imported from {name}"):
        raise ValueError(f"Invalid pack metadata in {slug}")
    prefix = f"private/packs/{slug}/media/{key}"
    width, height = row["width"], row["height"]
    if (type(width) is not int or type(height) is not int or min(width, height) <= 0
            or width * height > 24_000_000 or row["scene"] is not True or row["preserve"] is not True
            or row["file"] != prefix + ".png"
            or row["original"] != {"file": row["file"], "width": width, "height": height}
            or ("animation" in row and row["animation"] not in (
                {"file": prefix + ".gif"}, {"file": prefix + ".webp"}))):
        raise ValueError(f"Invalid pack media in {slug}")


def read_private(public_rows):
    """Validate selected emotes for the local gallery and explicit private exports."""
    catalog = ROOT / "private/discord/catalog.json"
    files = set()
    if not catalog.exists():
        return [], files
    if catalog.resolve() != catalog:
        raise ValueError("The Discord catalog must be inside the private folder")
    rows = json.loads(catalog.read_text(encoding="utf-8"))
    if not isinstance(rows, list):
        raise ValueError("Expected a list of Discord reactions")
    ids = {row["id"] for row in public_rows}
    for row in rows:
        match = re.fullmatch(r"discord-([0-9]+)", row["id"])
        if not match or row["id"] in ids or row["collection"] != "chickens":
            raise ValueError(f"Invalid or duplicate Discord reaction ID: {row['id']}")
        ids.add(row["id"])
        number = match[1]
        png = f"private/discord/png/{number}.png"
        if (not row["title"] or not row["category"] or not isinstance(row["tags"], list)
                or not all(isinstance(tag, str) for tag in row["tags"])
                or not row["scene"] or not row["preserve"] or row["file"] != png
                or row["original"]["file"] != png or "data" in row or "data" in row["original"]):
            raise ValueError(f"Invalid Discord reaction: {number}")
        names = [png]
        if "animation" in row:
            animated = row["animation"]["file"]
            if animated not in (f"private/discord/animated/{number}.gif",
                                f"private/discord/animated/{number}.webp") or "data" in row["animation"]:
                raise ValueError(f"Invalid Discord animation path: {number}")
            names.append(animated)
        for name in names:
            check_local_media(name, row if name == png else None)
            files.add(name)
    print(f"{len(rows)} private Chickens, {len(files) - len(rows)} animated")
    return rows, files


def public_visual_index():
    source = (ROOT / VISUALS).read_text(encoding="utf-8").strip()
    return json.loads(source.removeprefix("window.REACTION_VISUALS = ").removesuffix(";"))


def visual_matches(rows, include_private=False):
    """Read only neighbors in this export. Public and private indexes stay separate."""
    allowed = {row["id"] for row in rows if row.get("collection", "hamsters") in PUBLIC
               or (include_private and row.get("collection") == "chickens")}
    matches = public_visual_index()
    private = ROOT / "private/discord/visual-matches.json"
    if include_private and private.exists():
        if private.resolve() != private:
            raise ValueError("Redirected private similarity index")
        for key, neighbors in json.loads(private.read_text(encoding="utf-8")).items():
            matches.setdefault(key, []).extend(neighbors)
    result = {}
    for key in allowed:
        candidates = [(other, score) for other, score in matches.get(key, [])
                      if other in allowed and other != key and 0 < score <= 1]
        if candidates:
            result[key] = sorted(candidates, key=lambda pair: -pair[1])[:12]
    return result


def visual_script(matches):
    data = json.dumps(matches, separators=(",", ":")).replace("</", "<\\/")
    return "window.REACTION_VISUALS = " + data + ";"


def check(rows, files):
    # GitHub and direct file opens can use the raw index, not just filtered exports.
    public_ids = {row["id"] for row in rows}
    for key, pairs in public_visual_index().items():
        if key not in public_ids or any(other not in public_ids for other, _ in pairs):
            raise ValueError("Unknown reaction in the public similarity index")
    with (ROOT / "tags.csv").open(encoding="utf-8-sig", newline="") as fp:
        for record, row in zip(csv.DictReader(fp), rows, strict=True):
            assert record["id"] == row["id"]
            assert record["tags"].split(" | ") == row["tags"]
            assert record["collection"] == row.get("collection", "hamsters")
            assert record["png"] == row["file"] and record["original"] == row["original"]["file"]
            assert record["source"] == row["source"] and record["credit"] == row.get("credit", "")
    seen = set()
    fingerprint = hashlib.sha256()
    for name in ("gallery.py", "index.html", "catalog.js", VISUALS, *SCRIPTS):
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
    # A downloaded gallery must work offline with no neighboring JS files.
    for filename in (VISUALS, *SCRIPTS):
        script = (visual_script(visual_matches(rows)) if filename == VISUALS
                  else (ROOT / filename).read_text(encoding="utf-8"))
        tag = f'<script src="{filename}"></script>'
        assert tag in after
        after = after.replace(tag, "<script>" + script + "</script>")
    fp.write(before + "<script>window.REACTIONS = [\n")
    for i, source in enumerate(rows):
        if source.get("collection", "hamsters") not in PUBLIC:
            raise ValueError("Portable galleries are public only")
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


def gallery_handler(files, private, public=()):
    allowed = files | {"catalog.js", "index.html", "tags.csv", VISUALS, *SCRIPTS}
    # Do not write private rows into catalog.js or embed them in index.html.
    extra = {}
    if private:
        extra["catalog.js"] = ("\nwindow.REACTIONS = window.REACTIONS.concat(" +
                               json.dumps(private, separators=(",", ":")) + ");\n").encode("utf-8")
        neighbors = visual_matches([*public, *private],
                                   include_private=any(row["collection"] == "chickens" for row in private))
        ids = {row["id"] for row in private}
        changes = {key: pairs for key, pairs in neighbors.items()
                   if key in ids or any(other in ids for other, _ in pairs)}
        if changes:
            extra[VISUALS] = ("\nObject.assign(window.REACTION_VISUALS," +
                              json.dumps(changes, separators=(",", ":")) + ");\n").encode("utf-8")

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            if self.headers.get("Host") not in (f"127.0.0.1:{self.server.server_port}",
                                                f"localhost:{self.server.server_port}"):
                self.send_error(403)
                return
            name = urlsplit(self.path).path.removeprefix("/") or "index.html"
            if name not in allowed:
                self.send_error(404)
                return
            path = ROOT / name
            suffix = extra.get(name, b"")
            private_asset = suffix or name.startswith("private/")
            if private_asset and (path.resolve() != path or not path.is_file()):
                self.send_error(404)
                return
            self.send_response(200)
            mime = "text/javascript" if name.endswith(".js") else mimetypes.guess_type(name)[0]
            self.send_header("Content-Type", mime or "application/octet-stream")
            self.send_header("Content-Length", str(path.stat().st_size + len(suffix)))
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            cache = "private, max-age=3600" if name.endswith(".png") else "no-cache"
            self.send_header("Cache-Control", "no-store" if private_asset else cache)
            self.end_headers()
            with path.open("rb") as fp:
                try:
                    shutil.copyfileobj(fp, self.wfile)
                    if suffix:
                        self.wfile.write(suffix)
                except (ConnectionError, BrokenPipeError):
                    pass

        def log_message(self, *args):
            pass

    return Handler


def serve(rows, files):
    private, media = read_private(rows)
    packs, pack_media = read_packs(rows + private)
    Handler = gallery_handler(files | media | pack_media, private + packs, rows)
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
    parser.add_argument("--include-private", action="store_true",
                        help="include the optional local Discord catalog in --check or --json")
    parser.add_argument("--include-packs", action="store_true",
                        help="include installed local packs in --check or --json")
    parser.add_argument("--collection", default="all", metavar="KEY",
                        help="all, hamsters, goobers, or an explicitly included local collection for --json")
    args = parser.parse_args()
    if args.include_private and not (args.check or args.json):
        parser.error("--include-private requires --check or --json")
    if args.include_packs and not (args.check or args.json):
        parser.error("--include-packs requires --check or --json")
    if args.collection == "chickens" and not (args.json and args.include_private):
        parser.error("Chickens requires --json with --include-private")
    if args.collection not in ("all", "chickens", *PUBLIC) and not (args.json and args.include_packs):
        parser.error("local packs require --json with --include-packs")
    rows, files = read_catalog()
    if args.include_private and args.json:
        rows.extend(read_private(rows)[0])
    if args.include_packs and args.json:
        rows.extend(read_packs(rows)[0])
    if args.collection != "all":
        if not (args.portable or args.json):
            parser.error("--collection requires --portable or --json")
        rows = [r for r in rows if r.get("collection", "hamsters") == args.collection]
        if not rows:
            parser.error("no reactions found for that collection")
    if args.check:
        check(rows, files)
        if args.include_private:
            read_private(rows)
        if args.include_packs:
            read_packs(rows)
    elif args.refresh or args.install_hooks:
        refresh(rows, files)
        if args.install_hooks:
            install_hooks()
    elif args.portable:
        export(rows, args.portable)
    elif args.json:
        neighbors = visual_matches(rows, args.include_private)
        for row in rows:
            if row["id"] in neighbors:
                row["visual"] = neighbors[row["id"]]
        args.json.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        try:
            refresh(rows, files)
        except (OSError, AssertionError, ValueError, KeyError) as exc:
            print(f"Could not update the bookmark. Run gallery.py --refresh for details. {exc!r}")
        serve(rows, files)
