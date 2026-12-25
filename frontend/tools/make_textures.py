"""Builds public/tex from CC0 scans by Poly Haven (polyhaven.com). Usage: python make_textures.py <downloads> <out>"""
import sys, math, random
import numpy as np
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
lin = lambda a: np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)
srgb = lambda a: np.where(a <= .0031308, a * 12.92, 1.055 * np.clip(a, 0, None) ** (1 / 2.4) - .055)
MEAN = .32   # every layer is scaled to this linear mean, so the shader sets the colour and the scan supplies the detail

LAYERS = ['leafy_grass', 'withered_grass', 'marble_cliff_05', 'rock_face_03', 'rocks_ground_02', 'snow_02', 'concrete_floor_worn_001', 'forrest_ground_01', 'concrete_wall_008', 'rusty_metal_02']
SAT = [.9, .8, .7, .25, .8, .3, .6, .9, .6, 1]
for i, (n, s) in enumerate(zip(LAYERS, SAT)):
    a = lin(np.asarray(Image.open(f'{src}/{n}_d.jpg').convert('RGB'), float) / 255)
    # Flatten large-scale brightness so tiles do not show from the air
    sm = np.stack([np.asarray(Image.fromarray(a[..., c].astype('f')).resize((6, 6), Image.BOX).resize(a.shape[1::-1], Image.BICUBIC)) for c in range(3)], -1)
    if n != 'rusty_metal_02': a = a / (sm * .7 + a.mean((0, 1)) * .3)
    else: a = a / a.mean()
    if n != 'rusty_metal_02': a = a / a.mean((0, 1))
    y = a.mean(-1, keepdims=True); a = (y + (a - y) * s) * MEAN
    Image.fromarray((np.clip(srgb(a), 0, 1) * 255).astype('u1')).resize((1024, 1024), Image.LANCZOS).save(f'{out}/d{i}.webp', quality=80, method=6)
    Image.open(f'{src}/{n}_n.jpg').convert('RGB').resize((512, 512), Image.LANCZOS).save(f'{out}/n{i}.webp', quality=86, method=6)

def rgba(d, a):
    im = Image.open(f'{src}/{d}.png').convert('RGB'); im.putalpha(Image.open(f'{src}/{a}.png').convert('L').resize(im.size)); return im
def bleed(im):   # push colour under transparent pixels so mipmaps have no dark fringe
    a = np.asarray(im, float); w = a[..., 3:] / 255; col = a[..., :3] * w; acc = np.zeros_like(col); ww = np.zeros_like(w)
    for k in (1, 4, 16, 64, 256):
        sz = (max(1, im.width // k), max(1, im.height // k)); f = lambda x: np.asarray(Image.fromarray(x.astype('f')).resize(sz, Image.BOX).resize(im.size, Image.BILINEAR))
        c = np.stack([f(col[..., j]) for j in range(3)], -1); q = f(w[..., 0])[..., None]; m = (ww < .02); acc = np.where(m, c, acc); ww = np.where(m, q, ww)
    rgb = np.where(w > .5, a[..., :3], acc / np.maximum(ww, 1e-4)); return Image.fromarray(np.concatenate([np.clip(rgb, 0, 255), a[..., 3:]], -1).astype('u1'))

# Fir bough: scanned twigs laid along a stem, root at the left
s = 1024 / 500; atlas = rgba('fir_tree_01_twig_diff', 'fir_tree_01_twig_alpha')
tw = [atlas.crop([int(v * s) for v in b]) for b in [(158, 202, 320, 388), (318, 226, 476, 416), (328, 22, 468, 186)]]
random.seed(4); B = Image.new('RGBA', (1024, 512)); 
for k in range(34):
    t = k / 33
    for side in (-1, 1):
        L = (1 - t * .72) * 235 * random.uniform(.85, 1.12); w = random.choice(tw); h = int(L); w = w.resize((int(h * w.width / w.height), h), Image.LANCZOS)
        # twig bases sit at bottom centre; rotate about that point
        big = Image.new('RGBA', (2 * h + 8, 2 * h + 8)); big.alpha_composite(w, (h + 4 - w.width // 2, 4)); ang = -(90 - side * random.uniform(38, 62)); big = big.rotate(ang, Image.BICUBIC)
        x, y = 20 + t * 800, 256
        lay = Image.new('RGBA', B.size); lay.paste(big, (int(x - h - 4), int(y - h - 4))); B = Image.alpha_composite(B, lay)
w = tw[0].resize((190, 220)).rotate(-90, expand=True); lay = Image.new('RGBA', B.size); lay.paste(w, (800, 256 - w.height // 2)); B = Image.alpha_composite(B, lay)
a = np.asarray(bleed(B), float); m = a[..., 3] > 128; g = a[..., :3]; g = g / g[m].mean() * 118; a[..., :3] = np.clip(g, 0, 255)
Image.fromarray(a.astype('u1')).save(f'{out}/bough.webp', quality=88, method=6)

# Grass clumps, four side by side
gr = rgba('grass_medium_01_Diffuse', 'grass_medium_01_Alpha'); T = Image.new('RGBA', (1024, 256))
for i, b in enumerate([(96, 374, 246, 438), (296, 374, 400, 426), (12, 434, 104, 486), (118, 442, 254, 492)]):
    c = gr.crop([int(v * s) for v in b]); c = c.resize((248, 250), Image.LANCZOS); T.alpha_composite(c, (i * 256 + 4, 6))
al = np.asarray(T).copy(); al[:16, :, 3] = 0; T = Image.fromarray(al)   # drop neighbours caught by the crop
a = np.asarray(bleed(T), float); m = a[..., 3] > 128; g = a[..., :3]; g = g.mean(-1, keepdims=True) * .55 + g * .45; a[..., :3] = np.clip(g / g[m].mean() * 128, 0, 255)
Image.fromarray(a.astype('u1')).save(f'{out}/tuft.webp', quality=88, method=6)
Image.open(f'{src}/pine_bark_d.jpg').resize((512, 512), Image.LANCZOS).save(f'{out}/bark.webp', quality=80)
