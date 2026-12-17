"""Prepare visual neighbors offline with Pillow. Runtime searches need no images.

Run py -3.12 -B visual_matches.py after changing the gallery. Add --include-private
to also refresh the separate, local-only Discord matches.
"""

import argparse
import heapq
import json

from PIL import Image, ImageChops, ImageOps

import gallery


LIMIT = 12
# Store intensity as the number of set bits. For two aligned bytes the number
# of bits they share is then the smaller intensity, with no Python pixel loop.
LEVELS = [(1 << ((value + 16) // 32)) - 1 for value in range(256)]


def descriptor(row):
    with Image.open(gallery.ROOT / row["file"]) as source:
        art = source.convert("RGBA")
    # Trim transparent margins, keep aspect ratio and retain opaque scenes.
    art = ImageOps.pad(art.crop(art.getbbox()), (64, 64), method=Image.Resampling.BILINEAR)
    alpha = art.getchannel("A")
    paper = Image.new("RGB", art.size, "white")
    paper.paste(art, mask=alpha)
    light = paper.convert("L")
    parts = [alpha.resize((8, 8)), ImageOps.invert(light).resize((24, 24))]

    # Directional edges pick up changes in expressions on a common silhouette.
    # Opposing colors retain accents such as pink cheeks or blue tears.
    def contrast(a, b):
        return ImageChops.subtract(a, b, scale=1 / 3)

    for dx, dy in ((1, 0), (0, 1)):
        small = light.resize((16 + dx, 16 + dy))
        first = small.crop((0, 0, 16, 16))
        second = small.crop((dx, dy, 16 + dx, 16 + dy))
        parts.extend((contrast(first, second), contrast(second, first)))
    colors = paper.resize((8, 8)).split()
    parts.extend(contrast(a, b) for a in colors for b in colors if a is not b)

    bits = int.from_bytes(b"".join(part.point(LEVELS).tobytes() for part in parts), "little")
    return bits, bits.bit_count()


def nearest(key, features):
    """Sørensen–Dice overlap of the quantized feature maps. Ties follow catalog order."""
    bits, size = features[key]
    candidates = (
        (other, 2 * (bits & mask).bit_count() / (size + length) if size + length else 1.0)
        for other, (mask, length) in features.items() if other != key
    )
    best = heapq.nlargest(LIMIT, candidates, key=lambda pair: pair[1])
    return [[other, round(score, 3)] for other, score in best]


def write(path, neighbors, *, script=False):
    # One row per line makes catalog updates easy to review.
    entries = (json.dumps(key) + ":" + json.dumps(value, separators=(",", ":"))
               for key, value in neighbors.items())
    data = "{\n" + ",\n".join(entries) + "\n}"
    if script:
        data = "window.REACTION_VISUALS = " + data + ";"
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(data + "\n", encoding="utf-8", newline="\n")
    tmp.replace(path)
    print(f"Saved {len(neighbors)} neighbor lists to {path.relative_to(gallery.ROOT)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--include-private", action="store_true")
    args = parser.parse_args()
    public, _ = gallery.read_catalog()
    features = {row["id"]: descriptor(row) for row in public}
    public_matches = {key: nearest(key, features) for key in features}
    write(gallery.ROOT / "visual-matches.js", public_matches, script=True)

    if args.include_private:
        private, _ = gallery.read_private(public)
        if not private:
            return
        extra = {row["id"]: descriptor(row) for row in private}
        combined = features | extra
        matches = {key: nearest(key, combined) for key in extra}
        # Only store public-to-private links which make the combined top 12.
        for key, known in public_matches.items():
            candidates = nearest(key, {key: features[key], **extra})
            best = sorted(known + candidates, key=lambda pair: -pair[1])[:LIMIT]
            additions = [pair for pair in best if pair[0] in extra]
            if additions:
                matches[key] = additions
        write(gallery.ROOT / "private/discord/visual-matches.json", matches)


if __name__ == "__main__":
    main()
