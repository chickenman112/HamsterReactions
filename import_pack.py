"""Import a folder or ZIP of images into a new, local-only reaction collection."""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import re
import stat
import tempfile
import unicodedata
import zipfile
from contextlib import nullcontext
from pathlib import Path, PurePosixPath

import gallery

IMAGE_TYPES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}
MAX_FILE = 32 * 1024**2
MAX_INPUT = 512 * 1024**2
MAX_OUTPUT = 1024**3


def folder_files(root, directory):
    for path in directory.iterdir():
        if path.name.startswith(".") or path.name == "__MACOSX":
            continue
        relative = path.relative_to(root).as_posix()
        if path.is_symlink() or path.resolve() != path:
            raise ValueError(f"Linked files and folders are not supported: {relative}")
        if path.is_dir():
            yield from folder_files(root, path)
        elif path.is_file():
            yield relative, path.stat().st_size, path


def zip_files(archive):
    for info in archive.infolist():
        name = info.filename
        # Never extract ZIP entries or join an archive filename to a disk path.
        if (info.orig_filename != name or ":" in name or "\\" in name
                or any(part in ("", ".", "..") for part in name.removesuffix("/").split("/"))
                or stat.S_ISLNK(info.external_attr >> 16)):
            raise ValueError(f"Unsafe ZIP path: {name!r}")
        if info.is_dir() or any(p.startswith(".") or p == "__MACOSX" for p in name.split("/")):
            continue
        if info.flag_bits & 1:
            raise ValueError(f"Encrypted ZIP entry: {name}")
        yield name, info.file_size, info


def inventory(source, archive):
    images = {}
    metadata = None
    total = 0
    members = zip_files(archive) if archive else folder_files(source, source)
    for name, size, member in members:
        key = name.casefold()
        if key == "metadata.csv":
            if metadata is not None:
                raise ValueError("Duplicate metadata.csv")
            metadata = member
        elif PurePosixPath(key).suffix in IMAGE_TYPES:
            if key in images:
                raise ValueError(f"Duplicate image path: {name}")
            images[key] = name, member
        else:
            continue
        total += size
        if size > MAX_FILE or total > MAX_INPUT or len(images) > 2000:
            raise ValueError("Pack limit exceeded (2,000 images, 32 MiB each, 512 MiB total input)")
    if not images:
        raise ValueError("No PNG, JPEG, GIF, WebP or BMP images found")
    return images, metadata


def read_member(member, archive):
    with (archive.open(member) if archive else member.open("rb")) as stream:
        data = stream.read(MAX_FILE + 1)
    if len(data) > MAX_FILE:
        raise ValueError("Input exceeds 32 MiB")
    return data


def read_metadata(data, images):
    rows = csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
    fields = rows.fieldnames or []
    if ("file" not in fields or len(set(fields)) != len(fields)
            or set(fields) - {"file", "title", "category", "tags"}):
        raise ValueError("metadata.csv needs file and optionally title, category, tags")
    result = {}
    for row in rows:
        key = (row["file"] or "").replace("\\", "/").casefold()
        if None in row or key not in images or key in result:
            raise ValueError(f"Check metadata.csv line {rows.line_num} for extra columns, missing files or duplicates")
        result[key] = {k: (v or "").strip() for k, v in row.items()}
    return result


def label(value, field, limit):
    text = " ".join(value.split())
    if not text or len(text) > limit or any(ord(c) < 32 or ord(c) == 127 for c in text):
        raise ValueError(f"Use 1–{limit} printable characters for {field}")
    return text


def words(name):
    spaced = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name)
    return re.sub(r"[-_.\s]+", " ", spaced).strip()


def describe(filename, metadata, animated):
    path = PurePosixPath(filename)
    discord = re.fullmatch(r"(.+)__(\d+)", path.stem)
    stem = " ".join((discord[1] if discord else path.stem).split())
    spaced = words(stem)
    # Expanding camel case can itself exceed a field limit. Shorten only
    # generated text, so mistakes in metadata.csv still get reported.
    default_title = stem if discord else spaced or stem
    default_category = words(path.parent.name) or "Reactions"
    title = label(metadata.get("title") or default_title[:120], "title", 120)
    category = label(metadata.get("category") or default_category[:60], "category", 60)
    tags = [stem[:120], spaced[:120], "animated" if animated else "still"]
    if discord:
        tags.extend(["discord", discord[2][:120]])
    tags.extend(metadata.get("tags", "").split("|"))
    tags = list(dict.fromkeys(label(tag, "tag", 120) for tag in tags if tag.strip()))
    if len(tags) > 64:
        raise ValueError("Too many tags (64 maximum, including automatic tags)")
    return title, category, tags


def convert(data):
    from PIL import Image, ImageOps, ImageSequence

    if data.startswith(b"\x89PNG"):
        # Pillow verifies chunk checksums only before decoding or reading EXIF.
        with Image.open(io.BytesIO(data), formats=("PNG",)) as png:
            png.verify()
    with Image.open(io.BytesIO(data), formats=("PNG", "JPEG", "GIF", "WEBP", "BMP")) as image:
        pixels = image.width * image.height
        if pixels > 24_000_000:
            raise ValueError("Image exceeds 24 megapixels")
        animated = getattr(image, "is_animated", False)
        if animated and image.format not in {"GIF", "WEBP"}:
            raise ValueError("Convert animated PNGs to GIF or WebP before importing")
        if image.format == "PNG" and image.getexif().get(274, 1) == 1 and data[-8:-4] == b"IEND":
            image.load()
            return image.size, data, None
        first = ImageOps.exif_transpose(image).convert("RGBA")
        first.info.clear()
        preview = io.BytesIO()
        first.save(preview, "PNG")
        if animated:
            for number, frame in enumerate(ImageSequence.Iterator(image), 1):
                if number > 2000 or number * pixels > 240_000_000:
                    raise ValueError("Animation exceeds 2,000 frames or 240 million total pixels")
                frame.load()
        return first.size, preview.getvalue(), image.format.lower() if animated else None


def build(source, name, slug, stage):
    from PIL import Image

    rows = []
    ids = set()
    output_size = 0
    if stage:
        (stage / "media").mkdir()
    with (nullcontext() if source.is_dir() else zipfile.ZipFile(source)) as archive:
        images, csv_file = inventory(source, archive)
        metadata = read_metadata(read_member(csv_file, archive), images) if csv_file else {}
        for key, (filename, member) in sorted(images.items()):
            # Relative paths keep IDs stable across folder moves, edits and ZIP ordering.
            digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]
            rid = f"pack-{slug}-{digest}"
            base = f"private/packs/{slug}/media/{rid}"
            try:
                data = read_member(member, archive)
                (width, height), png, motion = convert(data)
                title, category, tags = describe(filename, metadata.get(key, {}), motion)
            except (ValueError, OSError, SyntaxError, Image.DecompressionBombError) as exc:
                raise ValueError(f"{filename}: {exc}") from exc
            output_size += len(png) + (len(data) if motion else 0)
            if output_size > MAX_OUTPUT:
                raise ValueError("Pack would exceed 1 GiB of media")
            asset = dict(file=base + ".png", width=width, height=height)
            row = dict(id=rid, collection=slug, collectionName=name, title=title,
                       category=category, tags=tags, source="", credit=f"Imported from {name}",
                       scene=True, preserve=True, original=asset, **asset)
            if motion:
                row["animation"] = {"file": base + "." + motion}
            gallery.validate_pack_row(row, slug, ids)
            ids.add(rid)
            if stage:
                (stage / "media" / (rid + ".png")).write_bytes(png)
                if motion:
                    (stage / "media" / (rid + "." + motion)).write_bytes(data)
            rows.append(row)
    return rows


def import_pack(source: Path, name: str, slug: str | None = None, *, dry_run=False):
    name = label(name, "name", 60)
    if slug is None:
        ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
        slug = re.sub("[^a-z0-9]+", "-", ascii_name.lower()).strip("-")
    gallery.validate_pack_slug(slug)
    target = gallery.ROOT / "private" / "packs" / slug
    if target.resolve() != target:
        raise ValueError("Refusing to write through a redirected pack directory")
    if target.exists():
        raise ValueError(f"Pack {slug} already exists. Choose a different --id.")
    if source.is_symlink():
        raise ValueError("Choose a folder or ZIP directly, without a symbolic link")
    source = source.resolve(strict=True)
    if not source.is_dir() and not source.is_file():
        raise ValueError("Choose an image folder or ZIP file")
    if target.is_relative_to(source):
        raise ValueError("Choose an input folder outside the pack destination")
    if dry_run:
        return build(source, name, slug, None)
    target.parent.mkdir(parents=True, exist_ok=True)
    # Only a complete pack can appear in the gallery. Never modify the source.
    with tempfile.TemporaryDirectory(dir=target.parent, prefix=".import-") as scratch:
        stage = Path(scratch)
        rows = build(source, name, slug, stage)
        (stage / "catalog.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        stage.rename(target)
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Image folder or ZIP with optional metadata.csv at its root")
    parser.add_argument("--name", required=True, help="Display name for the gallery menu")
    parser.add_argument("--id", help="Unique lowercase slug, e.g. funny-cats (default from name)")
    parser.add_argument("--dry-run", action="store_true", help="Check the entire import without writing files")
    args = parser.parse_args()
    try:
        result = import_pack(args.input, args.name, args.id, dry_run=args.dry_run)
    except ImportError:
        parser.error("Install Pillow first with python -m pip install Pillow")
    except (OSError, ValueError, csv.Error, zipfile.BadZipFile, NotImplementedError) as error:
        parser.error(str(error))
    action = "Checked" if args.dry_run else "Imported"
    print(f"{action} {len(result)} reactions ({sum('animation' in row for row in result)} animated)"
          f" for {result[0]['collectionName']} in private/packs/{result[0]['collection']}/")
