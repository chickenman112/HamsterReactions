# Gallery guide

## Find a reaction

On Windows, double-click **Open gallery.cmd**. The launcher uses Python 3.10+ with no additional packages, opens your browser and serves the collection on this computer only. Keep the window open while browsing and press Ctrl+C to stop. On other platforms, run `python3 gallery.py`.

You can also open **index.html** directly to browse or download. Browsers can restrict clipboard access to neighboring files. For one-click copying use the launcher or the single-file gallery described below.

- Press **/** to search. Try `sad`, `frown`, `single tear`, `ugly cry`, `sad sunglasses`, `no thoughts`, `thumbs up`, `forest fire` or an emoji like 😭. Terms combine to narrow the results.
- Exact titles come first, followed by your exact aliases, tags and partial matches. Try `ok` in **All together**. When two results match equally well, the one you copy, download or drag more often comes first the next time the grid refreshes.
- Open **… → Personal aliases** to give a reaction a phrase like `me after finals`. Press **Enter** or **Add**. Click its **×** to remove it. Aliases and use counts stay in this browser for the current gallery address. Use **My library → Save for iPhone** to export aliases for the default collections and enabled public packs.
- **Similar reactions** shows up to six choices across collections, based on appearance and mood. Select one to preview it and use **Back to original** to return. If the gallery has animations, **Any motion** lets you narrow the grid and suggestions to **Still** or **Animated**.
- Click an image to copy it as a PNG. Paste into chat with **Ctrl+V**. You can also drag the image or press **Enter** in search to copy the first result.
- Use **…** for a larger view, clickable tags, the source or supplied-image credit and a download. Toggle **Dark preview** to inspect an edge before copying.
- Switch between **Transparent** and **Original** from the gallery or the preview. The choice follows you through search, copy, drag and download. A star saves the reaction for both versions. Favorites and display preferences stay in this browser on this device, scoped to the local file or server address.

**Examples** shows the 228 selections from the two reference sheets. Search `sheet one` for the first 32 drawings or `sheet two` for the next 196. You can add other terms, such as `sheet one cat` or `sheet two sad`. Try `crying thumbs up`, `sparkly eyes`, `heart hands`, `smug cat` and `middle finger`. Each reaction has one primary category and multiple overlapping tags.

## Optional public packs

Use **My library → Public packs** or **Change collection → Browse public packs**. The default gallery loads only a small list of available packs. Opening My library loads their covers. A pack's catalog loads when you preview or enable it.

- **Preview** opens the pack without adding it to All together. Append `#tbh` or `#cheems` to the gallery address to share that view. For a specific search, try `#tbh?q=headphones` or `#cheems?q=bonk`.
- **Add** remembers your choice for this browser and gallery address. **Remove** hides the pack and keeps its saved preferences. A shared drawing retains one ID, so starring it in TBH also stars it in Goobers.
- **Offline gallery** on each pack card downloads a self-contained HTML file for just that pack. Use the site or **Open gallery.cmd** for this link. When opening a checkout directly as `index.html`, use the build commands below instead.

The standard offline downloads stay at 1,696 reactions. Each pack works as a standalone gallery. To combine downloads, open the main offline HTML, choose **My library → Add a public pack**, then select the pack's HTML file. The picker reads the image catalog, checks its SHA-256 digest against this build and stores only the new reactions in the browser. It never runs scripts from the selected file. Choose files from the same release. If you move to another browser or clear its site data, add the files again.

Pack IDs are `tbh`, `cheems`, `flork`, `boykisser`, `jacks`, `panda` and `glossy`. Try `#jacks?q=feels+guy`, `#panda?q=早上好` or `#glossy?q=sobbing`. The Jack Pack and Glossy 3D Yellow Emojis favor different expressions over variations of the same pose. Goobers keeps its crossover drawings as bonuses.

Run the following commands from the checkout for custom downloads.

```powershell
python gallery.py --collection tbh --portable outputs/TBH-Creature.html
python gallery.py --collection cheems --portable outputs/Cheems.html
python gallery.py --public-pack tbh --public-pack cheems --portable outputs/Reaction-Gallery-Packs-cheems+tbh.html
python iphone_pack.py --collection tbh
python iphone_pack.py --public-pack tbh --public-pack cheems
```

Use `--collection` for one pack by itself. The phone example creates `outputs/iPhone-Reactions-Only-tbh.zip`. Repeat `--public-pack` to add packs to the default pair. The two-addition example creates `outputs/iPhone-Reactions-Packs-cheems+tbh.zip`. To transfer favorites to iPhone, choose a picker containing the same drawings.

## Portable galleries

Bookmark **`outputs/Reaction-Gallery.html`** in your browser. This standalone file includes the default Goober and Hamster artwork and works offline without the launcher. Keep its path stable so the bookmark and browser-local favorites keep working. Reload an open tab after an update.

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

## Maintaining search

Try searching for **Twilight Sparkle** to find *Lavender pony* and *Sparkle pony*, or **Aqua Teen Hunger Force** to find *French fries*, *Little juice box* and *Chicken nugget*. Character and series tags keep the original titles intact. Shared Goobers are searchable by character even without the corresponding pack.

Open [the visual review](review.html) in a local checkout to see the evidence for selected tags and the remaining possible matches. Filter by category or confidence and select **Save filtered CSV** to export a list. Search uses the catalog tags, so adding a review note alone leaves search results unchanged.

The website, downloadable gallery and phone pack use [reaction-search.js](../reaction-search.js). When you add your own collection, the [importer](import.md) supplies its name and search data. No gallery code changes are needed.

After changing built-in art, run `python visual_matches.py` with Pillow installed to refresh [visual-matches.js](../visual-matches.js). Matching uses PNG silhouettes, edges and colors. Search also uses shared tags and moods. The gallery needs no image-processing dependencies at runtime.

## Build and test

The gallery uses plain HTML, CSS and JavaScript in [index.html](../index.html) and [web/](../web/). Run these commands from the repository root with Python 3.10+ and Pillow installed. The [public pack registry](../packs/index.js) is separate from private folder and browser imports.

```sh
python -m unittest
python gallery.py --site work/site
python gallery.py --refresh
python iphone_pack.py
```

For GitHub Pages or another static host, the intended site is the contents of `work/site`, including `.nojekyll`. The builder checks the catalogs, copies only listed assets and creates each pack's `offline.html`. Choose a new destination each time so files from earlier builds cannot slip in.

The default release attachments are `outputs/Reaction-Gallery.html` and `outputs/iPhone-Reactions.zip`. Keep personal and private exports local. Never upload a whole checkout or output directory.

### Browser tests

Use Node.js and npm to run the [tests](../tests/) in disposable Chromium and WebKit profiles. The first two commands install the pinned test tools and their browsers.

```sh
npm ci
npx playwright install chromium webkit
npm test
npm run test:public -- work/site
npm run test:gallery -- outputs/Reaction-Gallery.html
python -m zipfile -e outputs/iPhone-Reactions.zip work/iphone-check
npm run test:iphone -- work/iphone-check
```

The phone check runs the extracted picker in WebKit with simulated Scriptable and notebook actions. Check Back Tap, clipboard behavior and motion in a destination app on a real iPhone.

## Optional private integration

The local launcher can also read a reviewed Discord catalog from `private/discord/`. The `--include-private` flag is separate from `--include-packs`. Use it only for local checks, private JSON handoffs, private similarity data or the private iPhone build. Keep all personal files out of the repository and public downloads.

If you maintain an adjacent ChickenNotion checkout, run `node scripts/sync-reaction-search.mjs` there after changing the shared search module. Use `--check` to compare it or `npm run update:reactions` to refresh the notebook’s media. These steps are optional for the standalone gallery.
