"""Build the offline iPhone picker from the gallery's selected media only."""

import argparse
import json
import re
import tempfile
import zipfile
from pathlib import Path

import gallery


def picker_catalog(include_private=False, include_packs=False):
    public, files = gallery.read_catalog()
    gallery.check(public, files)
    private = []
    if include_private:
        private, _ = gallery.read_private(public)
        if not private:
            raise ValueError("No private Chickens found in private/discord/catalog.json")
    if include_packs:
        imported, _ = gallery.read_packs(public + private)
        if not imported:
            raise ValueError("No imported collections found in private/packs")
        private.extend(imported)

    catalog = []
    media = {}
    for index, row in enumerate(public + private):
        key = row["id"]
        png = f"media/{key}.png"
        if not re.fullmatch(r"[a-z0-9-]{1,100}", key) or png in media:
            raise ValueError(f"Invalid or duplicate reaction ID: {key}")
        item = {field: row[field] for field in ("id", "title", "category", "tags")}
        item["collection"] = row.get("collection", "hamsters")
        item["file"] = png
        # Each gallery reader verifies all source paths and file signatures.
        # Preserve public credits and omit private source paths and credits.
        if index < len(public):
            for field in ("source", "credit", "artist", "creator"):
                if field in row:
                    item[field] = row[field]
        else:
            if "collectionName" in row:
                item["collectionName"] = row["collectionName"]
            if "animation" in row:
                animation = gallery.ROOT / row["animation"]["file"]
                name = f"media/{key}{animation.suffix}"
                media[name] = animation
                item["animation"] = {"file": name}
        media[png] = gallery.ROOT / row["file"]
        catalog.append(item)
    return catalog, media


def write_picker(archive, catalog, media):
    phone = gallery.ROOT / "iphone"
    script = (phone / "Reactions.js").read_bytes().decode("utf-8")
    package = {
        "name": "Reactions",
        "always_run_in_app": True,
        "icon": {"color": "pink", "glyph": "images"},
        "script": script,
        "share_sheet_inputs": [],
    }
    archive.writestr("Reactions.scriptable", json.dumps(package, ensure_ascii=False))
    archive.writestr("Reactions.js", script)
    archive.write(phone / "Setup.txt", "Setup.txt")
    for name in ("index.html", "picker.css", "picker.js"):
        archive.write(phone / name, "picker/" + name)
    archive.write(gallery.ROOT / gallery.SEARCH, "picker/" + gallery.SEARCH)
    data = json.dumps(catalog, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    archive.writestr("picker/catalog.js", f"window.REACTIONS = {data};\n")
    for name, path in media.items():
        archive.write(path, "picker/" + name, compress_type=zipfile.ZIP_STORED)


def build(include_private=False, include_packs=False):
    catalog, media = picker_catalog(include_private, include_packs)
    suffix = "-Custom" if include_packs else "-Private" if include_private else ""
    target = gallery.ROOT / "outputs" / f"iPhone-Reactions{suffix}.zip"
    if target.resolve() != target:
        raise ValueError("The iPhone pack must stay in the project's outputs directory")
    target.parent.mkdir(exist_ok=True)
    # Never replace a working archive with a partially written one.
    temp = tempfile.NamedTemporaryFile(dir=target.parent, prefix=".iphone-", suffix=".tmp", delete=False)
    pending = Path(temp.name)
    try:
        with temp, zipfile.ZipFile(temp, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            write_picker(archive, catalog, media)
        pending.replace(target)
    finally:
        pending.unlink(missing_ok=True)
    print(f"Saved {target} ({len(catalog)} reactions, {target.stat().st_size / 1048576:.1f} MiB)")
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--include-private", action="store_true",
                        help="Make a separate private pack including the reviewed Discord emotes.")
    parser.add_argument("--include-packs", action="store_true",
                        help="Include imported collections in iPhone-Reactions-Custom.zip. "
                             "Add --include-private to include reviewed Discord emotes too.")
    args = parser.parse_args()
    try:
        build(args.include_private, args.include_packs)
    except (OSError, AssertionError, KeyError, TypeError, ValueError) as error:
        parser.error(str(error) or "Invalid gallery. Run python gallery.py --check for details.")
