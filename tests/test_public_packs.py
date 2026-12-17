"""Exercise the public boundary without reading any real personal or public art."""
import base64
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import public_packs


TWO_FRAMES = base64.b64decode(
    "R0lGODlhAQABAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAAQAB"
    "AAAIBAABBAQAIfkEAQoAAQAsAAAAAAEAAQCBAIAAAAAAAAAAAAAACAQAAQQEADs=")


def write_catalog(root, slug, rows):
    script = f'window.REACTION_PACK_ROWS["{slug}"] = {json.dumps(rows)};\n'
    (root / "packs" / slug / "catalog.js").write_text(script, encoding="utf-8")


def write_index(root, packs):
    script = f"window.REACTION_PACKS = {json.dumps(packs)};\n"
    (root / "packs/index.js").write_text(script, encoding="utf-8")


def make_packs(root, shared_id):
    """Two independent 1px PNGs. The first pack also borrows a core reaction."""
    packs, rows = [], {}
    for slug, name, shared, png in (
        ("tbh", "TBH Creature", [shared_id],
         "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII="),
        ("cheems", "Cheems", [],
         "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=="),
    ):
        key = f"{slug}-grin"
        filename = f"packs/{slug}/media/{key}.png"
        (root / filename).parent.mkdir(parents=True, exist_ok=True)
        (root / filename).write_bytes(base64.b64decode(png))
        rows[slug] = [dict(id=key, title="Grin", category="Happy", tags=[slug, "happy", "smile", "grin"],
                           file=filename, width=1, height=1, source=f"https://example.org/{key}",
                           credit="Sample artwork")]
        packs.append(dict(id=slug, name=name, description="A test pack", count=1 + len(shared),
                          shared=shared, cover=filename))
        write_catalog(root, slug, rows[slug])
    write_index(root, packs)
    return packs, rows


def add_gif_pair(root, rows):
    row = rows["tbh"][0]
    row["animation"] = {"file": "packs/tbh/media/tbh-grin.gif"}
    row["original"] = dict(file="packs/tbh/originals/tbh-grin.png", width=1, height=1,
                           animation={"file": "packs/tbh/originals/tbh-grin.gif"})
    (root / row["animation"]["file"]).write_bytes(TWO_FRAMES)
    original = root / row["original"]["file"]
    original.parent.mkdir()
    original.write_bytes(base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="))
    # Change the first palette entry so the two animation payloads are distinct.
    original.with_suffix(".gif").write_bytes(TWO_FRAMES[:13] + b"\x80" + TWO_FRAMES[14:])
    write_catalog(root, "tbh", [row])
    return row


class PublicPacksTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.packs, self.rows = make_packs(self.root, "core-grin")
        self.core = [{"id": "core-grin"}, {"collection": "chickens", "id": "private-id"}]

    def test_only_registered_files_and_no_copies_of_core_rows(self):
        (self.root / "packs/unlisted").mkdir()
        write_catalog(self.root, "unlisted", [{"private": True}])
        (self.root / "packs/tbh/media/stale.png").write_bytes(b"unlisted")
        self.assertEqual(public_packs.read_index(self.root), self.packs)
        loaded, files = public_packs.load(self.root, self.core)
        self.assertEqual(files, {"packs/index.js", "packs/tbh/catalog.js", "packs/cheems/catalog.js",
                                 *(pack["cover"] for pack in self.packs)})
        self.assertEqual(list(loaded), ["tbh", "cheems"])
        for pack in self.packs:
            slug = pack["id"]
            original = dict(file=pack["cover"], width=1, height=1)
            self.assertEqual(loaded[slug], [dict(self.rows[slug][0], collection=slug, collectionName=pack["name"],
                                                  publicPack=True, scene=True, preserve=True, original=original)])

    def test_only_core_ids_can_be_shared_and_counts_include_each_id_once(self):
        for change in (dict(count=1), dict(shared=["private-id"]), dict(shared=["cheems-grin"]),
                       dict(shared=["core-grin"] * 2, count=3), dict(cover="packs/tbh/media/tbh-absent.png"),
                       dict(cover="packs/cheems/media/cheems-grin.png"), dict(description=""), dict(file="private")):
            with self.subTest(change=change), self.assertRaises(ValueError):
                write_index(self.root, [dict(self.packs[0], **change), self.packs[1]])
                public_packs.load(self.root, self.core)

    def test_poster_and_animation_versions_are_explicit(self):
        row = add_gif_pair(self.root, self.rows)
        for poster, motion, original_motion in [
            (True, True, True), (True, True, False), (True, False, False), (False, True, False)
        ]:
            with self.subTest(poster=poster, motion=motion, original_motion=original_motion):
                candidate = dict(row, original=dict(row["original"]))
                if not original_motion:
                    del candidate["original"]["animation"]
                if not poster:
                    del candidate["original"]
                if not motion:
                    del candidate["animation"]
                write_catalog(self.root, "tbh", [candidate])
                packs, files = public_packs.load(self.root, self.core)
                actual = packs["tbh"][0]
                self.assertEqual(actual["scene"], not poster)
                self.assertEqual(actual["preserve"], not poster)
                self.assertEqual(row["animation"]["file"] in files, motion)
                self.assertEqual(row["original"]["file"] in files, poster)
                self.assertEqual(row["original"]["animation"]["file"] in files, original_motion)
                self.assertEqual(actual.get("animation"), candidate.get("animation"))
                if poster:
                    self.assertEqual(actual["original"], candidate["original"])

    def test_reject_gif_and_original_paths_or_data_not_bound_to_the_public_row(self):
        row = add_gif_pair(self.root, self.rows)
        original = row["original"]
        for change in [
            dict(animation=None), dict(original={}), dict(original=None),
            dict(animation=dict(row["animation"], data="data:image/gif;base64,AAA")),
            dict(animation={"file": "packs/tbh/media/other.gif"}),
            dict(animation={"file": "private/discord/animated/123.gif"}),
            dict(animation=original["animation"]),
            dict(original=dict(original, width=True)), dict(original=dict(original, height=2)),
            dict(original=dict(original, file=row["file"])),
            dict(original=dict(original, data="data:image/png;base64,AAA")),
            dict(original=dict(original, animation=row["animation"])),
            dict(original=dict(original, animation={"file": "packs/tbh/originals/../../private/x.gif"})),
        ]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                write_catalog(self.root, "tbh", [dict(row, **change)])
                public_packs.load(self.root, self.core)
        del row["animation"]
        write_catalog(self.root, "tbh", [row])
        with self.assertRaises(ValueError):
            public_packs.load(self.root, self.core)

    def test_gifs_require_real_frame_blocks_and_a_complete_container(self):
        row = add_gif_pair(self.root, self.rows)
        # A comment containing a second image descriptor is still only one frame.
        end = TWO_FRAMES.index(b"\x21\xf9", TWO_FRAMES.index(b"\x21\xf9") + 1)
        comment = b"\x21\xfe\x0a\x2c" + b"\0" * 9 + b"\0"
        for version in (row, row["original"]):
            path = self.root / version["animation"]["file"]
            for invalid in [b"not a GIF", TWO_FRAMES[:end] + b";", TWO_FRAMES[:end] + comment + b";",
                            TWO_FRAMES[:-2] + b";", TWO_FRAMES[:30], TWO_FRAMES + b"extra"]:
                with self.subTest(path=path.name, size=len(invalid)), self.assertRaisesRegex(ValueError, "GIF"):
                    path.write_bytes(invalid)
                    public_packs.load(self.root, self.core)
            path.write_bytes(TWO_FRAMES)

    def test_invalid_or_duplicate_collection_keys(self):
        for slug in ["../private", "chickens", "all", "goobers", "hamsters", "constructor", "local-x", "con", "tbh"]:
            with self.subTest(slug=slug), self.assertRaises(ValueError):
                write_index(self.root, [self.packs[0], dict(self.packs[0], id=slug)])
                public_packs.read_index(self.root)

    def test_catalog_does_not_allow_scripts_or_ambiguous_fields(self):
        path = self.root / "packs/tbh/catalog.js"
        valid = path.read_text(encoding="utf-8")
        for script in [valid + "alert(1);", valid.replace('["tbh"]', '["cheems"]'),
                       valid.replace('"title":', '"title":"unexpected","title":'), "[];"]:
            with self.subTest(script=script), self.assertRaises(ValueError):
                path.write_text(script, encoding="utf-8")
                public_packs.load(self.root, self.core)

    def test_reject_untrusted_metadata_or_media_paths(self):
        for change in (dict(source="file:///local"), dict(source="https:///missing-host"), dict(credit=" "),
                       dict(tags=["x", "y", "z", "X"]), dict(width=2), dict(width=True), dict(publicPack=True),
                       dict(id="cheems-grin"), dict(file="packs/tbh/media/../../../private/discord/file.png"),
                       dict(file="packs/cheems/media/cheems-grin.png")):
            with self.subTest(change=change), self.assertRaises(ValueError):
                write_catalog(self.root, "tbh", [dict(self.rows["tbh"][0], **change)])
                public_packs.load(self.root, self.core)

    def test_duplicated_art_or_reused_core_id(self):
        png = (self.root / self.packs[0]["cover"]).read_bytes()
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            public_packs.load(self.root, self.core + [{"id": "tbh-grin"}])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            public_packs.load(self.root, self.core, core_hashes={hashlib.sha256(png).digest()})
        (self.root / self.packs[1]["cover"]).write_bytes(png)
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            public_packs.load(self.root, self.core)
        (self.root / self.packs[1]["cover"]).write_bytes(png[:-10])
        with self.assertRaisesRegex(ValueError, "PNG"):
            public_packs.load(self.root, self.core)

    def test_reject_redirected_files_even_without_symlink_privileges(self):
        resolve = Path.resolve
        for name in ["packs/index.js", "packs/tbh/catalog.js", self.packs[0]["cover"]]:
            def redirected(path):
                return self.root / "private" if path == self.root / name else resolve(path)
            with self.subTest(name=name), patch.object(Path, "resolve", redirected), self.assertRaises(ValueError):
                public_packs.load(self.root, self.core)
