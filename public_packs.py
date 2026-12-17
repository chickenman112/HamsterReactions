"""Read the explicit public pack registry without scanning local imports."""
import hashlib
import json
import re
import struct
from pathlib import Path
from urllib.parse import urlsplit


PUBLIC = ("goobers", "hamsters")
INDEX = "packs/index.js"
PACK_FIELDS = {"id", "name", "description", "shared", "count", "cover"}
ROW_FIELDS = {"id", "title", "category", "tags", "file", "width", "height", "source", "credit"}
POSTER_FIELDS = {"file", "width", "height"}
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def _file(root, name):
    # Callers construct names from validated keys, never from user-supplied paths.
    path = root / name
    if path.resolve() != path or not path.is_file():
        raise ValueError(f"Missing or redirected public pack file: {name}")
    return path


def _unique_fields(pairs):
    record = dict(pairs)
    if len(record) != len(pairs):
        raise ValueError("Duplicate public pack field")
    return record


def _array(root, name, variable):
    script = _file(root, name).read_text(encoding="utf-8").strip()
    prefix = f"window.{variable} = "
    if not script.startswith(prefix) or not script.endswith(";"):
        raise ValueError(f"Invalid public pack assignment: {name}")
    rows = json.loads(script[len(prefix):-1], object_pairs_hook=_unique_fields)
    if not isinstance(rows, list):
        raise ValueError(f"Expected an array in {name}")
    return rows


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _media(slug, key):
    if (not _text(key) or len(key) > 100 or not key.startswith(slug + "-")
            or not SLUG.fullmatch(key)):
        raise ValueError(f"Invalid reaction ID in {slug}: {key!r}")
    return f"packs/{slug}/media/{key}.png"


def valid_slug(slug):
    """Folder and JS collection names shared by public and imported packs."""
    return (isinstance(slug, str) and len(slug) <= 40 and SLUG.fullmatch(slug) is not None
            and slug not in (*PUBLIC, "chickens", "all", "constructor", "prototype")
            and not slug.startswith("local-")
            and not re.fullmatch(r"con|prn|aux|nul|com[1-9]|lpt[1-9]", slug))


def read_index(root: Path):
    """Return public pack summaries. The only way to opt in a pack is by ID here."""
    packs = _array(root.resolve(), INDEX, "REACTION_PACKS")
    seen = set()
    for pack in packs:
        if not isinstance(pack, dict) or pack.keys() != PACK_FIELDS:
            raise ValueError("Unexpected public pack fields")
        slug = pack["id"]
        if (not valid_slug(slug) or slug in seen
                or re.fullmatch(r"(?:local|pack|discord)(?:-.*)?", slug)):
            raise ValueError(f"Invalid or duplicate public pack ID: {slug!r}")
        seen.add(slug)
        shared, cover = pack["shared"], pack["cover"]
        if (not _text(pack["name"]) or not _text(pack["description"])
                or not isinstance(shared, list) or not all(_text(key) for key in shared)
                or len(set(shared)) != len(shared)
                or type(pack["count"]) is not int or pack["count"] <= len(shared)
                or not _text(cover) or cover != _media(slug, Path(cover).stem)):
            raise ValueError(f"Invalid public pack summary: {slug}")
    return packs


def standalone(core, packs, pack):
    """Include a reviewed pack's shared art without modifying the core catalog."""
    slug = pack["id"]
    rows = {row["id"]: row for row in packs[slug]}
    for key in pack["shared"]:
        rows[key] = dict(core[key], collection=slug, collectionName=pack["name"], publicPack=True)
    return list(rows.values())


def downloads(core_rows, packs, index):
    """Reuse the validated registry and core lookup across per-pack downloads."""
    core = {row["id"]: row for row in core_rows}
    for pack in index:
        yield pack, standalone(core, packs, pack)


def _digest(root, row):
    name = row["file"]
    data = _file(root, name).read_bytes()
    if (not data.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") or len(data) < 45
            or not data.endswith(b"\x00\x00\x00\x00IEND\xaeB\x60\x82")
            or struct.unpack(">II", data[16:24]) != (row["width"], row["height"])):
        raise ValueError(f"Invalid PNG or mismatched dimensions: {name}")
    return hashlib.sha256(data).digest()


def _check_gif(root, name):
    """Walk GIF blocks, counting image descriptors rather than bytes inside compressed data."""
    error = ValueError(f"Invalid or single-frame public GIF: {name}")
    with _file(root, name).open("rb") as stream:
        def read(size):
            data = stream.read(size)
            if len(data) != size:
                raise error
            return data

        def palette(flags):
            if flags & 0x80:
                read(3 * (2 << (flags & 7)))

        if read(6) not in (b"GIF87a", b"GIF89a"):
            raise error
        width, height, flags = struct.unpack("<HHBxx", read(7))
        if not width or not height:
            raise error
        palette(flags)
        frames = 0
        while (marker := read(1)) != b";":
            if marker == b"!":
                read(1)  # Extension label
            elif marker == b",":
                x, y, w, h, local = struct.unpack("<HHHHB", read(9))
                if not w or not h or x + w > width or y + h > height:
                    raise error
                palette(local)
                if not 2 <= read(1)[0] <= 8:  # LZW minimum code size
                    raise error
                frames += 1
            else:
                raise error
            size = read(1)[0]
            if marker == b"," and not size:
                raise error
            while size:
                read(size)
                size = read(1)[0]
        if frames < 2 or stream.read(1):
            raise error


def _validate_poster(asset, expected):
    if (asset["file"] != expected
            or any(type(asset[k]) is not int or asset[k] <= 0 for k in ("width", "height"))
            or ("animation" in asset and asset["animation"] != {"file": expected[:-4] + ".gif"})):
        raise ValueError(f"Invalid public poster or animation for {expected}")


def _validate(row, slug):
    if not isinstance(row, dict) or row.keys() - {"original", "animation"} != ROW_FIELDS:
        raise ValueError(f"Unexpected public reaction fields in {slug}")
    key, tags = row["id"], row["tags"]
    _validate_poster(row, _media(slug, key))
    if "original" in row:
        original = row["original"]
        if (not isinstance(original, dict) or original.keys() - {"animation"} != POSTER_FIELDS
                or ("animation" in original and "animation" not in row)):
            raise ValueError(f"Invalid public original for {key}")
        _validate_poster(original, f"packs/{slug}/originals/{key}.png")
    if (not all(_text(row[k]) for k in ("title", "category", "credit", "source"))
            or not isinstance(tags, list) or not all(_text(tag) for tag in tags)
            or len({tag.strip().casefold() for tag in tags}) < 4):
        raise ValueError(f"Invalid public reaction: {key}")
    source = urlsplit(row["source"])
    if (source.scheme != "https" or not source.hostname or source.username is not None
            or re.search(r"[\s\\]", row["source"])):
        raise ValueError(f"Missing public HTTPS source: {key}")


def load(root: Path, core_rows, *, core_hashes=None):
    """Return new rows per pack and the exact files allowed in a public build.

    Shared IDs keep their original core rows and never create a second copy.
    Pass the core SHA-256 digest set during a full check to catch copied core art
    without re-reading the core files on every local server start.
    """
    root = root.resolve()
    packs = read_index(root)
    core_ids = {r["id"] for r in core_rows if r.get("collection", "hamsters") in PUBLIC}
    ids, files, result = core_ids.copy(), {INDEX}, {}
    hashes = set(core_hashes or ())
    for pack in packs:
        slug = pack["id"]
        catalog = f"packs/{slug}/catalog.js"
        rows = _array(root, catalog, f'REACTION_PACK_ROWS["{slug}"]')
        files.add(catalog)
        if (len(rows) + len(pack["shared"]) != pack["count"]
                or not core_ids.issuperset(pack["shared"])):
            raise ValueError(f"Invalid public pack count or shared IDs: {slug}")
        for row in rows:
            _validate(row, slug)
            digest = _digest(root, row)
            if row["id"] in ids or digest in hashes:
                raise ValueError(f"Duplicate public reaction: {row['id']}")
            ids.add(row["id"])
            hashes.add(digest)
            single = "original" not in row
            if single:
                row["original"] = {key: row[key] for key in ("file", "width", "height")}
            else:
                _digest(root, row["original"])
            for asset in (row, row["original"]):
                files.add(asset["file"])
                if "animation" in asset:
                    name = asset["animation"]["file"]
                    _check_gif(root, name)
                    files.add(name)
            row.update(collection=slug, collectionName=pack["name"], publicPack=True,
                       scene=single, preserve=single)
        if pack["cover"] not in files:
            raise ValueError(f"Unknown cover for {slug}")
        result[slug] = rows
    return result, files
