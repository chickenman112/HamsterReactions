"""Load installed imports and Discord emotes only for explicit local use."""
import json
import re
import struct

import public_packs


def validate_pack_slug(root, slug):
    """Collection keys are also folder names and JS object keys."""
    if not public_packs.valid_slug(slug):
        raise ValueError(f"Invalid or reserved pack name: {slug!r}")
    if (root / public_packs.INDEX).is_file() and any(
            slug == pack["id"] for pack in public_packs.read_index(root)):
        raise ValueError(f"Reserved public pack name: {slug!r}")
    return slug


def check_local_media(root, name, still=None):
    """Only validated, pack-relative media enter the loopback server's allowlist."""
    path = root / name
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


def _add_media(root, row, files):
    check_local_media(root, row["file"], row)
    files.add(row["file"])
    if "animation" in row:
        name = row["animation"]["file"]
        check_local_media(root, name)
        files.add(name)


def read_packs(root, existing_rows):
    """Read only installed packs. Folder imports must never become public gallery inputs."""
    base = root / "private/packs"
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
        slug = validate_pack_slug(root, folder.name)
        pack = json.loads(catalog.read_text(encoding="utf-8"))
        if not isinstance(pack, list) or not 1 <= len(pack) <= 2000:
            raise ValueError(f"Invalid pack catalog: {slug}")
        for row in pack:
            validate_pack_row(row, slug, ids)
            if row["collectionName"] != pack[0]["collectionName"]:
                raise ValueError(f"Inconsistent collection name in {slug}")
            ids.add(row["id"])
            _add_media(root, row, files)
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


def read_private(root, public_rows):
    """Validate selected emotes for the local gallery and explicit private exports."""
    catalog = root / "private/discord/catalog.json"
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
        if "animation" in row:
            animated = row["animation"]["file"]
            if animated not in (f"private/discord/animated/{number}.gif",
                                f"private/discord/animated/{number}.webp") or "data" in row["animation"]:
                raise ValueError(f"Invalid Discord animation path: {number}")
        _add_media(root, row, files)
    print(f"{len(rows)} private Chickens, {len(files) - len(rows)} animated")
    return rows, files
