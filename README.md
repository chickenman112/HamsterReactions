# Hamster Reactions

A private, offline picker for **693 hamster reactions**. The original hamster artwork is by [art by alma (@almarts27)](https://www.instagram.com/almarts27/). Visit [Alma’s shop](https://almaslittlehamster.org/) for the artist’s own stickers and keychains.

![Heart eyes](transparent/love/heart-eyes.png) ![The eyebrow](transparent/confused/the-eyebrow.png) ![Little frown](transparent/sad/little-frown.png)

## Find a reaction

On Windows, double-click **Open gallery.cmd**. The launcher uses Python 3.10+ with no additional packages, opens your browser and serves the collection on this computer only. Keep the window open while browsing and press Ctrl+C to stop. On other platforms, run `python3 gallery.py`.

You can also open **index.html** directly to browse or download. Browsers can restrict clipboard access to neighboring files. For one-click copying use the launcher or the single-file gallery described below.

- Press **/** to search. Try `sad`, `frown`, `single tear`, `ugly cry`, `sad sunglasses`, `no thoughts`, `thumbs up`, `forest fire` or an emoji like 😭. Terms combine to narrow the results.
- Click an image to copy it as a PNG. Paste into chat with **Ctrl+V**. You can also drag the image or press **Enter** in search to copy the first result.
- Use **…** for a larger view, clickable tags, the source link and a download. Toggle **Dark preview** to inspect an edge before copying.
- Switch between **Transparent** and **Original** from the gallery or the preview. The choice follows you through search, copy, drag and download. A star saves the reaction for both versions. Favorites and display preferences stay in this browser on this device, scoped to the local file or server address.

## Files

| Location | Contents |
| --- | --- |
| `transparent/` | 616 cutouts with an alpha channel |
| `originals/` | 616 matching source images rendered as opaque PNGs |
| `scenes/` | 77 reactions where the setting, added graphics or text help tell the joke. Both modes use the same file. |
| `tags.csv` | Searchable table with names, tags, paths and source links |
| `catalog.js` | Machine-readable gallery records, including pixel dimensions, variant paths and provenance |

Each reaction has one primary folder and multiple tags. Category filters overlap, so their counts do not add up to 693. Search `scene` to see full backgrounds or `cutout` to see all pairs.

**Original** keeps the source appearance before local background removal. Some sources are themselves stickers or edits. Empty margins and video letterboxing may be cropped, and any existing transparency is presented over white. Cutouts retain the white interiors of the drawings. Open contours, fine strokes and image compression can leave imperfect edges. Switch to Original when a cutout loses a detail.

## Coverage and credit

The collection was assembled on December 16, 2026. It includes the first [five drawings](https://www.instagram.com/p/C0j4nQ-rx4e/) and [second batch](https://www.instagram.com/p/C1C2y6uxiPS/).

- 391 images came directly from [Instagram](https://www.instagram.com/almarts27/) or [TikTok](https://www.tiktok.com/@almarts27) posts and covers by @almarts27.
- 302 came from community sources including [Telegram sticker collections](https://fstik.app/stickerSet/funnyhamsterbyalmarts27_by_fStikBot), [SigStick](https://www.sigstick.com/pack/04P30OY3qE9FYYzMx07b-hamster-doodle-almarts27) and [Tenor](https://tenor.com/search/almarts27-stickers). These may include reposts or fan edits. The source field identifies where the asset was obtained. It does not establish who made a community edit.
- 546 distinct Instagram grid links were found against 547 posts shown on the profile. Five unavailable embeds were checked using their covers. The review focused on static hamster artwork, including selected reel covers. It excludes unrelated drawings, product listings, most repeated crops and video frames. New, unavailable and unindexed variants may be missing.

Names and tags are search aids added for this collection. Artwork remains with its creators. Keep attribution with the collection.

## Use without a server

Build a portable file with both PNG versions embedded. It can be opened directly and takes about 153 MiB.

```powershell
python gallery.py --portable Hamster-Reactions.html
```

To validate the collection or export plain JSON, run either command.

```powershell
python gallery.py --check
python gallery.py --json catalog.json
```
