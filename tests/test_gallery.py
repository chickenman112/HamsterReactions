"""Exercise a disposable picker. Never read the owner's private catalog."""
import base64
import csv
import hashlib
import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from contextlib import contextmanager
from functools import cache
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import gallery
from .test_public_packs import TWO_FRAMES, add_gif_pair, make_packs, write_catalog


@cache
def public_examples():
    # Validate the source gallery once. Each test edits only its own serialized copies.
    rows, _ = gallery.read_catalog()
    return [next(row for row in rows if row.get("collection", "hamsters") == key)
            for key in ("goobers", "hamsters")]


def make_gallery(root):
    """Two public examples plus a fictional animated emote."""
    for filename in (*gallery.PY_SOURCES, "windows_clipboard.py", "index.html", *gallery.STYLES, *gallery.SCRIPTS):
        destination = root / filename
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(gallery.ROOT / filename, destination)
    (root / "packs").mkdir()
    (root / "packs/index.js").write_text("window.REACTION_PACKS = [];", encoding="utf-8")
    public = public_examples()
    (root / "catalog.js").write_text("window.REACTIONS = " + json.dumps(public) + ";", encoding="utf-8")
    (root / gallery.VISUALS).write_text(gallery.visual_script(
        {public[0]["id"]: [[public[1]["id"], 0.7]]}), encoding="utf-8")
    with (root / "tags.csv").open("w", newline="", encoding="utf-8") as fp:
        csv_file = csv.writer(fp)
        csv_file.writerow(["id", "title", "category", "tags", "collection", "png", "original", "source", "credit"])
        for row in public:
            csv_file.writerow([row["id"], row["title"], row["category"],
                               " | ".join(row["tags"]), row.get("collection", "hamsters"),
                               row["file"], row["original"]["file"], row["source"], row.get("credit", "")])
            for asset in gallery.versions(row):
                dst = root / asset["file"]
                dst.parent.mkdir(exist_ok=True, parents=True)
                shutil.copyfile(gallery.ROOT / asset["file"], dst)
    png = "private/discord/png/123.png"
    gif = "private/discord/animated/123.gif"
    (root / png).parent.mkdir(parents=True)
    (root / gif).parent.mkdir()
    shutil.copyfile(root / public[0]["file"], root / png)
    (root / gif).write_bytes(TWO_FRAMES)
    still = dict(file=png, width=public[0]["width"], height=public[0]["height"])
    chicken = dict(**still, id="discord-123", collection="chickens", title="Chkn_Test",
                   category="Happy", tags=["Chkn_Test", "happy", "cheer"], scene=True,
                   preserve=True, original=still, animation={"file": gif}, credit="Test emote")
    catalog = root / "private/discord/catalog.json"
    catalog.write_text(json.dumps([chicken]), encoding="utf-8")
    return catalog, chicken


@contextmanager
def loopback(handler):
    """Serve a disposable gallery on a fresh port, even when tests run concurrently."""
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()


class GalleryCase(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.catalog, self.chicken = make_gallery(self.root)
        patcher = patch.object(gallery, "ROOT", self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    def cli(self, *args, success=True, seed=1):
        result = subprocess.run([sys.executable, "-X", "utf8", "-B", "gallery.py", *args], cwd=self.root,
                                capture_output=True, encoding="utf-8", env={**os.environ, "PYTHONHASHSEED": str(seed)})
        self.assertEqual(result.returncode == 0, success, result.stderr)


class PrivateGalleryTests(GalleryCase):
    def test_site_includes_only_public_assets_and_refuses_reused_folders(self):
        cover = self.root / "docs/cover.png"
        cover.parent.mkdir()
        shutil.copyfile(self.root / public_examples()[0]["file"], cover)
        (self.root / "web/unlisted.js").write_text("local data")
        site = self.root / "build/site"
        self.cli("--site", site, "--include-private", success=False)
        self.cli("--site", site, "--include-packs", success=False)
        self.cli("--site", site)
        names = {p.relative_to(site).as_posix() for p in site.rglob("*") if p.is_file()}
        _, files = gallery.read_catalog()
        self.assertEqual(names, files | {*gallery.SITE_SCRIPTS, "index.html", "docs/cover.png", ".nojekyll"})
        html = (site / "index.html").read_text(encoding="utf-8")
        self.assertNotIn('rel="stylesheet"', html)
        for style in gallery.STYLES:
            self.assertIn((self.root / style).read_text(encoding="utf-8"), html)
        for name in gallery.SITE_SCRIPTS:
            version = hashlib.sha256((site / name).read_bytes()).hexdigest()[:12]
            self.assertIn(f'<script src="{name}?v={version}"></script>', html)
        app = (site / "web/app.js").read_text(encoding="utf-8")
        self.assertTrue(app.startswith("'use strict';"))
        for name in gallery.APP_SOURCES:
            self.assertNotIn(f'src="{name}', html)
            self.assertIn((self.root / name).read_text(encoding="utf-8"), app)
        (site / "stale.txt").touch()
        self.cli("--site", site, success=False)
        self.assertTrue((site / "stale.txt").is_file())

    @unittest.skipUnless(shutil.which("node"), "Node.js is needed to execute the generated scripts")
    def test_hosted_data_round_trip_including_sparse_similarity_links(self):
        core, files = gallery.read_catalog()
        cover = self.root / "docs/cover.png"
        cover.parent.mkdir()
        shutil.copyfile(self.root / core[0]["file"], cover)
        graph = {core[1]["id"]: [[core[0]["id"], 0.123456789]]}
        (self.root / gallery.VISUALS).write_text(gallery.visual_script(graph), encoding="utf-8")
        site = self.root / "site"
        gallery.build_site(core, files, site)
        result = subprocess.run(["node", "-e", """
            global.window = {};
            require('./visual-matches.js');
            require('./catalog.js');
            process.stdout.write(JSON.stringify([window.REACTIONS, window.REACTION_VISUALS]));
        """], cwd=site, capture_output=True, encoding="utf-8", check=True)
        self.assertEqual(json.loads(result.stdout), [core, graph])
        self.assertLess((site / "catalog.js").stat().st_size, (self.root / "catalog.js").stat().st_size)

    def test_bookmark_fingerprint_includes_builder_sources(self):
        core, files = gallery.read_catalog()
        for name in gallery.PY_SOURCES:
            with self.subTest(name=name):
                before = gallery.check(core, files)
                with (self.root / name).open("a", encoding="utf-8") as fp:
                    fp.write("\n# changed\n")
                self.assertNotEqual(before, gallery.check(core, files))

    def test_check_rejects_stale_titles_and_categories(self):
        core, files = gallery.read_catalog()
        path = self.root / "tags.csv"
        with path.open(encoding="utf-8", newline="") as fp:
            header, *records = csv.reader(fp)
        for column in ("title", "category"):
            with self.subTest(column=column):
                record = records[0].copy()
                record[header.index(column)] = "Stale"
                with path.open("w", encoding="utf-8", newline="") as fp:
                    csv.writer(fp).writerows([header, record, *records[1:]])
                with self.assertRaisesRegex(ValueError, column):
                    gallery.check(core, files)

    def test_direct_build_and_export_reject_injected_rows(self):
        core, files = gallery.read_catalog()
        make_packs(self.root, core[0]["id"])
        site = self.root / "site"
        modified = [dict(core[0], credit="Changed outside the catalog"), core[1]]
        with self.assertRaisesRegex(ValueError, "unmodified public catalog"):
            gallery.build_site(modified, files, site)
        extra = "transparent/unused.png"
        shutil.copyfile(self.root / self.chicken["file"], self.root / extra)
        with self.assertRaisesRegex(ValueError, "unmodified public catalog"):
            gallery.build_site(core, files | {extra}, site)
        self.assertFalse(site.exists())
        selected = gallery.public_selection(core, ["tbh"], standalone=True)
        selected[0]["file"] = self.chicken["file"]
        output = self.root / "forged.html"
        with self.assertRaises(ValueError):
            gallery.export(selected, output)
        self.assertFalse(output.exists())

    def test_site_rejects_redirected_template_and_generated_inputs(self):
        core, files = gallery.read_catalog()
        resolve = Path.resolve
        for name in ["index.html", *gallery.STYLES, gallery.VISUALS, "packs/index.js"]:
            def redirected(path):
                return self.root / "private" if path == self.root / name else resolve(path)
            with self.subTest(name=name), patch.object(Path, "resolve", redirected):
                with self.assertRaisesRegex(ValueError, "redirected gallery file"):
                    gallery.build_site(core, files, self.root / "site")

    def test_optional_downloads_are_scoped_and_keep_shared_ids(self):
        core, _ = gallery.read_catalog()
        shared = core[0]["id"]
        make_packs(self.root, shared)
        target = self.root / "selection.json"
        self.cli("--json", target)
        self.assertEqual(len(json.loads(target.read_text(encoding="utf-8"))), 2)
        self.cli("--json", target, "--collection", "tbh")
        rows = json.loads(target.read_text(encoding="utf-8"))
        self.assertEqual({r["id"] for r in rows}, {shared, "tbh-grin"})
        self.assertTrue(all(r["collection"] == "tbh" for r in rows))
        self.cli("--json", target, "--public-pack", "tbh", "--public-pack", "cheems")
        rows = json.loads(target.read_text(encoding="utf-8"))
        self.assertEqual(len(rows), 4)
        self.assertEqual(rows[0]["alsoIn"], ["tbh"])
        self.assertEqual(rows[0]["collection"], "goobers")
        self.cli("--portable", "combined.html", "--public-pack", "tbh", "--public-pack", "cheems")
        combined = (self.root / "combined.html").read_text(encoding="utf-8")
        self.assertIn("cheems-grin", combined)
        self.assertNotIn("Chkn_Test", combined)
        self.assertNotIn('<script src=', combined)
        self.cli("--json", target, "--public-pack", "chickens", success=False)
        self.cli("--json", target, "--public-pack", "tbh", "--public-pack", "tbh", success=False)
        self.cli("--portable", "mix.html", "--collection", "tbh", "--public-pack", "cheems", success=False)
        self.cli("--portable", "core.html")
        self.assertNotIn("tbh-grin", (self.root / "core.html").read_text(encoding="utf-8"))

    def test_public_site_and_local_downloads_use_only_approved_files(self):
        core, files = gallery.read_catalog()
        packs, _ = make_packs(self.root, core[0]["id"])
        cover = self.root / "docs/cover.png"
        cover.parent.mkdir()
        shutil.copyfile(self.root / core[0]["file"], cover)
        (self.root / "packs/tbh/media/unused.png").write_bytes(b"unlisted")
        site = self.root / "build/site"
        with patch.object(gallery.public_packs, "load", wraps=gallery.public_packs.load) as load:
            gallery.build_site(core, files, site)
            self.assertEqual(load.call_count, 1)
            self.assertTrue(load.call_args.kwargs["core_hashes"])
        index = (site / "packs/index.js").read_text(encoding="utf-8")
        hosted = json.loads(index.removeprefix("window.REACTION_PACKS = ").removesuffix(";"))
        for pack in hosted:
            catalog = (site / "packs" / pack["id"] / "catalog.js").read_bytes()
            self.assertEqual(pack.pop("version"), hashlib.sha256(catalog).hexdigest()[:12])
        self.assertEqual(hosted, packs)
        self.assertFalse((site / "packs/tbh/media/unused.png").exists())
        data = (site / "packs/tbh/offline.html").read_bytes()
        self.assertIn(b"tbh-grin", data)
        self.assertNotIn(b"cheems-grin", data)
        self.assertNotIn(b"Chkn_Test", data)
        self.assertNotIn(b'<script src=', data)
        with patch.object(http.server, "ThreadingHTTPServer") as listener, patch("threading.Timer"):
            gallery.serve(core, files)
        handler = listener.call_args.args[1]
        with loopback(handler) as base:
            with urlopen(base + "packs/index.js") as response:
                self.assertEqual(response.read(), (self.root / "packs/index.js").read_bytes())
            for path in ("packs/tbh/catalog.js", packs[0]["cover"], "packs/tbh/offline.html"):
                with urlopen(base + path) as response:
                    self.assertEqual(response.read(), (site / path).read_bytes())
            with self.assertRaises(HTTPError):
                urlopen(base + "packs/tbh/media/unused.png")

    def test_gif_pack_site_and_portable_embed_both_versions_without_extra_files(self):
        core, _ = gallery.read_catalog()
        _, rows = make_packs(self.root, core[0]["id"])
        row = add_gif_pair(self.root, rows)
        cover = self.root / "docs/cover.png"
        cover.parent.mkdir()
        shutil.copyfile(self.root / core[0]["file"], cover)
        (self.root / "packs/tbh/media/extra.gif").write_bytes(TWO_FRAMES)
        site = self.root / "site"
        self.cli("--site", site)
        self.assertFalse((site / "packs/tbh/media/extra.gif").exists())
        self.assertFalse((site / self.chicken["animation"]["file"]).exists())
        html = (site / "packs/tbh/offline.html").read_text(encoding="utf-8")
        serialized = html.split("<script>window.REACTIONS = ", 1)[1].split(";</script>", 1)[0]
        first = json.loads(serialized)[0]
        self.assertFalse(first["scene"])
        for asset in (first, first["original"]):
            for media, mime in [(asset, "png"), (asset["animation"], "gif")]:
                expected = (self.root / media["file"]).read_bytes()
                self.assertEqual((site / media["file"]).read_bytes(), expected)
                self.assertEqual(media["data"], f"data:image/{mime};base64," +
                                 base64.b64encode(expected).decode("ascii"))
        before = gallery.offline_index(core, set())[0]["sha256"]
        original = self.root / row["original"]["animation"]["file"]
        original.write_bytes(TWO_FRAMES)
        self.assertNotEqual(before, gallery.offline_index(core, set())[0]["sha256"])

    def test_launcher_copy_for_public_animation_versions_without_private_packs(self):
        core, files = gallery.read_catalog()
        _, rows = make_packs(self.root, core[0]["id"])
        row = add_gif_pair(self.root, rows)
        plain = rows["cheems"][0]
        plain["animation"] = {"file": "packs/cheems/media/cheems-grin.gif"}
        (self.root / plain["animation"]["file"]).write_bytes(TWO_FRAMES)
        write_catalog(self.root, "cheems", [plain])
        copied = []
        with (patch.object(gallery, "read_private", return_value=([], set())),
              patch.object(sys, "platform", "win32"),
              patch.dict(sys.modules, {"windows_clipboard": SimpleNamespace(copy_animation=copied.append)}),
              patch.object(http.server, "ThreadingHTTPServer") as listener,
              patch("threading.Timer")):
            gallery.serve(core, files)
        handler = listener.call_args.args[1]
        with loopback(handler) as base:
            with urlopen(base + "catalog.js") as response:
                data = response.read().decode()
                self.assertNotIn(row["id"], data)
                self.assertNotIn("Chkn_Test", data)
                self.assertEqual(response.headers["Cache-Control"], "no-store")
                key = data.split('window.REACTION_CLIPBOARD = "')[1].split('"')[0]
            for asset in (row, row["original"], plain):
                name = asset["animation"]["file"]
                with urlopen(base + name) as response:
                    self.assertEqual(response.headers.get_content_type(), "image/gif")
                    self.assertEqual(response.read(), (self.root / name).read_bytes())
            headers = {"Origin": base.rstrip("/"), "X-Reaction-Clipboard": key, "X-Reaction-ID": row["id"]}

            def post(**changes):
                return urlopen(Request(base + "copy-animation", headers=headers | changes, method="POST"))

            for change in [{"X-Reaction-Version": "other"},
                           {"X-Reaction-Version": "original", "X-Reaction-ID": plain["id"]},
                           {"X-Reaction-ID": self.chicken["id"]}]:
                with self.assertRaises(HTTPError) as error:
                    post(**change)
                self.assertEqual(error.exception.code, 404)
            self.assertEqual(copied, [])
            for change in [{}, {"X-Reaction-Version": "original"}, {"X-Reaction-ID": plain["id"]}]:
                with post(**change) as response:
                    self.assertEqual(response.status, 204)
            self.assertEqual(copied, [self.root / a["animation"]["file"] for a in (row, row["original"], plain)])

    def test_only_explicit_json_handoff_adds_private_emotes(self):
        target = self.root / "catalog.json"
        self.cli("--check", "--include-private")
        self.cli("--json", target, "--include-private")
        self.assertEqual(json.loads(target.read_text(encoding="utf-8"))[-1], self.chicken)
        self.cli("--json", target)
        self.assertEqual(len(json.loads(target.read_text(encoding="utf-8"))), 2)
        self.cli("--portable", "no.html", "--include-private", success=False)
        self.cli("--portable", "public.html")
        self.cli("--refresh")
        for name in ("public.html", "outputs/Reaction-Gallery.html", "catalog.js", "index.html"):
            self.assertNotIn(b"Chkn_Test", (self.root / name).read_bytes())
        self.catalog.unlink()
        self.cli("--json", target, "--include-private")
        self.assertEqual(len(json.loads(target.read_text(encoding="utf-8"))), 2)

    def test_invalid_private_references_fail_closed(self):
        for bad in ([dict(self.chicken, animation={"file": "private/discord/raw.gif"})],
                    [self.chicken, self.chicken], [dict(self.chicken, data="file:///raw")]):
            self.catalog.write_text(json.dumps(bad), encoding="utf-8")
            with self.assertRaises(ValueError):
                gallery.read_private([])
        self.cli("--check")

    def test_json_creates_directories_and_failed_writes_preserve_previous_export(self):
        target = self.root / "outputs/new-folder/name.json"
        self.cli("--json", target)
        previous = target.read_bytes()
        self.assertEqual(len(json.loads(previous)), 2)
        for binary in (False, True):
            with self.subTest(binary=binary), self.assertRaisesRegex(OSError, "interrupted"):
                with gallery.atomic_output(target, binary=binary) as fp:
                    fp.write(b"partial" if binary else "partial")
                    raise OSError("interrupted")
            self.assertEqual(target.read_bytes(), previous)
            self.assertEqual(list(target.parent.iterdir()), [target])

    def test_portable_visual_index_is_reproducible_between_processes(self):
        rows, _ = gallery.read_catalog()
        left, right = (row["id"] for row in rows)
        graph = {left: [[right, 0.7]], right: [[left, 0.7]]}
        (self.root / gallery.VISUALS).write_text(gallery.visual_script(graph), encoding="utf-8")
        target = self.root / "portable.html"
        self.cli("--portable", target, seed=0)
        previous = target.read_bytes()
        self.cli("--portable", target, seed=1)
        self.assertEqual(target.read_bytes(), previous)

    def test_neighbors_are_scoped_and_portable_search_is_self_contained(self):
        public, files = gallery.read_catalog()
        left, right = (row["id"] for row in public)
        hidden = self.chicken["id"]
        private = self.catalog.with_name("visual-matches.json")
        private.write_text(json.dumps({
            left: [[hidden, 0.95], ["missing", 1]],
            hidden: [[left, 0.95]],
        }), encoding="utf-8")
        target = self.root / "catalog.json"
        self.cli("--json", target, "--include-private")
        rows = json.loads(target.read_text(encoding="utf-8"))
        self.assertEqual(rows[0]["visual"], [[hidden, 0.95], [right, 0.7]])
        self.assertEqual(rows[-1]["visual"], [[left, 0.95]])
        self.cli("--json", target)
        self.assertEqual(json.loads(target.read_text(encoding="utf-8"))[0]["visual"], [[right, 0.7]])
        self.assertNotIn(hidden, target.read_text(encoding="utf-8"))
        self.cli("--portable", "public.html")
        html = (self.root / "public.html").read_text(encoding="utf-8")
        self.assertNotIn('<script src=', html)
        self.assertNotIn('rel="stylesheet"', html)
        for style in gallery.STYLES:
            self.assertIn((self.root / style).read_text(encoding="utf-8"), html)
        for row in public:
            for asset in gallery.versions(row):
                data = base64.b64encode((self.root / asset["file"]).read_bytes()).decode("ascii")
                self.assertIn("data:image/png;base64," + data, html)
        self.assertNotIn(hidden, html)
        self.assertIn("const ReactionSearch =", html)
        self.assertIn("window.REACTION_VISUALS =", html)
        self.cli("--collection", "goobers", "--portable", "goobers.html")
        self.assertIn("window.REACTION_VISUALS = {};", (self.root / "goobers.html").read_text(encoding="utf-8"))

    def test_launcher_copy_requires_own_origin_key_and_approved_animation(self):
        public, files = gallery.read_catalog()
        private, extra = gallery.read_private(public)
        copied = []
        handler = gallery.gallery_handler(files | extra, private, public, native_copy=copied.append)
        with loopback(handler) as base:
            with urlopen(base + "catalog.js") as response:
                self.assertEqual(response.headers["Cache-Control"], "no-store")
                key = response.read().decode().split('window.REACTION_CLIPBOARD = "')[1].split('"')[0]
            headers = {"Origin": base.rstrip("/"), "X-Reaction-Clipboard": key, "X-Reaction-ID": self.chicken["id"]}

            def post(**overrides):
                return urlopen(Request(base + "copy-animation", headers=headers | overrides, method="POST"))

            for change, code in [({"Origin": "https://elsewhere.test"}, 403),
                                 ({"X-Reaction-Clipboard": ""}, 403),
                                 ({"X-Reaction-ID": public[0]["id"]}, 404),
                                 ({"X-Reaction-ID": self.chicken["animation"]["file"]}, 404)]:
                with self.assertRaises(HTTPError) as error:
                    post(**change)
                self.assertEqual(error.exception.code, code)
            self.assertEqual(copied, [])
            with post() as response:
                self.assertEqual(response.status, 204)
            expected = self.root / self.chicken["animation"]["file"]
            self.assertEqual(copied, [expected])
            expected.write_bytes(b"not a GIF")
            with self.assertRaises(HTTPError) as error:
                post()
            self.assertEqual(error.exception.code, 503)
            self.assertEqual(copied, [expected])

    def test_local_picker_includes_only_selected_media(self):
        public, files = gallery.read_catalog()
        private, extra = gallery.read_private(public)
        (self.catalog.parent / "raw.gif").write_bytes(b"unlisted")
        handler = gallery.gallery_handler(files | extra, private, public)
        with loopback(handler) as base:
            with urlopen(base + "catalog.js") as response:
                self.assertIn(b"Chkn_Test", response.read())
                self.assertEqual(response.headers["Cross-Origin-Resource-Policy"], "same-origin")
            for name in (*gallery.SCRIPTS, gallery.VISUALS):
                with urlopen(base + name) as response:
                    self.assertEqual(response.headers.get_content_type(), "text/javascript")
            with urlopen(base + gallery.STYLE) as response:
                self.assertEqual(response.headers.get_content_type(), "text/css")
                self.assertEqual(response.read(), (self.root / gallery.STYLE).read_bytes())
            for name in (self.chicken["file"], self.chicken["animation"]["file"]):
                with urlopen(base + name) as response:
                    self.assertEqual(response.read(), (self.root / name).read_bytes())
            for name in ("private/discord/catalog.json", "private/discord/raw.gif"):
                with self.assertRaises(HTTPError) as error:
                    urlopen(base + name)
                self.assertEqual(error.exception.code, 404)


if __name__ == "__main__":
    unittest.main()
