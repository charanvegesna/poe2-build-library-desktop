#!/usr/bin/env python3
"""Packs Path of Building's passive tree pictures into client/public/tree-art.webp and tree-art.json.

Usage: python3 -I scripts/update-tree-art.py [1_0] [--from FOLDER]
Needs Python 3.14 and Pillow. Downloads about 5.5 MB, or uses files already in FOLDER.
"""
import io, json, struct, sys, urllib.request
from compression import zstd
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw

args = sys.argv[1:]
folder = Path(args[args.index('--from') + 1]) if '--from' in args else None
version = args[0] if args and not args[0].startswith('--') else '1_0'
assert version.replace('_', '').isdigit(), 'Version should look like 1_0'
root = Path(__file__).resolve().parent.parent
tree = json.loads((root / 'data/tree.json').read_text())
BASE = f'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/TreeData/{version}/'
# Larger pictures first. Anything drawn small is stored small.
SHEETS = ['skills_128_128_BC1', 'skills_168_168_BC7', 'skills_172_172_BC1', 'skills_176_176_BC1', 'skills_64_64_BC1',
          'group-background_112_112_BC7', 'group-background_160_164_BC7', 'group-background_168_172_BC7', 'group-background_216_216_BC7', 'group-background_228_232_BC7']

def layers(name):
    """Yields every picture of a DDS texture array, at full size."""
    file = f'{name}.dds.zst'
    packed = (folder / file).read_bytes() if folder else urllib.request.urlopen(BASE + file, timeout=60).read()
    data = zstd.decompress(packed)
    h, w = struct.unpack_from('<II', data, 12)
    mips, = struct.unpack_from('<I', data, 28)
    fmt, _, _, count = struct.unpack_from('<IIII', data, 128)
    block = {71: 8, 98: 16}[fmt]  # BC1 and BC7
    size = lambda m: max(1, (max(1, w >> m) + 3) // 4) * max(1, (max(1, h >> m) + 3) // 4) * block
    step = sum(size(m) for m in range(mips))
    head = bytearray(data[:148])
    struct.pack_into('<I', head, 28, 1); struct.pack_into('<I', head, 140, 1)
    for i in range(count):
        at = 148 + i * step
        yield Image.open(io.BytesIO(bytes(head) + data[at:at + size(0)])).convert('RGBA')

nodes = tree['nodes'].values()
wanted = {n['icon'] for n in nodes if n.get('icon') and not n.get('isOnlyImage') and not n.get('classesStart')}
wanted |= {o['icon'] for n in nodes for o in (n['options'] if isinstance(n.get('options'), list) else []) if o.get('icon')}
overlays = list(tree['nodeOverlay'].values()) + [n['nodeOverlay'] for n in nodes if n.get('nodeOverlay')]

def rounded(img):
    """The game shows icons through a round frame, so the corners are cut off here once."""
    mask = Image.new('L', (img.width * 4, img.height * 4)); ImageDraw.Draw(mask).ellipse((0, 0, mask.width - 1, mask.height - 1), fill=255)
    img.putalpha(ImageChops.multiply(img.getchannel('A'), mask.resize(img.size, Image.LANCZOS)))
    return img

def ring(img):
    """How much of a frame's width is its hole, and how much its visible outer edge."""
    alpha, mid = img.getchannel('A'), img.height // 2
    solid = [abs(x + .5 - img.width / 2) for x in range(img.width) if alpha.getpixel((x, mid)) > 128]
    return [round(min(solid) * 2 / img.width, 2), round(max(solid) * 2 / img.width, 2)]

frames = {o[k] for o in overlays for k in ('alloc', 'unalloc')}
wanted |= frames
pictures, names = [], {}  # names point at pictures, because many frames share one
for sheet in SHEETS:
    coords = tree['ddsCoords'][f'{sheet}.dds.zst']
    used = {}
    for name, c in coords.items():
        if name in wanted and name not in names:
            layer, box = (c, None) if isinstance(c, int) else (c[4], tuple(c[:4]))
            used.setdefault((layer, box), []).append(name)
    images = list(layers(sheet))
    for (layer, box), who in sorted(used.items(), key=str):
        img = images[layer - 1]
        if box: img = img.crop((box[0], box[1], box[0] + box[2] + 1, box[1] + box[3] + 1))
        if max(img.size) > 128: img = img.resize([round(s * 128 / max(img.size)) for s in img.size], Image.LANCZOS)
        if not sheet.startswith('group'): img = rounded(img)
        for name in who: names[name] = len(pictures)
        pictures.append(img)
missing = wanted - names.keys()
assert len(names) > 500, 'The downloaded pictures look incomplete.'

# Rows of equal height, tallest first, with a gap so neighbours never bleed in when scaled.
WIDTH, GAP = 2816, 2
order = sorted(range(len(pictures)), key=lambda i: (-pictures[i].height, -pictures[i].width))
place, x, y, row = {}, 0, 0, 0
for i in order:
    w, h = pictures[i].size
    if x + w > WIDTH: x, y, row = 0, y + row + GAP, 0
    place[i] = (x, y, w, h); x += w + GAP; row = max(row, h)
atlas = Image.new('RGBA', (WIDTH, y + row))
for i, (px, py, _, _) in place.items(): atlas.paste(pictures[i], (px, py))
out = root / 'client/public'
atlas.save(out / 'tree-art.webp', quality=82, method=4)
short = lambda n: n.removeprefix('Art/2DArt/SkillIcons/').removeprefix('art/textures/interface/2d/2dart/uiimages/ingame/').removesuffix('.dds')
(out / 'tree-art.json').write_text(json.dumps({short(n): [*place[i], *(ring(pictures[i]) if n in frames else [])] for n, i in sorted(names.items())}, separators=(',', ':')))
print(f'Packed {len(pictures)} pictures for {len(names)} names into {atlas.size[0]}x{atlas.size[1]}, {(out / "tree-art.webp").stat().st_size // 1024} KB. Without a picture: {sorted(missing) or "none"}')
