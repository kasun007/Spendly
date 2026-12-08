"""Cut the Spendly logo out of its white background and render every app asset from it.

Usage (needs Pillow and NumPy):
    python3 scripts/make-brand-assets.py docs/brand/spendly-logo-source.png /tmp/spendly-brand
Then copy the output into the repo:
    out/brand/*                 -> docs/brand/
    out/desktop/public/*        -> desktop/public/
    out/mobile/assets/*         -> mobile/assets/
    out/desktop/app-icon.png    -> run `npx tauri icon <path>` in desktop/ (delete the android/ and ios/ folders it adds)
The crop boxes below match the 1536x1024 source artwork.
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
rgb = np.asarray(Image.open(src).convert("RGB")).astype(np.float64)
H, W, _ = rgb.shape
BG = 254.0
NAVY = np.array([13, 40, 80], dtype=np.float64)
PAPER = np.array([243, 246, 252], dtype=np.float64)

# ---- Mark (wallet): flood-fill the neutral near-white background from the crop border.
mx0, my0, mx1, my1 = 72, 245, 512, 668
m = rgb[my0:my1, mx0:mx1]
r, g, b = m[..., 0], m[..., 1], m[..., 2]
cand = (m.min(axis=2) >= 250) & ((b - r) <= 1.5)
bg = np.zeros_like(cand)
bg[0, :] = cand[0, :]; bg[-1, :] = cand[-1, :]; bg[:, 0] = cand[:, 0]; bg[:, -1] = cand[:, -1]
while True:
    grown = bg.copy()
    grown[1:, :] |= bg[:-1, :]; grown[:-1, :] |= bg[1:, :]; grown[:, 1:] |= bg[:, :-1]; grown[:, :-1] |= bg[:, 1:]
    grown &= cand
    if (grown == bg).all():
        break
    bg = grown
# Ring of edge pixels next to the background gets soft alpha.
ring = bg.copy()
for _ in range(3):
    n = ring.copy()
    n[1:, :] |= ring[:-1, :]; n[:-1, :] |= ring[1:, :]; n[:, 1:] |= ring[:, :-1]; n[:, :-1] |= ring[:, 1:]
    ring = n
ring &= ~bg
L = m.mean(axis=2)
c2a = np.clip((255 - m).max(axis=2) / 255.0, 0, 1)                 # colour-to-alpha against white
paper_a = np.clip((BG - L) / (BG - PAPER.mean()), 0, 1)
alpha = np.ones(L.shape); alpha[bg] = 0
color = m.copy()
use_paper = ring & (L >= 228) & (paper_a > c2a)
use_c2a = ring & ~use_paper
alpha[use_paper] = paper_a[use_paper]; color[use_paper] = PAPER
a = np.maximum(c2a, 1e-3)[..., None]
unmixed = np.clip((m - 255 * (1 - a)) / a, 0, 255)
alpha[use_c2a] = c2a[use_c2a]; color[use_c2a] = unmixed[use_c2a]
mark = np.dstack([color, alpha * 255]).astype(np.uint8)
mark_img = Image.fromarray(mark)
mark_img = mark_img.crop(mark_img.getbbox())

# ---- Wordmark: alpha from darkness, so it can be recoloured for dark mode.
wx0, wy0, wx1, wy1 = 520, 350, 1440, 625
w = rgb[wy0:wy1, wx0:wx1]
wa = np.clip((BG - w.mean(axis=2)) / (BG - NAVY.mean()), 0, 1)
def wordmark(col):
    arr = np.dstack([np.broadcast_to(np.array(col, dtype=np.float64), w.shape), wa * 255]).astype(np.uint8)
    im = Image.fromarray(arr)
    return im.crop(im.getbbox())
word_light, word_dark = wordmark(NAVY), wordmark((238, 242, 250))

def lockup(word):
    """Mark + wordmark side by side, as in the original artwork."""
    gap = int(mark_img.height * 0.12)
    scale = mark_img.height * 0.62 / word.height
    wd = word.resize((round(word.width * scale), round(word.height * scale)), Image.LANCZOS)
    canvas = Image.new("RGBA", (mark_img.width + gap + wd.width, mark_img.height), (0, 0, 0, 0))
    canvas.alpha_composite(mark_img, (0, 0))
    canvas.alpha_composite(wd, (mark_img.width + gap, round(mark_img.height * 0.53 - wd.height / 2)))
    return canvas

def fit(img, size, frac, bg=(0, 0, 0, 0), radius=0):
    """Centre `img` on a size×size canvas, scaled so its longer side is `frac` of the canvas."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    if bg[3]:
        ImageDraw.Draw(canvas).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=bg)
    s = size * frac / max(img.size)
    im = img.resize((round(img.width * s), round(img.height * s)), Image.LANCZOS)
    canvas.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
    return canvas

def silhouette(img, col=(255, 255, 255)):
    """One-colour version for Android themed icons: light parts (bars, receipt, clasp) become holes."""
    arr = np.asarray(img).astype(np.float64)
    light = np.clip((arr[..., :3].mean(axis=2) - 150) / 60, 0, 1)
    out_arr = np.zeros_like(arr); out_arr[..., :3] = col
    out_arr[..., 3] = arr[..., 3] * (1 - light)
    return Image.fromarray(out_arr.astype(np.uint8))

def save(img, name, height=None):
    if height:
        img = img.resize((round(img.width * height / img.height), height), Image.LANCZOS)
    p = out / name; p.parent.mkdir(parents=True, exist_ok=True); img.save(p, optimize=True)
    print(f"{name:42} {img.width}x{img.height}")

save(mark_img, "brand/spendly-mark.png")
save(lockup(word_light), "brand/spendly-logo.png")
save(lockup(word_dark), "brand/spendly-logo-dark.png")

# Desktop: app icon source (macOS-style rounded white tile), web assets.
tile = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
ImageDraw.Draw(tile).rounded_rectangle((100, 100, 923, 923), radius=185, fill=(255, 255, 255, 255))
tile.alpha_composite(fit(mark_img, 1024, 0.58))
save(tile, "desktop/app-icon.png")
save(fit(mark_img, 512, 0.92), "desktop/public/brand/mark.png")
save(lockup(word_light), "desktop/public/brand/logo.png", height=160)
save(lockup(word_dark), "desktop/public/brand/logo-dark.png", height=160)
save(fit(mark_img, 64, 0.94), "desktop/public/favicon.png")

# Mobile: iOS icon must be opaque; Android adaptive layers keep the mark in the 66% safe zone.
icon = Image.new("RGBA", (1024, 1024), (255, 255, 255, 255)); icon.alpha_composite(fit(mark_img, 1024, 0.70))
save(icon.convert("RGB"), "mobile/assets/icon.png")
save(fit(mark_img, 512, 0.56), "mobile/assets/android-icon-foreground.png")
save(Image.new("RGB", (512, 512), (255, 255, 255)), "mobile/assets/android-icon-background.png")
save(silhouette(fit(mark_img, 432, 0.56)), "mobile/assets/android-icon-monochrome.png")
save(fit(mark_img, 1024, 0.62), "mobile/assets/splash-icon.png")  # inside Android 12+ circular mask
save(lockup(word_light), "mobile/assets/logo.png", height=240)
save(lockup(word_dark), "mobile/assets/logo-dark.png", height=240)
save(fit(mark_img, 48, 0.94), "mobile/assets/favicon.png")

# Previews on light and dark backgrounds for checking edges.
for name, col in [("preview-light.png", (255, 255, 255, 255)), ("preview-dark.png", (20, 20, 23, 255))]:
    lg = lockup(word_light if col[0] > 128 else word_dark)
    pv = Image.new("RGBA", (lg.width + 80, lg.height + 80), col); pv.alpha_composite(lg, (40, 40))
    pv.save(out / name)
