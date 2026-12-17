"""Build the offline iPhone picker from the gallery's selected media only."""

import argparse
import json
import re
import zipfile

import gallery


def picker_catalog(include_private=False, include_packs=False, public_packs=(), collection=None):
    if collection is not None and (public_packs or include_packs or include_private):
        raise ValueError("--collection cannot be combined with --public-pack, --include-packs or --include-private")
    public, files = gallery.read_catalog()
    gallery.check(public, files)
    if collection in gallery.PUBLIC:
        public = [row for row in public if row.get("collection", "hamsters") == collection]
    elif collection is not None:
        public = gallery.public_selection(public, [collection], standalone=True)
    elif public_packs:
        public = gallery.public_selection(public, public_packs)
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
            for field in ("source", "credit", "artist", "creator", "collectionName", "publicPack", "alsoIn"):
                if field in row:
                    item[field] = row[field]
        else:
            if "collectionName" in row:
                item["collectionName"] = row["collectionName"]
        # The picker uses the preferred image in every collection. Pair its
        # poster with its own animation, leaving alternate originals out.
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
    archive.write(gallery.ROOT / "web/celebration.js", "picker/celebration.js")
    data = json.dumps(catalog, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    archive.writestr("picker/catalog.js", f"window.REACTIONS = {data};\n")
    for name, path in media.items():
        archive.write(path, "picker/" + name, compress_type=zipfile.ZIP_STORED)


def build(include_private=False, include_packs=False, public_packs=(), collection=None):
    catalog, media = picker_catalog(include_private, include_packs, public_packs, collection)
    # Only registered slugs reach the filename. Keep official selections separate
    # from both the default download and builds containing personal collections.
    suffix = ""
    if collection is not None:
        suffix = "-Only-" + collection
    elif public_packs:
        suffix = "-Packs-" + "+".join(sorted(public_packs))
    suffix += ("-Custom" if include_packs else "") + ("-Private" if include_private else "")
    target = gallery.ROOT / "outputs" / f"iPhone-Reactions{suffix}.zip"
    if target.resolve() != target:
        raise ValueError("The iPhone pack must stay in the project's outputs directory")
    with gallery.atomic_output(target, binary=True) as fp:
        with zipfile.ZipFile(fp, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            write_picker(archive, catalog, media)
    print(f"Saved {target} ({len(catalog)} reactions, {target.stat().st_size / 1048576:.1f} MiB)")
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collection", metavar="KEY",
                        help="Build only one public collection, e.g. --collection tbh or --collection hamsters.")
    parser.add_argument("--public-pack", action="append", default=[], metavar="KEY",
                        help="Add an optional public pack alongside Goobers and Hamsters. "
                             "Repeat for more packs, e.g. --public-pack tbh --public-pack cheems.")
    parser.add_argument("--include-private", action="store_true",
                        help="Make a separate private pack including the reviewed Discord emotes.")
    parser.add_argument("--include-packs", action="store_true",
                        help="Include imported collections in iPhone-Reactions-Custom.zip. "
                             "With --include-private, write iPhone-Reactions-Custom-Private.zip.")
    args = parser.parse_args()
    try:
        build(args.include_private, args.include_packs, args.public_pack, args.collection)
    except (OSError, AssertionError, KeyError, TypeError, ValueError) as error:
        parser.error(str(error) or "Invalid gallery. Run python gallery.py --check for details.")
