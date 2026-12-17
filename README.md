# Goofy Goobers & Hamster Reactions

An offline picker for 1,696 reactions. Goofy Goobers opens first. Use the arrow beside the title to choose **Hamsters** or **All together**. Your favorites span both collections.

**[Download the standalone gallery](https://github.com/chickenman112/HamsterReactions/releases/latest/download/Reaction-Gallery.html)** from the [latest release](https://github.com/chickenman112/HamsterReactions/releases/latest). Save the HTML file and open it in a browser. All images are included. No installation is needed.

![Hug me](transparent/goobers/love/goober-hug-me.png) ![Heart paws](transparent/goobers/love/goober-heart-paws.png) ![Tiny fury](transparent/goobers/mad/goober-tiny-fury.png)

## Find a reaction

On Windows, double-click **Open gallery.cmd**. The launcher uses Python 3.10+ with no additional packages, opens your browser and serves the collection on this computer only. Keep the window open while browsing and press Ctrl+C to stop. On other platforms, run `python3 gallery.py`.

You can also open **index.html** directly to browse or download. Browsers can restrict clipboard access to neighboring files. For one-click copying use the launcher or the single-file gallery described below.

- Press **/** to search. Try `sad`, `frown`, `single tear`, `ugly cry`, `sad sunglasses`, `no thoughts`, `thumbs up`, `forest fire` or an emoji like 😭. Terms combine to narrow the results.
- Click an image to copy it as a PNG. Paste into chat with **Ctrl+V**. You can also drag the image or press **Enter** in search to copy the first result.
- Use **…** for a larger view, clickable tags, the source or supplied-image credit and a download. Toggle **Dark preview** to inspect an edge before copying.
- Switch between **Transparent** and **Original** from the gallery or the preview. The choice follows you through search, copy, drag and download. A star saves the reaction for both versions. Favorites and display preferences stay in this browser on this device, scoped to the local file or server address.

**Examples** shows the 228 selections from the two reference sheets. Search `sheet one` for the first 32 drawings or `sheet two` for the next 196. You can add other terms, such as `sheet one cat` or `sheet two sad`. Try `crying thumbs up`, `sparkly eyes`, `heart hands`, `smug cat` and `middle finger`. Each reaction has one primary category and multiple overlapping tags.

## Files and versions

| Collection | Reactions | Transparent + original pairs | Full scenes | Original only |
| --- | ---: | ---: | ---: | ---: |
| Goofy Goobers | 1,003 | 591 | 284 | 128 |
| Hamsters | 693 | 616 | 77 | 0 |
| Total | 1,696 | 1,207 | 361 | 128 |

Each pair has a PNG in `transparent/` and its opaque counterpart in `originals/`. Both modes use the same PNG in `scenes/` for a full scene or an original-only drawing. Goobers live under `goobers/` in each of those three folders. Existing hamster paths and IDs are unchanged.

- Search `cutout` for reactions with two versions. **Original** shows the image before local background removal. It may be cropped or come from an existing sticker. Pre-existing transparency is shown over white. Switch back to Original if a fine line or white area looks wrong.
- Search `full scene` for settings, captions and additional artwork that help tell the joke.
- Search `original only` for drawings kept intact because cutting them out could lose fine details or leave open outlines.
- `tags.csv` includes titles, tags, both paths, series, source links and credits. `catalog.js` holds the gallery data and image dimensions. Rows without a collection field are hamsters. A true `scene` flag means there is a single shared PNG. The `preserve` field identifies original-only drawings.

## Goofy Goobers

The four supplied images and 28 individual drawings from the supplied collage come first. The next 196 tiles follow the order of the second reference sheet. Some variants use similar poses with different crops, captions or edits. The artwork comes from many sources. “Goofy Goobers” describes the collection.

The 971 additional reactions include 576 from [Telegram packs on fStik](https://fstik.app/stickerSet/Beliuchell_by_fStikBot), 250 from [SigStick packs](https://www.sigstick.com/pack/x2qyotQchwCAAhAULOr2-korean-twitter-artist-agony), and 145 from [Tenor](https://tenor.com/view/21-gif-3037253593574130423). Details link to the source pack or post where available. The listing identifies where a file came from and may be a repost. The collection covers selected static reactions and is open to further additions.

## Hamsters

The original hamster artwork is by [art by alma (@almarts27)](https://www.instagram.com/almarts27/). Visit [Alma’s shop](https://almaslittlehamster.org/) for the artist’s own stickers and keychains.

![Heart eyes](transparent/love/heart-eyes.png) ![The eyebrow](transparent/confused/the-eyebrow.png) ![Little frown](transparent/sad/little-frown.png)

The hamster collection was assembled on December 16, 2026. It includes the first [five drawings](https://www.instagram.com/p/C0j4nQ-rx4e/) and [second batch](https://www.instagram.com/p/C1C2y6uxiPS/).

- 391 images came directly from [Instagram](https://www.instagram.com/almarts27/) or [TikTok](https://www.tiktok.com/@almarts27) posts and covers by @almarts27.
- 302 came from community sources including [Telegram sticker collections](https://fstik.app/stickerSet/funnyhamsterbyalmarts27_by_fStikBot), [SigStick](https://www.sigstick.com/pack/04P30OY3qE9FYYzMx07b-hamster-doodle-almarts27) and [Tenor](https://tenor.com/search/almarts27-stickers). These may include reposts or fan edits. The source field identifies where the asset was obtained. It does not establish who made a community edit.
- 546 distinct Instagram grid links were found against 547 posts shown on the profile. Five unavailable embeds were checked using their covers. The review focused on static hamster artwork, including selected reel covers. It excludes unrelated drawings, product listings, most repeated crops and video frames. New, unavailable and unindexed variants may be missing.

Titles and tags were added for search. Artwork remains with its creators. Keep the credits with the files.

## Portable galleries

Bookmark **`outputs/Reaction-Gallery.html`** in your browser. This standalone file includes every PNG and works offline without the launcher. Keep its path stable so the bookmark and browser-local favorites keep working. Reload an open tab after an update.

Run `python gallery.py --install-hooks` once per checkout to create the file and enable automatic refreshes after Git commits, merges, checkouts and history rewrites. A pull that updates the checkout uses these same hooks. The installer checks for conflicting hooks and leaves custom hooks alone. The hooks live in the local Git directory. Generated files in `outputs/` stay out of Git.

For edits made before committing, open **Open gallery.cmd** or run `python gallery.py --refresh`. The launcher also starts the local server. Opening the bookmarked HTML alone reads the last saved export. If validation fails or an export is interrupted, the previous HTML remains available. The small `.stamp` file helps skip unchanged exports and is unnecessary for browsing.

The combined export is about 312 MiB. For a separate copy, give `--portable` another filename. Smaller exports include a single collection. You can use the same collection filter with `--json`.

```powershell
python gallery.py --refresh
python gallery.py --collection goobers --portable outputs/Goofy-Goobers.html
python gallery.py --collection hamsters --portable outputs/Hamster-Reactions.html
```

Check the files and export the records as plain JSON with the following commands.

```powershell
python gallery.py --check
python gallery.py --json catalog.json
```
