# -*- coding: utf-8 -*-
"""Génère toutes les icônes de Onda à partir de brand/icon.svg et app/img/mark.svg.
Usage : python scripts/make_brand.py   (Windows : rend les SVG avec Edge headless via scripts/render-svg.sh)"""
import os, subprocess
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
TMP = os.path.join('brand', '_render')
os.makedirs(TMP, exist_ok=True)
BG = (7, 7, 12)

def render(svg, out, size):
    subprocess.run(['bash', 'scripts/render-svg.sh', svg, out, str(size)], check=True)
    return Image.open(out).convert('RGBA')

tile = render('brand/icon.svg', f'{TMP}/tile.png', 1024)
mark = render('app/img/mark.svg', f'{TMP}/mark.png', 1024)
flat = render('brand/mark-flat.svg', f'{TMP}/flat.png', 1024)

def fit(im, size):
    return im.resize((size, size), Image.LANCZOS)

# Web
os.makedirs('app/img', exist_ok=True)
fit(tile, 512).save('app/img/icon-512.png')
fit(tile, 192).save('app/img/icon-192.png')
fit(tile, 64).save('app/img/favicon.png')
# icône « maskable » : fond plein + marque réduite
mask = Image.new('RGBA', (512, 512), BG + (255,))
m = fit(flat, 330); mask.alpha_composite(m, ((512 - 330) // 2, (512 - 330) // 2 + 6))
mask.save('app/img/icon-maskable.png')

# Windows
os.makedirs('build', exist_ok=True)
fit(tile, 512).save('build/icon.png')
fit(tile, 256).save('build/icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
fit(tile, 256).save('installer/Assets/logo-tile.png')
fit(mark, 512).save('installer/Assets/mark.png')
fit(tile, 256).save('installer/Assets/icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

# Android
RES = 'android/app/src/main/res'
dens = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
def circle(im):
    s = im.size[0]
    m2 = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(m2).ellipse((0, 0, s * 4 - 1, s * 4 - 1), fill=255)
    m2 = m2.resize((s, s), Image.LANCZOS)
    bg = Image.new('RGBA', (s, s), BG + (255,))
    g = fit(flat, int(s * .62)); bg.alpha_composite(g, ((s - g.size[0]) // 2, (s - g.size[1]) // 2 + int(s * .02)))
    bg.putalpha(m2)
    return bg
for d, k in dens.items():
    folder = f'{RES}/mipmap-{d}'
    os.makedirs(folder, exist_ok=True)
    s = int(48 * k)
    fit(tile, s).save(f'{folder}/ic_launcher.png')
    circle(fit(tile, s)).save(f'{folder}/ic_launcher_round.png')
    fs = int(108 * k)
    fg = Image.new('RGBA', (fs, fs), (0, 0, 0, 0))
    g = fit(flat, int(fs * .5)); fg.alpha_composite(g, ((fs - g.size[0]) // 2, (fs - g.size[1]) // 2 + int(fs * .01)))
    fg.save(f'{folder}/ic_launcher_foreground.png')

def splash(w, h):
    im = Image.new('RGBA', (w, h), BG + (255,))
    glow = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    r = int(min(w, h) * .38)
    ImageDraw.Draw(glow).ellipse((w // 2 - r, h // 2 - r, w // 2 + r, h // 2 + r), fill=(45, 200, 210, 60))
    im.alpha_composite(glow.filter(ImageFilter.GaussianBlur(r // 2)))
    s = int(min(w, h) * .26)
    g = fit(mark, s); im.alpha_composite(g, ((w - s) // 2, (h - s) // 2))
    return im.convert('RGB')
for name, (w, h) in {'drawable': (480, 800), 'drawable-port-mdpi': (320, 480), 'drawable-port-hdpi': (480, 800), 'drawable-port-xhdpi': (720, 1280), 'drawable-port-xxhdpi': (960, 1600), 'drawable-port-xxxhdpi': (1280, 1920),
                     'drawable-land-mdpi': (480, 320), 'drawable-land-hdpi': (800, 480), 'drawable-land-xhdpi': (1280, 720), 'drawable-land-xxhdpi': (1600, 960), 'drawable-land-xxxhdpi': (1920, 1280)}.items():
    os.makedirs(f'{RES}/{name}', exist_ok=True)
    splash(w, h).save(f'{RES}/{name}/splash.png')
print('Icônes générées.')
