"""Test installed packs with synthetic data and a disposable loopback server."""
import http.server
import json
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import urlopen

import gallery
from .test_gallery import make_gallery


def make_pack(root):
    """Add a fictional pack to a make_gallery fixture."""
    key = "pack-cats-0123456789abcdef"
    base = f"private/packs/cats/media/{key}"
    png = base + ".png"
    gif = base + ".gif"
    chicken, = json.loads((root / "private/discord/catalog.json").read_text(encoding="utf-8"))
    (root / png).parent.mkdir(parents=True)
    shutil.copyfile(root / chicken["file"], root / png)
    shutil.copyfile(root / chicken["animation"]["file"], root / gif)
    still = dict(file=png, width=chicken["width"], height=chicken["height"])
    row = dict(**still, id=key, collection="cats", collectionName="My Cats", title="My dancing cat",
               category="Happy", tags=["cat", "happy", "dance"], scene=True, preserve=True,
               original=still, animation={"file": gif}, source="", credit="Imported from My Cats")
    catalog = root / "private/packs/cats/catalog.json"
    catalog.write_text(json.dumps([row]), encoding="utf-8")
    return catalog, row


class PersonalPacksTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        _, self.chicken = make_gallery(self.root)
        self.catalog, self.cat = make_pack(self.root)
        patcher = patch.object(gallery, "ROOT", self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    def cli(self, *args, success=True):
        result = subprocess.run([sys.executable, "-X", "utf8", "-B", "gallery.py", *args],
                                cwd=self.root, capture_output=True, encoding="utf-8")
        self.assertEqual(result.returncode == 0, success, result.stderr)

    def test_public_gallery_never_includes_local_packs(self):
        target = self.root / "catalog.json"
        for flags, count in (([], 2), (["--include-private"], 3)):
            self.cli("--json", target, *flags)
            rows = json.loads(target.read_text(encoding="utf-8"))
            self.assertEqual(len(rows), count)
            self.assertNotIn(self.cat, rows)
        self.cli("--json", target, "--collection", "cats", success=False)
        self.cli("--portable", "all.html", "--include-packs", success=False)
        self.cli("--portable", "all.html", "--collection", "cats", success=False)
        self.cli("--refresh", "--include-packs", success=False)
        self.cli("--refresh")
        html = (self.root / "outputs/Reaction-Gallery.html").read_text(encoding="utf-8")
        for row in (self.cat, self.chicken):
            self.assertNotIn(row["id"], html)
            self.assertNotIn(row["title"], html)
        for name in gallery.SCRIPTS:
            self.assertIn((self.root / name).read_text(encoding="utf-8"), html)

    def test_only_explicit_pack_handoff_includes_packs(self):
        target = self.root / "packs.json"
        self.cli("--check", "--include-packs")
        self.cli("--json", target, "--include-packs")
        rows = json.loads(target.read_text(encoding="utf-8"))
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[-1], self.cat)
        self.assertNotIn(self.chicken, rows)
        self.cli("--json", target, "--include-packs", "--collection", "cats")
        self.assertEqual(json.loads(target.read_text(encoding="utf-8")), [self.cat])
        self.cli("--json", target, "--include-packs", "--collection", "missing", success=False)
        self.cli("--json", target, "--include-packs", "--include-private")
        self.assertEqual(json.loads(target.read_text(encoding="utf-8"))[-2:], [self.chicken, self.cat])

    def test_local_launcher_serves_only_installed_pack_media(self):
        (self.catalog.parent / "media/unlisted.png").write_bytes(b"never serve")
        # Capture the launcher's real handler without opening a browser or binding the user's port.
        with (patch.object(http.server, "ThreadingHTTPServer") as listener, patch.object(threading, "Timer"),
              patch("builtins.print")):
            gallery.serve(*gallery.read_catalog())
        address, handler = listener.call_args.args
        self.assertEqual(address[0], "127.0.0.1")
        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            base = f"http://127.0.0.1:{server.server_port}/"
            try:
                with urlopen(base + "catalog.js") as response:
                    data = response.read()
                    self.assertEqual(response.headers["Cache-Control"], "no-store")
                    self.assertIn(self.cat["id"].encode(), data)
                    self.assertIn(self.chicken["id"].encode(), data)
                for name in (self.cat["file"], self.cat["animation"]["file"]):
                    with urlopen(base + name) as response:
                        self.assertEqual(response.headers["Cache-Control"], "no-store")
                        self.assertEqual(response.read(), (self.root / name).read_bytes())
                for name in ("private/packs/cats/catalog.json", "private/packs/cats/media/unlisted.png"):
                    with self.assertRaises(HTTPError) as error:
                        urlopen(base + name)
                    self.assertEqual(error.exception.code, 404)
            finally:
                server.shutdown()

    def test_invalid_pack_rejected_before_handoff(self):
        for slug in ("all", "goobers", "hamsters", "chickens", "constructor", "prototype", "__proto__",
                     "local-dogs", "CON", "com1", "../raw", "a/b", "a--b", "a" * 41):
            with self.subTest(slug=slug), self.assertRaises(ValueError):
                gallery.validate_pack_slug(slug)
        for update in ({"title": "\0bad"}, {"tags": ["x", 1]}, {"collection": "goobers"},
                       {"id": "goober-hug-me"}, {"width": -1}, {"file": "private/packs/cats/../raw.png"},
                       {"original": {"file": "https://example.com/other"}}, {"display": "extra"},
                       {"animation": self.chicken["animation"]}, {"source": "javascript:alert(1)"},
                       {"data": "file:///raw"}):
            self.catalog.write_text(json.dumps([{**self.cat, **update}]), encoding="utf-8")
            with self.subTest(fields=list(update)), self.assertRaises(ValueError):
                gallery.read_packs([])
        self.catalog.write_text(json.dumps([self.cat, self.cat]), encoding="utf-8")
        with self.assertRaises(ValueError):
            gallery.read_packs([])
        self.cli("--check", "--include-packs", success=False)
        self.cli("--check")
        self.catalog.write_text(json.dumps([self.cat]), encoding="utf-8")
        (self.root / self.cat["file"]).write_bytes(b"not an image")
        with self.assertRaises(ValueError):
            gallery.read_packs([])

    def test_public_data_rejects_foreign_collections_and_redirects(self):
        rows, files = gallery.read_catalog()
        path = self.root / "catalog.js"
        for replacement in ({"collection": "cats"}, {"collection": "chickens"},
                            {"file": "transparent/goobers/../../" + self.cat["file"]},
                            {"animation": self.cat["animation"]}, {"id": self.chicken["id"]}):
            altered = [{**rows[0], **replacement}, rows[1]]
            path.write_text("window.REACTIONS = " + json.dumps(altered) + ";", encoding="utf-8")
            with self.subTest(fields=list(replacement)), self.assertRaises(ValueError):
                gallery.read_catalog()
        # A stale graph can contain private IDs as either source or neighbor.
        graph = {rows[0]["id"]: [[self.cat["id"], 0.95]], self.chicken["id"]: [[rows[0]["id"], 0.85]]}
        (self.root / gallery.VISUALS).write_text(gallery.visual_script(graph), encoding="utf-8")
        self.assertEqual(gallery.visual_matches(rows), {})
        with self.assertRaises(ValueError):
            gallery.check(rows, files)

    def test_public_checks_survive_optimized_python(self):
        rows, _ = gallery.read_catalog()
        target = self.root / "public.json"
        for change in ({"discord_id": "123"}, {"scene": True, "tags": [*rows[0]["tags"], "full scene"]}):
            with self.subTest(change=list(change)):
                modified = [{**rows[0], **change}, rows[1]]
                (self.root / "catalog.js").write_text(
                    "window.REACTIONS = " + json.dumps(modified) + ";", encoding="utf-8")
                result = subprocess.run([sys.executable, "-B", "-O", "gallery.py", "--json", target],
                                        cwd=self.root, capture_output=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(target.exists())


if __name__ == "__main__":
    unittest.main()
