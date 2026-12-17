import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

import gallery
from .test_gallery import make_gallery
from .test_personal_packs import make_pack
from .test_public_packs import add_gif_pair, make_packs, write_index


def read_catalog(data):
    return json.loads(data.decode("utf-8").strip().removeprefix("window.REACTIONS = ").removesuffix(";"))


class IPhonePackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.example = Path(temp.name).resolve()
        _, cls.chicken = make_gallery(cls.example)
        shutil.copyfile(gallery.ROOT / "iphone_pack.py", cls.example / "iphone_pack.py")
        phone = cls.example / "iphone"
        phone.mkdir()
        for name in ("Reactions.js", "Setup.txt", "index.html", "picker.js", "picker.css"):
            (phone / name).write_bytes(f"// Test 🐹 {name}\r\n".encode())
        (phone / "local-only.txt").write_text("ignore this")
        (cls.example / "private/discord/png/999.png").write_bytes(b"unselected")

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = shutil.copytree(self.example, Path(temp.name) / "project")
        self.public = self.root / "outputs/iPhone-Reactions.zip"
        self.private = self.root / "outputs/iPhone-Reactions-Private.zip"
        self.custom = self.root / "outputs/iPhone-Reactions-Custom.zip"
        self.combined = self.root / "outputs/iPhone-Reactions-Custom-Private.zip"
        self.discord = self.root / "private/discord/catalog.json"

    def run_builder(self, *args, success=True):
        result = subprocess.run([sys.executable, "-X", "utf8", "-B", "iphone_pack.py", *args],
                                cwd=self.root, capture_output=True, encoding="utf-8")
        self.assertEqual(result.returncode == 0, success, result.stderr)
        return result.stderr

    def test_each_private_source_requires_explicit_opt_in(self):
        _, imported = make_pack(self.root)
        self.run_builder()
        self.assertFalse(self.private.exists())
        self.assertFalse(self.custom.exists())
        public_bytes = self.public.read_bytes()
        self.run_builder("--include-private")
        self.assertFalse(self.custom.exists())
        private_bytes = self.private.read_bytes()
        self.run_builder("--include-packs")
        custom_bytes = self.custom.read_bytes()
        self.assertFalse(self.combined.exists())
        self.run_builder("--include-packs", "--include-private")
        source = read_catalog((self.root / "catalog.js").read_bytes())
        for path, expected in ((self.public, source), (self.private, source + [self.chicken]),
                               (self.custom, source + [imported]),
                               (self.combined, source + [self.chicken, imported])):
            with self.subTest(path=path.name), zipfile.ZipFile(path) as archive:
                self.assertIsNone(archive.testzip())
                script = (self.root / "iphone/Reactions.js").read_bytes()
                self.assertEqual(archive.read("Reactions.js"), script)
                package = json.loads(archive.read("Reactions.scriptable"))
                self.assertEqual(package["name"], "Reactions")
                self.assertTrue(package["always_run_in_app"])
                self.assertEqual(package["script"].encode(), script)
                self.assertEqual(archive.read("picker/reaction-search.js"), (self.root / gallery.SEARCH).read_bytes())
                members = ["Reactions.scriptable", "Reactions.js", "Setup.txt", "picker/index.html",
                           "picker/picker.js", "picker/picker.css", "picker/reaction-search.js", "picker/catalog.js",
                           "picker/celebration.js"]
                rows = read_catalog(archive.read("picker/catalog.js"))
                for item, original in zip(rows, expected, strict=True):
                    for field in ("id", "title", "category", "tags"):
                        self.assertEqual(item[field], original[field])
                    self.assertEqual(item["collection"], original.get("collection", "hamsters"))
                    self.assertNotIn("original", item)
                    if original is imported:
                        self.assertEqual(item["collectionName"], imported["collectionName"])
                    if original is self.chicken or original is imported:
                        self.assertNotIn("credit", item)
                    else:
                        for field in ("source", "credit", "artist"):
                            self.assertEqual(item.get(field), original.get(field))
                    assets = [(item, original)]
                    if "animation" in original:
                        assets.append((item["animation"], original["animation"]))
                    for packed, asset in assets:
                        file = self.root / asset["file"]
                        self.assertEqual(packed["file"], f"media/{item['id']}{file.suffix}")
                        member = "picker/" + packed["file"]
                        members.append(member)
                        self.assertEqual(archive.read(member), file.read_bytes())
                self.assertCountEqual(archive.namelist(), members)
        self.assertEqual(self.custom.read_bytes(), custom_bytes)
        self.assertEqual(self.public.read_bytes(), public_bytes)
        self.assertEqual(self.private.read_bytes(), private_bytes)

    def test_missing_imports_fail_even_if_other_private_media_exists(self):
        for args in (["--include-packs"], ["--include-packs", "--include-private"]):
            self.assertIn("No imported collections", self.run_builder(*args, success=False))
            self.assertFalse(self.custom.exists())
            self.assertFalse(self.combined.exists())

    def test_public_addons_keep_shared_media_and_personal_data_separate(self):
        core = read_catalog((self.root / "catalog.js").read_bytes())
        shared = core[0]["id"]
        packs, additions = make_packs(self.root, shared)
        names = {pack["id"]: pack["name"] for pack in packs}
        self.run_builder()
        original = self.public.read_bytes()
        for selection in (["tbh"], ["cheems"], ["tbh", "cheems"]):
            with self.subTest(selection=selection):
                args = [arg for slug in selection for arg in ("--public-pack", slug)]
                self.run_builder(*args)
                suffix = "+".join(sorted(selection))
                path = self.root / f"outputs/iPhone-Reactions-Packs-{suffix}.zip"
                with zipfile.ZipFile(path) as archive:
                    rows = read_catalog(archive.read("picker/catalog.js"))
                    by_id = {row["id"]: row for row in rows}
                    self.assertEqual(len(rows), len(core) + len(selection))
                    self.assertEqual(by_id[shared].get("alsoIn", []), ["tbh"] if "tbh" in selection else [])
                    media = [p for p in archive.namelist() if p.startswith("picker/media/")]
                    self.assertCountEqual(media, ["picker/" + row["file"] for row in rows])
                    for slug in selection:
                        src = additions[slug][0]
                        row = by_id[src["id"]]
                        self.assertEqual(row["collection"], slug)
                        self.assertEqual(row["collectionName"], names[slug])
                        self.assertTrue(row["publicPack"])
                        for field in ("source", "credit", "tags"):
                            self.assertEqual(row[field], src[field])
                        self.assertEqual(archive.read("picker/" + row["file"]),
                                         (self.root / src["file"]).read_bytes())
                self.assertEqual(self.public.read_bytes(), original)
        self.run_builder("--public-pack", "tbh", "--include-private")
        path = self.root / "outputs/iPhone-Reactions-Packs-tbh-Private.zip"
        with zipfile.ZipFile(path) as archive:
            rows = read_catalog(archive.read("picker/catalog.js"))
            self.assertEqual(rows[-1]["id"], self.chicken["id"])
            self.assertNotIn("credit", rows[-1])

    def test_public_gif_exports_preferred_animation_and_matching_poster(self):
        shared = read_catalog((self.root / "catalog.js").read_bytes())[0]["id"]
        _, additions = make_packs(self.root, shared)
        src = add_gif_pair(self.root, additions)
        for flag, suffix in (("--public-pack", "Packs"), ("--collection", "Only")):
            with self.subTest(flag=flag):
                self.run_builder(flag, "tbh")
                with zipfile.ZipFile(self.root / f"outputs/iPhone-Reactions-{suffix}-tbh.zip") as archive:
                    rows = read_catalog(archive.read("picker/catalog.js"))
                    item = next(r for r in rows if r["id"] == src["id"])
                    self.assertEqual(item["animation"], {"file": "media/tbh-grin.gif"})
                    self.assertEqual(item["file"], "media/tbh-grin.png")
                    self.assertNotIn("original", item)
                    for packed, source in ((item, src), (item["animation"], src["animation"])):
                        self.assertEqual(archive.read("picker/" + packed["file"]),
                                         (self.root / source["file"]).read_bytes())
                    media = [name for name in archive.namelist() if name.startswith("picker/media/")]
                    self.assertCountEqual(media, ["picker/" + r["file"] for r in rows]
                                          + ["picker/media/tbh-grin.gif"])

    def test_invalid_public_selection_fails_before_writing(self):
        shared = read_catalog((self.root / "catalog.js").read_bytes())[0]["id"]
        make_packs(self.root, shared)
        for args in (["tbh", "tbh"], ["unknown"], ["chickens"], ["../private"]):
            with self.subTest(args=args):
                self.run_builder(*(arg for slug in args for arg in ("--public-pack", slug)), success=False)
        self.assertFalse(list(self.root.rglob("*.zip")))

    def test_single_collection_exports_only_the_selected_public_rows(self):
        core = read_catalog((self.root / "catalog.js").read_bytes())
        shared = core[0]
        _, additions = make_packs(self.root, shared["id"])
        self.run_builder()
        self.run_builder("--public-pack", "tbh")
        combined = self.root / "outputs/iPhone-Reactions-Packs-tbh.zip"
        originals = {path: path.read_bytes() for path in (self.public, combined)}
        for slug, expected in (("tbh", [*additions["tbh"], shared]), ("cheems", additions["cheems"]),
                               ("goobers", [core[0]]), ("hamsters", [core[1]])):
            with self.subTest(slug=slug):
                self.run_builder("--collection", slug)
                path = self.root / f"outputs/iPhone-Reactions-Only-{slug}.zip"
                with zipfile.ZipFile(path) as archive:
                    rows = read_catalog(archive.read("picker/catalog.js"))
                    self.assertEqual({row["collection"] for row in rows}, {slug})
                    self.assertCountEqual([row["id"] for row in rows], [src["id"] for src in expected])
                    media = [p for p in archive.namelist() if p.startswith("picker/media/")]
                    self.assertCountEqual(media, [f"picker/media/{src['id']}.png" for src in expected])
                    for row in rows:
                        src = next(r for r in expected if r["id"] == row["id"])
                        self.assertEqual(archive.read("picker/" + row["file"]), (self.root / src["file"]).read_bytes())
                        self.assertEqual(row["source"], src["source"])
                        self.assertNotIn("alsoIn", row)
        for path, data in originals.items():
            self.assertEqual(path.read_bytes(), data)

    def test_shared_picture_is_stored_once_across_multiple_addons(self):
        shared = read_catalog((self.root / "catalog.js").read_bytes())[0]["id"]
        packs, _ = make_packs(self.root, shared)
        packs[1].update(shared=[shared], count=2)
        write_index(self.root, packs)
        self.run_builder("--public-pack", "tbh", "--public-pack", "cheems")
        with zipfile.ZipFile(self.root / "outputs/iPhone-Reactions-Packs-cheems+tbh.zip") as archive:
            rows = read_catalog(archive.read("picker/catalog.js"))
            self.assertEqual([row["alsoIn"] for row in rows if row["id"] == shared], [["tbh", "cheems"]])
            self.assertEqual(archive.namelist().count(f"picker/media/{shared}.png"), 1)

    def test_single_collection_rejects_unknown_or_mixed_sources(self):
        shared = read_catalog((self.root / "catalog.js").read_bytes())[0]["id"]
        make_packs(self.root, shared)
        for args in (["tbh", "--include-private"], ["tbh", "--include-packs"],
                     ["tbh", "--public-pack", "cheems"], ["unknown"], ["chickens"], ["../private"], [""]):
            with self.subTest(args=args):
                self.run_builder("--collection", *args, success=False)
        self.assertFalse(list(self.root.rglob("*.zip")))

    def test_missing_private_input_fails_closed_and_does_not_affect_public_build(self):
        self.discord.unlink()
        self.assertIn("No private Chickens", self.run_builder("--include-private", success=False))
        self.assertFalse(self.private.exists())
        self.run_builder()
        self.assertTrue(self.public.exists())

    def test_rejects_unsafe_archive_names_and_unchecked_animations(self):
        path = self.root / "catalog.js"
        rows = read_catalog(path.read_bytes())
        tags = self.root / "tags.csv"
        original_tags = tags.read_text(encoding="utf-8")
        for change in ({"id": "../../outside"}, {"animation": self.chicken["animation"]}):
            altered = {**rows[0], **change}
            path.write_text("window.REACTIONS = " + json.dumps([altered, rows[1]]) + ";", encoding="utf-8")
            tags.write_text(original_tags.replace(rows[0]["id"], altered["id"], 1), encoding="utf-8")
            self.assertIn("reaction ID" if "id" in change else "public media", self.run_builder(success=False))
            self.assertFalse(self.public.exists())

    def test_failed_write_preserves_working_pack(self):
        self.run_builder("--include-private")
        previous = self.private.read_bytes()
        (self.root / "iphone/picker.js").unlink()
        self.run_builder("--include-private", success=False)
        self.assertEqual(self.private.read_bytes(), previous)
        self.assertEqual(list(self.private.parent.iterdir()), [self.private])


if __name__ == "__main__":
    unittest.main()
