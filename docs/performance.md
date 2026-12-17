# Gallery performance

The comparison uses the public builds from `89e1d6d` and this revision. Both display the same 1,696 reactions. The first screen of the default collection contains 24 of its 693 hamsters at the tested window size.

## Browser measurements

Local Chromium 159.0.8154.6 with Playwright 1.65.2, Windows, 1280 × 800 pixels and an emulated connection with 40 ms latency and 20 Mbps download bandwidth. Each time below is the median in milliseconds followed by the range across five runs per build. The browser checks ran separately from profiling.

| Test | Baseline, ms | Optimized, ms |
| --- | ---: | ---: |
| Hamsters grid ready | 508.5 (482.5–550.0) | 332.7 (318.5–349.6) |
| Hamsters visible PNGs decoded | 1,823.5 (1,743.8–1,847.0) | 1,517.7 (1,400.1–1,580.6) |
| Switch from Hamsters to All together | 442.0 (433.0–528.8) | 115.3 (112.6–132.3) |
| All together grid ready | 700.6 (694.1–717.3) | 358.9 (355.2–384.7) |
| All together visible PNGs decoded | 1,668.5 (1,635.2–1,703.3) | 1,382.3 (1,375.3–1,398.8) |
| Type `h` in All together, 1,406 matches | 239.5 (233.4–378.2) | 58.9 (48.3–60.8) |
| Replace it with `happy`, 453 matches | 106.5 (98.3–162.9) | 49.8 (38.2–52.5) |
| Add a trailing space, same matches | 87.1 (84.1–129.5) | 33.1 (32.0–34.1) |
| Replace it with `heart eyes`, 43 matches | 33.1 (32.3–50.6) | 34.1 (32.6–35.6) |
| Clear search, 1,696 matches | 266.3 (243.5–358.9) | 66.3 (55.6–66.7) |
| Switch back to Hamsters | 274.0 (270.6–389.9) | 76.8 (74.8–78.1) |

There were zero recorded page or network errors across 20 measured loads. The narrow `heart eyes` query showed no measurable improvement. Its timing was close to the two animation frames used to observe an update.

| Cold start | Baseline | Optimized | Reduction |
| --- | ---: | ---: | ---: |
| Hamsters | 6,955,451 bytes, 87 requests | 3,273,512 bytes, 37 requests | 52.9% fewer bytes |
| All together | 6,254,204 bytes, 88 requests | 2,772,508 bytes, 38 requests | 55.7% fewer bytes |

The default view's 24 PNGs total 2,364,965 bytes. At 2,500,000 bytes per second they take at least **946 ms** to transfer into an empty cache, even with zero latency, no scripts and instantaneous decoding. That rules out a 100× improvement for loading the same files under these conditions. A different shuffle, screen size, connection or cache will change this bound. The benchmark does not predict production hosting latency.

The decoded catalogs and all 20,352 similarity links matched. All 3,720 PNG, GIF and WebP paths and SHA-256 hashes matched across builds. A separate desktop Chromium check of the combined gallery counted 64,072 DOM nodes in the baseline and 26,429 in the optimized version, both after garbage collection. Desktop and phone grid sizes matched in Chromium and WebKit. WebKit screenshots matched pixel for pixel. Chromium showed small rendering differences at the same tile dimensions.

## What changed

| Priority | Cost | Change and regression check |
| --- | --- | --- |
| 1 | Image transfer | [Load artwork close to the viewport](../web/gallery.js) with 180 px of advance loading. Verify that scrolling to a previously unseen reaction loads the selected original and preserves the full PNG for dragging and copying. |
| 2 | Layout and painting | [Skip offscreen rendering](../web/gallery.css) where supported. [Check that row height stays fixed](../tests/test_grid.mjs) when icons appear, including in WebKit. |
| 3 | DOM size | [Defer decorative SVGs](../index.html) and share event handlers. Keep every button and title in document order for text search, screen readers and keyboard navigation. |
| 4 | DOM updates | [Keep identical results mounted](../web/gallery.js). Check for zero grid replacements when a search changes only in case or trailing spaces. |
| 5 | Network round trips | [Bundle the app](../gallery.py) and inline CSS once. Validate the five hosted scripts against their content hashes, including changes to optional pack catalogs. |
| 6 | Data size | [Compact the catalog and encode repeated neighbor IDs once](../gallery.py). Compare the decoded rows, IDs and scores, including sparse graphs. |
| 7 | Search indexing | [Normalize repeated labels once per index](../reaction-search.js). [Exercise ranking, aliases and edits in other tabs](../tests/test_search.mjs). Category previews [follow the same shuffle order](../tests/test_category_preview.mjs) as the opened grid. |
| 8 | Build I/O | [Validate pack media once per site build](../tests/test_gallery.py). Keep direct export validation and private data isolation in place. |

Download size, rendering time and build time have different limits. Deferring offscreen artwork helps the first visit. It leaves the original images available for later scrolling. The complete site still includes all the artwork and offline downloads. Its size went from 676,850,752 to 676,199,606 bytes, with 20 fewer files.

## Repeat the comparison

Use the same machine and pinned Playwright installation for both builds. Create each public tree with `python gallery.py --site <new-folder>` from the corresponding source revision. Keep the folders separate. Supply their paths in baseline, candidate order.

```powershell
node tests/benchmark_gallery.mjs work/before work/after | Out-File -Encoding utf8 work/comparison.json
```

[The benchmark](../tests/benchmark_gallery.mjs) serves the two trees on loopback over HTTP/1.1. It uses gzip for HTML and scripts, fresh browser contexts and a fixed shuffle seed of 73. It warms the server cache once per build per view, then alternates the builds five times per view. It rejects mismatched visible artwork, titles, counts and first results, failed requests, HTTP errors and page exceptions. Set `PROFILE_GALLERY=1` for a separate diagnostic run with Chromium performance counters.

The grid time runs from navigation start until a frame with measurable tiles. The image time includes decoding every visible PNG and waiting for the next frame. Startup bytes are encoded response bodies through network idle, excluding headers. Interaction timings start with a synthetic input or a collection hash change and allow a frame to paint the updated grid. They exclude any outstanding image downloads and the rest of the transition animation.
