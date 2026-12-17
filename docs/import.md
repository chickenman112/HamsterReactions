# Add a reaction collection

## In the browser

Choose **+ My library**, type a name and select your images. **Add collection** opens them in the gallery. Use the title menu to switch collections, or **All together** to search across them.

The browser accepts PNG, JPEG, GIF and WebP. Pick up to 500 images at a time, up to 16 MiB each and 128 MiB in total. Images stay in this browser’s site storage. Removing a collection from **My library** clears its browser copy, favorites, nicknames and recent picks. Keep your originals.

## From a folder or ZIP

Use this method for a sticker pack, a folder of memes, or Discord emotes you’ve already downloaded. The importer reads local files and needs no service credentials. Start in a checkout of this repository with Python 3.10+.

```sh
python -m pip install Pillow
python import_pack.py "Sleepy Cats.zip" --name "Sleepy Cats" --dry-run
python import_pack.py "Sleepy Cats.zip" --name "Sleepy Cats"
python gallery.py
```

For a folder, replace `"Sleepy Cats.zip"` with its path. Reopen the launcher after importing. The title menu lists the new collection. The same display name will usually generate the same folder name. Use `--id sleepy-cats-2` for a different pack. An existing collection is never overwritten.

The importer scans subfolders for PNG, JPEG, GIF, WebP and BMP files. Animated GIFs and WebPs keep their original bytes alongside a still PNG. Convert animated PNGs to GIF or WebP first. The limits are 2,000 images, 32 MiB per input file, 512 MiB of input and 1 GiB of output.

### Optional labels

Filenames and folder names supply searchable words. Discord-style names such as `sleepyCat__123456789.png` keep the emote name searchable. To customize labels, add a UTF-8 `metadata.csv` at the top of the folder or ZIP. Use paths relative to that root with forward slashes. Only `file` is required. Separate tags with a vertical bar.

```csv
file,title,category,tags
nap.png,Five more minutes,Tired,snooze|morning
wave/hello.gif,Hello there,Replies,hi|wave
```

### Local data and iPhone packs

Imported files live under the Git-ignored `private/packs/<id>/`. Only the local launcher loads them automatically. Browser imports use separate device storage. The following commands check local collections, export one collection’s metadata, and build a phone ZIP with installed packs.

```sh
python gallery.py --check --include-packs
python gallery.py --json outputs/sleepy-cats.json --collection sleepy-cats --include-packs
python iphone_pack.py --include-packs
```

Keep the exported JSON and `outputs/iPhone-Reactions-Custom.zip` private. Original image files can retain embedded metadata. Follow the [phone setup](../iphone/Setup.txt) with the custom ZIP.

The optional local Discord catalog has its own flag, `--include-private`. Using it alone creates `iPhone-Reactions-Private.zip`. Combining it with `--include-packs` creates `iPhone-Reactions-Custom-Private.zip`. The default phone pack, standalone HTML and static site contain only the two built-in public collections.
