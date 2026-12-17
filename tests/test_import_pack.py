"""Exercise the optional collection importer using only temporary, synthetic files."""
import io
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import gallery
import import_pack

try:
    from PIL import Image, features
except ImportError:
    Image = None


def picture(fmt="PNG", animated=False, **options):
    data = io.BytesIO()
    first = Image.new("RGBA", (6, 8), (200, 0, 40, 125))
    if animated:
        options.update(save_all=True, append_images=[Image.new("RGBA", first.size, "blue")], duration=100)
    if fmt == "JPEG":
        first = first.convert("RGB")
    first.save(data, fmt, **options)
    return data.getvalue()


@unittest.skipUnless(Image, "Install Pillow to test the optional pack importer")
class ImportTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.project = self.root / "gallery"
        self.project.mkdir()
        for name in ("gallery.py", "public_packs.py", "import_pack.py"):
            shutil.copyfile(gallery.ROOT / name, self.project / name)
        root = patch.object(gallery, "ROOT", self.project)
        root.start()
        self.addCleanup(root.stop)
        self.folder = self.root / "sticker set"
        self.folder.mkdir()
        self.packs = self.project / "private/packs"
        self.archive = self.root / "stickers.zip"

    def test_cli_folder_and_zip_produce_the_same_pack_and_gallery_can_read_it(self):
        exif = Image.Exif()
        exif[274] = 6
        files = {
            "Animals/KittyDance__123456789.PnG": picture(),
            "nap-time.jpg": picture("JPEG", exif=exif),
            "metadata.csv": "\ufefffile,title,category,tags\nnap-time.jpg,Très sleepy,Tired,nap | lights out\n".encode(),
            "ignored.txt": b"private",
            "__MACOSX/._nap-time.jpg": b"not an image",
        }
        with zipfile.ZipFile(self.archive, "w") as archive:
            for name, data in files.items():
                archive.writestr(name, data)
                path = self.folder / name
                path.parent.mkdir(exist_ok=True)
                path.write_bytes(data)
        expected = import_pack.import_pack(self.archive, "My Cäts", dry_run=True)
        self.assertFalse(self.packs.exists())
        subprocess.run([sys.executable, "-B", "import_pack.py", str(self.folder), "--name", "My Cäts"],
                       check=True, cwd=self.project, capture_output=True)
        rows, media = gallery.read_packs([])
        self.assertEqual(rows, expected)
        self.assertEqual(len(media), 2)
        cat, nap = rows
        self.assertEqual(cat["collection"], "my-cats")
        self.assertEqual(cat["category"], "Animals")
        self.assertEqual(cat["title"], "KittyDance")
        self.assertIn("Kitty Dance", cat["tags"])
        self.assertIn("123456789", cat["tags"])
        self.assertEqual((self.project / cat["file"]).read_bytes(), files["Animals/KittyDance__123456789.PnG"])
        self.assertEqual((nap["title"], nap["category"]), ("Très sleepy", "Tired"))
        self.assertIn("lights out", nap["tags"])
        self.assertIn("nap time", nap["tags"])
        with Image.open(self.project / nap["file"]) as rotated:
            self.assertEqual(rotated.size, (8, 6))
        self.assertFalse((self.project / "catalog.js").exists())
        self.assertEqual({p.relative_to(self.project).as_posix() for p in self.packs.rglob("*") if p.is_file()},
                         media | {"private/packs/my-cats/catalog.json"})
        for name, data in files.items():
            self.assertEqual((self.folder / name).read_bytes(), data)

    def test_long_generated_labels_fit_without_truncating_explicit_metadata(self):
        folder = "FavoriteCats" * 7
        stem = "happyCat" * 18
        filename = f"{folder}/{stem}.png"
        with zipfile.ZipFile(self.archive, "w") as archive:
            archive.writestr(filename, picture())
            archive.writestr("happyCat" * 14 + "__12345.gif", picture("GIF"))
        automatic = import_pack.import_pack(self.archive, "Cats", dry_run=True)
        self.assertEqual(len(automatic[0]["category"]), 60)
        self.assertLessEqual(len(automatic[0]["title"]), 120)
        self.assertTrue(all(len(tag) <= 120 for row in automatic for tag in row["tags"]))
        self.assertIn("12345", automatic[1]["tags"])
        with zipfile.ZipFile(self.archive, "a") as archive:
            archive.writestr("metadata.csv", f"file,title,category,tags\n{filename},Hi,Pets,joy\n")
        custom = import_pack.import_pack(self.archive, "Cats")[0]
        self.assertEqual(custom["id"], automatic[0]["id"])
        self.assertEqual((custom["title"], custom["category"]), ("Hi", "Pets"))
        self.assertIn("joy", custom["tags"])
        for field, limit in (("title", 120), ("category", 60), ("tags", 120)):
            with self.subTest(field=field), self.assertRaises(ValueError):
                import_pack.describe(filename, {field: "a" * (limit + 1)}, False)

    def test_zip_animation_bytes_and_static_previews(self):
        originals = {"gif": picture("GIF", True)}
        if features.check("webp"):
            originals["webp"] = picture("WEBP", True)
        with zipfile.ZipFile(self.archive, "w") as archive:
            for fmt, data in originals.items():
                archive.writestr(f"Wave.{fmt}", data)
        result = import_pack.import_pack(self.archive, "Dance!", "dancing-cats")
        self.assertEqual(len(result), len(originals))
        self.assertEqual(gallery.read_packs([])[0], result)
        for row in result:
            path = self.project / row["animation"]["file"]
            self.assertEqual(path.read_bytes(), originals[path.suffix[1:]])
            with Image.open(self.project / row["file"]) as preview:
                self.assertEqual(preview.format, "PNG")
                self.assertEqual(preview.n_frames, 1)
                self.assertEqual(preview.size, (6, 8))

    def test_unsafe_paths_duplicates_links_and_invalid_slugs_fail_closed(self):
        link = zipfile.ZipInfo("redirect.png")
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        for name in ("../out.png", "/outside.png", "c:/out.png", "..\\out.png", "GOOD.PNG", link):
            with self.subTest(name=name), zipfile.ZipFile(self.archive, "w") as archive:
                archive.writestr("good.png", picture())
                archive.writestr(name, picture())
            with self.assertRaises(ValueError):
                import_pack.import_pack(self.archive, "Cats")
        (self.folder / "good.png").write_bytes(picture())
        for slug in ("all", "chickens", "hamsters", "goobers", "local-cats", "con", "../outside", ""):
            with self.subTest(slug=slug), self.assertRaises(ValueError):
                import_pack.import_pack(self.folder, "Cats", slug)
        self.assertFalse((self.root / "out.png").exists())
        self.assertEqual(list(self.packs.iterdir()), [])

    def test_malformed_input_rolls_back_and_existing_pack_is_untouched(self):
        (self.folder / "a.png").write_bytes(picture())
        (self.folder / "z.png").write_bytes(b"not a PNG")
        with self.assertRaisesRegex(ValueError, "z.png"):
            import_pack.import_pack(self.folder, "Cats")
        self.assertEqual(list(self.packs.iterdir()), [])
        (self.folder / "z.png").write_bytes(picture("PNG"))
        with patch.object(import_pack, "MAX_FILE", 10), self.assertRaisesRegex(ValueError, "limit"):
            import_pack.import_pack(self.folder, "Cats")
        for csv in ("file,tags\nmissing.png,nap", "file\na.png\nA.png", "title\nsleepy"):
            (self.folder / "metadata.csv").write_text(csv, encoding="utf-8")
            with self.subTest(csv=csv), self.assertRaisesRegex(ValueError, "metadata.csv"):
                import_pack.import_pack(self.folder, "Cats")
        (self.folder / "metadata.csv").write_text("file,title\na.png,Kitty", encoding="utf-8")
        original = import_pack.import_pack(self.folder, "Cats")
        (self.folder / "a.png").write_bytes(picture("BMP"))
        with self.assertRaisesRegex(ValueError, "already exists"):
            import_pack.import_pack(self.folder, "Cats")
        self.assertEqual(gallery.read_packs([])[0], original)
        self.assertEqual((self.project / original[0]["file"]).read_bytes(), picture())
        self.assertEqual(list(self.packs.iterdir()), [self.packs / "cats"])


if __name__ == "__main__":
    unittest.main()
