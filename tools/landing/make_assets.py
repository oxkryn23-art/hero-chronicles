"""The landing page's pictures (web/src/lib/Landing.svelte), made from the designer's layer export.

    python tools/landing/make_assets.py EXPORT_DIR web/public/landing/v2

EXPORT_DIR holds his three layers on one 3840x2160 canvas (2026-11-03, hero-chronicles-layers.zip):
01-background.png (the clean plate), 03-foreground.png (the near ground, cut out of the plate - its RGB is the
plate's own, only its alpha is new) and 02-title.png (the silver title on transparency). Written: the plate and the
foreground as WebP at 1280/1920/2560/3840 plus one JPG/PNG for a browser without WebP, the title cropped to its
lettering at two widths, and two pictures this script makes itself: the mist's texture (a soft noise field that
tiles sideways) and the mist's mask (where the mist between plate and foreground may show).
"""
import sys, os, numpy as np
from PIL import Image
S, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
plate = Image.open(S + '/01-background.png').convert('RGB')
fore = Image.open(S + '/03-foreground.png').convert('RGBA')
title = Image.open(S + '/02-title.png').convert('RGBA')
def size(p): return os.path.getsize(p) // 1024
for w in (1280, 1920, 2560, 3840):
    h = round(w * 9 / 16)
    p = plate if w == 3840 else plate.resize((w, h), Image.LANCZOS)
    f = fore if w == 3840 else fore.resize((w, h), Image.LANCZOS)
    p.save(f'{OUT}/plate-{w}.webp', 'WEBP', quality=80, method=6)
    f.save(f'{OUT}/fore-{w}.webp', 'WEBP', quality=74, alpha_quality=85, method=6)
    print(w, 'plate', size(f'{OUT}/plate-{w}.webp'), 'KB  fore', size(f'{OUT}/fore-{w}.webp'), 'KB')
# fallbacks for a browser without WebP: one size each
plate.resize((1920, 1080), Image.LANCZOS).save(f'{OUT}/plate-1920.jpg', 'JPEG', quality=84, optimize=True, progressive=True)
fore.resize((1920, 1080), Image.LANCZOS).save(f'{OUT}/fore-1920.png', 'PNG', optimize=True)
print('jpg', size(f'{OUT}/plate-1920.jpg'), 'png', size(f'{OUT}/fore-1920.png'))
# title: crop to its alpha box (+ a few px), two widths
bb = title.getchannel('A').point(lambda a: 255 if a > 2 else 0).getbbox()
pad = 8
t = title.crop((max(0, bb[0]-pad), max(0, bb[1]-pad), min(title.width, bb[2]+pad), min(title.height, bb[3]+pad)))
print('title box', bb, '->', t.size)
t.save(f'{OUT}/title-{t.width}.webp', 'WEBP', quality=90, alpha_quality=100, method=6)
th = t.resize((t.width // 2, round(t.height / 2)), Image.LANCZOS)
th.save(f'{OUT}/title-{th.width}.webp', 'WEBP', quality=90, alpha_quality=100, method=6)
th.save(f'{OUT}/title-{th.width}.png', 'PNG', optimize=True)
print('title', t.size, th.size, size(f'{OUT}/title-{t.width}.webp'), size(f'{OUT}/title-{th.width}.webp'), size(f'{OUT}/title-{th.width}.png'))

# fog: a soft periodic noise field (an FFT field tiles in both directions), faded to nothing
# at its top and bottom so a strip of it never shows an edge; the colour is the scene's moonlit lavender
rng = np.random.default_rng(1103)
W, H = 1024, 256
def field(beta, seed):
    r = np.random.default_rng(seed)
    fx = np.fft.fftfreq(W)[None, :] * 2.6; fy = np.fft.fftfreq(H)[:, None]  # slow along x: long, low banks
    f = np.sqrt(fx**2 + fy**2); f[0, 0] = 1
    spec = (r.normal(size=(H, W)) + 1j * r.normal(size=(H, W))) / f**beta
    spec[0, 0] = 0
    n = np.real(np.fft.ifft2(spec)); n = (n - n.mean()) / n.std()
    return n
n = 0.85 * field(2.4, 1) + 0.15 * field(1.6, 2)
n = (n - n.min()) / (n.max() - n.min())
a = np.clip((n - 0.3) / 0.55, 0, 1) ** 1.2
y = np.linspace(0, 1, H)[:, None]
a *= np.sin(np.pi * y) ** 1.6  # nothing at the strip's top and bottom
a = a / a.max()
rgba = np.zeros((H, W, 4), np.uint8)
rgba[..., 0], rgba[..., 1], rgba[..., 2] = 206, 202, 236
rgba[..., 3] = np.round(a * 255).astype(np.uint8)
fog = Image.fromarray(rgba, 'RGBA')
fog.save(f'{OUT}/fog.webp', 'WEBP', quality=80, alpha_quality=80, method=6)
fog.save(f'{OUT}/fog.png', 'PNG', optimize=True)
print('fog', size(f'{OUT}/fog.webp'), size(f'{OUT}/fog.png'))
# seam check: left and right columns of the tile continue each other
print('seam diff', np.abs(rgba[:, 0, 3].astype(int) - rgba[:, -1, 3].astype(int)).mean(), 'vs neighbour', np.abs(rgba[:, 0, 3].astype(int) - rgba[:, 1, 3].astype(int)).mean())

# The mist's mask: where the mist between plate and foreground may show. It fades out before the foreground's cut
# edge (the cut-out's alpha, blurred and pulled back), so no edge of mist shows against the foreground's ground,
# and it is thin up high, full from the lake down.
from PIL import ImageFilter
mw, mh = 480, 270
fa = fore.getchannel('A').resize((mw, mh), Image.LANCZOS).filter(ImageFilter.GaussianBlur(14))
m = 1 - np.asarray(fa, float) / 255
m = np.clip((m - 0.45) / 0.5, 0, 1) ** 1.3
yy = np.linspace(0, 1, mh)[:, None]
m *= np.clip((yy - 0.3) / 0.3, 0, 1) ** 1.2
mask = np.zeros((mh, mw, 4), np.uint8); mask[..., :3] = 255; mask[..., 3] = np.round(m * 255)
Image.fromarray(mask, 'RGBA').save(f'{OUT}/fog-mask.png', 'PNG', optimize=True)
print('mask', size(f'{OUT}/fog-mask.png'))
