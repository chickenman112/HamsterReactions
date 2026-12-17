"""Serve this collection on loopback, check its files, or make a standalone picker."""
from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import http.server
import io
import json
import mimetypes
import re
import secrets
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import webbrowser
from contextlib import contextmanager
from copy import deepcopy
from pathlib import Path
from urllib.parse import urlsplit

import public_packs

ROOT = Path(__file__).resolve().parent
BOOKMARK = ROOT / "outputs" / "Reaction-Gallery.html"
VISUALS = "visual-matches.js"
SEARCH = "reaction-search.js"
STYLE = "web/gallery.css"
STYLES = (STYLE, "web/mascot.css", "web/motion.css", "web/category-preview.css",
          "web/library.css", "web/suggestions.css", "web/sheet.css")
SCRIPTS = (SEARCH, "web/browser-packs.js", "web/public-packs.js", "web/profile.js",
           "web/animations.js", "web/animation-files.js", "web/celebration.js",
           "web/suggestions.js", "web/sheet.js", "web/mascot.js", "web/shortcuts.js",
           "web/category-preview.js", "web/motion.js", "web/flair.js", "web/gallery.js")
WEB_FILES = ("index.html", *STYLES, "catalog.js", VISUALS, "packs/index.js", *SCRIPTS)
PUBLIC = ("goobers", "hamsters")
PUBLIC_FIELDS = {
    "id", "title", "category", "collection", "file", "width", "height", "tags",
    "scene", "preserve", "original", "source", "artist", "credit",
}


def validate_public_row(row):
    """Only built-in reaction metadata may be embedded in public downloads."""
    key = row["id"]
    if (not re.fullmatch(r"[a-z0-9-]{1,100}", key)
            or re.fullmatch(r"discord-[0-9]+", key) or key.startswith(("pack-", "local-"))):
        raise ValueError("Invalid public reaction ID")
    collection = row.get("collection", "hamsters")
    if (collection not in PUBLIC or row.keys() - PUBLIC_FIELDS
            or set(row["original"]) != {"file", "width", "height"}):
        raise ValueError("Unexpected public media or collection")
    tags = row["tags"]
    if (not row["title"] or not isinstance(tags, list) or len(tags) < 3
            or not all(isinstance(tag, str) for tag in tags)):
        raise ValueError(f"Missing title or tags for {key}")
    if collection == "goobers":
        if ("goober" not in tags or "/goobers/" not in row["file"]
                or ("examples" in tags and "reference" not in tags)):
            raise ValueError(f"Invalid Goofy Goobers entry: {key}")
    if collection == "goobers" and "supplied" in tags:
        if row["source"] or not row.get("credit", "").startswith("Supplied "):
            raise ValueError(f"Missing supplied artwork credit for {key}")
    elif not row["source"].startswith("https://"):
        raise ValueError(f"Missing source for {key}")
    shared = row["original"]["file"] == row["file"]
    if (row["scene"] is not shared or shared != ("full scene" in tags or "original only" in tags)
            or bool(row.get("preserve")) != ("original only" in tags)):
        raise ValueError(f"Image versions and tags disagree for {key}")
    if {"tear", "tears", "frown", "cry", "crying"}.intersection(tags) and "sad" not in tags:
        raise ValueError(f"Expected a sad tag for {key}")


def read_catalog():
    catalog = ROOT / "catalog.js"
    if catalog.resolve() != catalog:
        raise ValueError("Redirected public catalog")
    source = catalog.read_text(encoding="utf-8").strip()
    rows = json.loads(source.removeprefix("window.REACTIONS = ").removesuffix(";"))
    files = set()
    ids = set()
    for row in rows:
        validate_public_row(row)
        if row["id"] in ids:
            raise ValueError(f"Duplicate public reaction ID: {row['id']}")
        ids.add(row["id"])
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


def public_selection(core_rows, slugs, *, standalone=False, packs=None):
    """Join reviewed add-ons by ID. A single-pack export keeps its shared art."""
    index = {item["id"]: item for item in public_packs.read_index(ROOT)}
    if len(set(slugs)) != len(slugs) or not set(slugs) <= index.keys():
        raise ValueError("Choose each available public pack at most once")
    if standalone and len(slugs) != 1:
        raise ValueError("A standalone gallery needs one public pack")
    if packs is None:
        packs, _ = public_packs.load(ROOT, core_rows)
    by_id = {row["id"]: row for row in core_rows}
    selected = {} if standalone else by_id.copy()
    for slug in slugs:
        info = index[slug]
        selected.update((row["id"], row) for row in packs[slug])
        for key in info["shared"]:
            if standalone:
                selected[key] = dict(by_id[key], collection=slug, collectionName=info["name"], publicPack=True)
            else:
                row = selected[key]
                selected[key] = dict(row, alsoIn=[*row.get("alsoIn", []), slug])
    return list(selected.values())


def validate_pack_slug(slug):
    """Collection keys are also folder names and JS object keys."""
    if (not isinstance(slug, str) or len(slug) > 40
            or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug)
            or slug in (*PUBLIC, "chickens", "all", "constructor", "prototype")
            or slug.startswith("local-")
            or re.fullmatch(r"con|prn|aux|nul|com[1-9]|lpt[1-9]", slug)):
        raise ValueError(f"Invalid or reserved pack name: {slug!r}")
    if (ROOT / "packs/index.js").is_file() and any(
            slug == pack["id"] for pack in public_packs.read_index(ROOT)):
        raise ValueError(f"Reserved public pack name: {slug!r}")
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
    for key in sorted(allowed):
        candidates = [(other, score) for other, score in matches.get(key, [])
                      if other in allowed and other != key and 0 < score <= 1]
        if candidates:
            result[key] = sorted(candidates, key=lambda pair: -pair[1])[:12]
    return result


def visual_script(matches):
    data = json.dumps(matches, separators=(",", ":")).replace("</", "<\\/")
    return "window.REACTION_VISUALS = " + data + ";"


def check(rows, files, *, check_packs=False):
    # GitHub and direct file opens can use the raw index, not just filtered exports.
    public_ids = {row["id"] for row in rows}
    for key, pairs in public_visual_index().items():
        if key not in public_ids or any(other not in public_ids for other, _ in pairs):
            raise ValueError("Unknown reaction in the public similarity index")
    with (ROOT / "tags.csv").open(encoding="utf-8-sig", newline="") as fp:
        for record, row in zip(csv.DictReader(fp), rows, strict=True):
            expected = {
                "id": row["id"], "tags": " | ".join(row["tags"]),
                "collection": row.get("collection", "hamsters"),
                "png": row["file"], "original": row["original"]["file"],
                "source": row["source"], "credit": row.get("credit", ""),
            }
            for field, value in expected.items():
                if record[field] != value:
                    raise ValueError(f"tags.csv differs from catalog.js for {row['id']} ({field})")
    seen = set()
    fingerprint = hashlib.sha256()
    for name in ("gallery.py", *WEB_FILES):
        path = ROOT / name
        if path.resolve() != path:
            raise ValueError(f"Unexpected redirected gallery file: {name}")
        fingerprint.update(hashlib.sha256(path.read_bytes()).digest())
    for row in rows:
        for asset in versions(row):
            data = (ROOT / asset["file"]).read_bytes()
            color_type = 6 if asset is row and not row["scene"] else 2
            if (len(data) < 33 or not data.startswith(b"\x89PNG\r\n\x1a\n") or data[-8:-4] != b"IEND"
                    or struct.unpack(">II", data[16:24]) != (asset["width"], asset["height"])
                    or data[25] != color_type):
                raise ValueError(f"Invalid PNG or mismatched dimensions: {asset['file']}")
            digest = hashlib.sha256(data).digest()
            if digest in seen:
                raise ValueError(f"Duplicate image: {asset['file']}")
            seen.add(digest)
            fingerprint.update(digest)
    disk = {p.relative_to(ROOT).as_posix() for d in ("originals","transparent","scenes")
            for p in (ROOT / d).rglob("*.png")}
    if disk != files:
        raise ValueError(f"Public image folders and catalog differ on {len(disk ^ files)} files")
    if check_packs:
        packs, pack_files = public_packs.load(ROOT, rows, core_hashes=seen)
        for name in sorted(pack_files):
            fingerprint.update(hashlib.sha256((ROOT / name).read_bytes()).digest())
        for slug, additions in packs.items():
            print(f"{slug}: {len(additions)} new public reactions")
    scenes = sum("full scene" in r["tags"] for r in rows)
    originals = sum("original only" in r["tags"] for r in rows)
    print(f"{len(rows)} reactions, {len(files)} PNGs, {scenes} full scenes, {originals} original only")
    return fingerprint.hexdigest()


def styled_template():
    """Keep the sidebar markup and its sticky layout in the same cache entry."""
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    for filename in STYLES:
        style = f'<link rel="stylesheet" href="{filename}">'
        if style not in html:
            raise ValueError(f"The gallery template needs {filename}")
        css = (ROOT / filename).read_text(encoding="utf-8")
        html = html.replace(style, f"<style>\n{css}</style>")
    return html


def site_template():
    """Give the hosted page a fresh script URL whenever that script changes."""
    html = styled_template()
    for name in WEB_FILES:
        if name.endswith(".js"):
            version = hashlib.sha256((ROOT / name).read_bytes()).hexdigest()[:12]
            html = html.replace(f'src="{name}"', f'src="{name}?v={version}"')
    return html


def build_site(rows, files, target):
    """Create a fresh static site from the public catalog and its assets."""
    if target.exists():
        raise FileExistsError(f"Choose a new folder to avoid publishing stale files: {target}")
    check(rows, files, check_packs=True)
    packs, pack_files = public_packs.load(ROOT, rows)
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        site = Path(temp) / "site"
        for name in sorted(files | pack_files | set(WEB_FILES) | {"docs/cover.png"}):
            source = ROOT / name
            if source.resolve() != source:
                raise ValueError(f"Unexpected redirected site file: {name}")
            destination = site / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            if name == "index.html":
                destination.write_text(site_template(), encoding="utf-8", newline="\n")
            else:
                shutil.copyfile(source, destination)
        for slug in packs:
            export(public_selection(rows, [slug], standalone=True, packs=packs),
                   site / "packs" / slug / "offline.html")
        (site / ".nojekyll").touch()
        site.rename(target)
    print(f"Built public site in {target}")


def embedded_catalog(rows):
    """Embed the approved posters and animations one reaction at a time."""
    yield "[\n"
    for i, source in enumerate(rows):
        row = deepcopy(source)
        for asset in versions(row):
            png = (ROOT / asset["file"]).read_bytes()
            asset["data"] = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
            if "animation" in asset:
                animation = asset["animation"]
                gif = (ROOT / animation["file"]).read_bytes()
                animation["data"] = "data:image/gif;base64," + base64.b64encode(gif).decode("ascii")
        if i:
            yield ",\n"
        yield json.dumps(row, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    yield "]"


def offline_index(core, included):
    """Pin add-on downloads to the reviewed records and artwork of this build."""
    available = [p for p in public_packs.read_index(ROOT) if p["id"] not in included]
    if not available:
        return []
    packs, _ = public_packs.load(ROOT, core)
    for pack in available:
        subset = public_selection(core, [pack["id"]], standalone=True, packs=packs)
        digest = hashlib.sha256()
        for chunk in embedded_catalog(subset):
            digest.update(chunk.encode("utf-8"))
        pack["sha256"] = digest.hexdigest()
        del pack["cover"]  # A portable picker has no neighboring media folder.
    return available


def write_html(rows, fp):
    template = styled_template()
    included = {r.get("collection", "hamsters") for r in rows}
    index = ""
    if set(PUBLIC) <= included:
        available = offline_index(read_catalog()[0], included)
        data = json.dumps(available, separators=(",", ":")).replace("</", "<\\/")
        index = "<script>window.OFFLINE_PACKS = " + data + ";</script>"
    template = template.replace('<script src="packs/index.js"></script>', index)
    # Keep the downloaded gallery independent of all neighboring files.
    for filename in (VISUALS, *SCRIPTS):
        script = (visual_script(visual_matches(rows)) if filename == VISUALS
                  else (ROOT / filename).read_text(encoding="utf-8"))
        tag = f'<script src="{filename}"></script>'
        if tag not in template:
            raise ValueError(f"Missing script in gallery template: {filename}")
        template = template.replace(tag, "<script>" + script + "</script>")
    before, sep, after = template.partition('<script src="catalog.js"></script>')
    if not sep:
        raise ValueError("The gallery template needs its catalog")
    # Never trust a publicPack flag supplied by an import or an arbitrary caller.
    slugs = list(dict.fromkeys(r["collection"] for r in rows if r.get("publicPack")))
    approved = {}
    if slugs:
        core, _ = read_catalog()
        standalone = all(row.get("publicPack") for row in rows)
        approved = {row["id"]: row for row in public_selection(core, slugs, standalone=standalone)}
    for source in rows:
        if approved.get(source["id"]) != source:
            validate_public_row(source)
    fp.write(before + "<script>window.REACTIONS = ")
    fp.writelines(embedded_catalog(rows))
    fp.write(";</script>" + after)


@contextmanager
def atomic_output(target, *, binary=False):
    """Write beside the destination and replace it only after a successful close."""
    target.parent.mkdir(exist_ok=True, parents=True)
    temp = tempfile.NamedTemporaryFile(mode="w+b" if binary else "w", encoding=None if binary else "utf-8",
                                      newline=None if binary else "\n",
                                      dir=target.parent, prefix=".gallery-", suffix=".tmp", delete=False)
    pending = Path(temp.name)
    try:
        with temp:
            yield temp
        pending.replace(target)
    finally:
        pending.unlink(missing_ok=True)


def export(rows, target):
    with atomic_output(target) as fp:
        write_html(rows, fp)
    print(f"Saved {target.name} ({target.stat().st_size / 1048576:.1f} MiB)")


def refresh(rows, files):
    digest = check(rows, files, check_packs=True)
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


def gallery_handler(files, private, public=(), downloads=None, *, official=(), native_copy=None):
    allowed = files | {"tags.csv", *WEB_FILES}
    # Do not write private rows into catalog.js or embed them in index.html.
    extra = {}
    # Optional packs are eligible for file copy without adding them to the default catalog.
    animations = {(row["id"], "transparent"): row["animation"]["file"]
                  for row in (*private, *official) if "animation" in row}
    animations.update({(row["id"], "original"): row["original"]["animation"]["file"]
                       for row in official if "animation" in row["original"]})
    copy_key = secrets.token_hex(24) if native_copy and animations else None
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
    if copy_key:
        token = f'\nwindow.REACTION_CLIPBOARD = "{copy_key}";\n'.encode("ascii")
        extra["catalog.js"] = extra.get("catalog.js", b"") + token

    class Handler(http.server.BaseHTTPRequestHandler):
        def local_host(self):
            return self.headers.get("Host") in (f"127.0.0.1:{self.server.server_port}",
                                                f"localhost:{self.server.server_port}")

        def do_POST(self):
            # Only the launcher page can request an existing catalog file by ID.
            # No user-supplied bytes, filenames or URLs enter the native clipboard.
            if not copy_key or self.path != "/copy-animation":
                self.send_error(404)
                return
            if (not self.local_host() or self.headers.get("Origin") != "http://" + self.headers["Host"]
                    or self.headers.get("X-Reaction-Clipboard") != copy_key):
                self.send_error(403)
                return
            version = self.headers.get("X-Reaction-Version", "transparent")
            name = animations.get((self.headers.get("X-Reaction-ID"), version))
            if name not in allowed:
                self.send_error(404)
                return
            try:
                check_local_media(name)
                native_copy(ROOT / name)
            except (ValueError, OSError):
                self.send_error(503)
                return
            self.send_response(204)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()

        def do_GET(self):
            if not self.local_host():
                self.send_error(403)
                return
            name = urlsplit(self.path).path.removeprefix("/") or "index.html"
            if downloads and name in downloads:
                stream = io.StringIO()
                write_html(downloads[name], stream)
                data = stream.getvalue().encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            if name not in allowed:
                self.send_error(404)
                return
            path = ROOT / name
            suffix = extra.get(name, b"")
            private_asset = suffix or name.startswith("private/")
            if (private_asset or name.startswith("packs/")) and (path.resolve() != path or not path.is_file()):
                self.send_error(404)
                return
            self.send_response(200)
            mime = "text/javascript" if name.endswith(".js") else mimetypes.guess_type(name)[0]
            self.send_header("Content-Type", mime or "application/octet-stream")
            self.send_header("Content-Length", str(path.stat().st_size + len(suffix)))
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("X-Frame-Options", "DENY")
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
    official, public_media = public_packs.load(ROOT, rows)
    official_rows = [r for group in official.values() for r in group]
    downloads = {f"packs/{slug}/offline.html": public_selection(rows, [slug], standalone=True, packs=official)
                 for slug in official}
    private, media = read_private(rows)
    packs, pack_media = read_packs(rows + private + official_rows)
    native_copy = None
    if sys.platform == "win32" and any("animation" in row for row in private + packs + official_rows):
        from windows_clipboard import copy_animation
        native_copy = copy_animation
    Handler = gallery_handler(files | media | pack_media | public_media, private + packs, rows,
                              downloads, official=official_rows, native_copy=native_copy)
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
    actions.add_argument("--site", type=Path, metavar="NEW_FOLDER",
                         help="build a public static site in a new folder")
    actions.add_argument("--json", type=Path, metavar="CATALOG.json")
    parser.add_argument("--include-private", action="store_true",
                        help="include the optional local Discord catalog in --check or --json")
    parser.add_argument("--include-packs", action="store_true",
                        help="include installed local packs in --check or --json")
    parser.add_argument("--collection", default="all", metavar="KEY",
                        help="all, hamsters, goobers, a public pack, or a local collection for --json")
    parser.add_argument("--public-pack", action="append", default=[], metavar="KEY",
                        help="add a reviewed pack to the core --portable or --json export (repeatable)")
    args = parser.parse_args()
    if args.include_private and not (args.check or args.json):
        parser.error("--include-private requires --check or --json")
    if args.include_packs and not (args.check or args.json):
        parser.error("--include-packs requires --check or --json")
    if args.collection == "chickens" and not (args.json and args.include_private):
        parser.error("Chickens requires --json with --include-private")
    official = {item["id"] for item in public_packs.read_index(ROOT)}
    if args.public_pack and (args.collection != "all" or not (args.portable or args.json)):
        parser.error("--public-pack requires a combined --portable or --json export")
    if args.collection not in ("all", "chickens", *PUBLIC, *official) and not (args.json and args.include_packs):
        parser.error("local packs require --json with --include-packs")
    rows, files = read_catalog()
    if args.collection in official or args.public_pack:
        try:
            rows = public_selection(rows, args.public_pack or [args.collection],
                                    standalone=args.collection in official)
        except ValueError as error:
            parser.error(str(error))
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
        check(rows, files, check_packs=True)
        if args.include_private:
            read_private(rows)
        if args.include_packs:
            read_packs(rows)
    elif args.refresh or args.install_hooks:
        refresh(rows, files)
        if args.install_hooks:
            install_hooks()
    elif args.site:
        build_site(rows, files, args.site)
    elif args.portable:
        export(rows, args.portable)
    elif args.json:
        neighbors = visual_matches(rows, args.include_private)
        for row in rows:
            if row["id"] in neighbors:
                row["visual"] = neighbors[row["id"]]
        with atomic_output(args.json) as fp:
            json.dump(rows, fp, ensure_ascii=False, indent=2)
    else:
        try:
            refresh(rows, files)
        except (OSError, AssertionError, ValueError, KeyError) as exc:
            print(f"Could not update the bookmark. Run gallery.py --refresh for details. {exc!r}")
        serve(rows, files)
