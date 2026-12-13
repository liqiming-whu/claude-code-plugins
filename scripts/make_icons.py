"""Plugin icons for the plugin directory, drawn from shapes (no reference image).

`claude plugin validate` finds `.claude-plugin/icon.png` on its own. This script
writes one for each plugin:

  plugins/environment-context/.claude-plugin/icon.png   a sun behind a cloud
  plugins/persona-hub/.claude-plugin/icon.png           persona cards in a fan

Both are 512x512 RGBA PNG, drawn at four times the size and scaled down: colour
with Lanczos, transparency as the exact share of each pixel the rounded tile
covers, so nothing shows past its edge. No
persona reference image is used (their licences do not cover a public icon),
and neither icon uses a sunburst or Claude's terracotta.

Usage:  python scripts/make_icons.py
        python scripts/make_icons.py --self-test
Needs:  Pillow (pip install pillow)
"""

from __future__ import annotations  # the hints name Image even when Pillow is missing

import io
import math
import os
import subprocess
import sys
from typing import Callable

try:
    from PIL import Image, ImageDraw
except ImportError:  # the usage text needs no Pillow; everything else says so
    Image = ImageDraw = None

SIDE = 512
SCALE = 4
MAX_BYTES = 2 * 1024 * 1024
CLAUDE_TERRACOTTA = (217, 119, 87)
MARGIN = 0.04  # transparent border round the tile, as a fraction of the side
RADIUS = 0.22  # corner radius, as a fraction of the tile's side


S = SIDE * SCALE  # the canvas everything is drawn on


def _at(*fractions: float) -> list[int]:
    """Fractions of the canvas side as canvas pixels."""
    return [round(f * S) for f in fractions]


def _tile(top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    """The tile's vertical gradient over the whole canvas; _finish cuts the rounded square out."""
    gradient = Image.new('RGBA', (1, S))
    for y in range(S):
        t = y / (S - 1)
        gradient.putpixel((0, y), tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)) + (255,))
    return gradient.resize((S, S))


def _mask() -> Image.Image:
    """The rounded square, white on black, at canvas size."""
    mask = Image.new('L', (S, S), 0)
    margin, inner = round(MARGIN * S), S - 2 * round(MARGIN * S)
    ImageDraw.Draw(mask).rounded_rectangle([margin, margin, S - margin - 1, S - margin - 1], radius=round(RADIUS * inner), fill=255)
    return mask


def _finish(canvas: Image.Image) -> Image.Image:
    """Scale down. Lanczos keeps the drawing crisp, but on the tile's edge it spills a faint
    ring outside and a faint dip inside; an area average of the mask gives each pixel exactly
    the share the tile covers, so the transparency comes from that instead."""
    icon = canvas.resize((SIDE, SIDE), Image.LANCZOS)
    icon.putalpha(_mask().resize((SIDE, SIDE), Image.BOX))
    return icon


def draw_environment_icon() -> Image.Image:
    """A warm sun disc, no rays, half behind a white cloud, on a sky gradient."""
    icon = _tile((74, 144, 217), (178, 220, 245))
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse(_at(0.62 - 0.25, 0.38 - 0.25, 0.62 + 0.25, 0.38 + 0.25), fill=(255, 255, 255, 48))  # soft glow
    d.ellipse(_at(0.62 - 0.19, 0.38 - 0.19, 0.62 + 0.19, 0.38 + 0.19), fill=(255, 202, 58, 255))
    icon.alpha_composite(layer)

    def cloud(dx: float, dy: float, fill: tuple[int, int, int, int]) -> None:
        c = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        cd = ImageDraw.Draw(c)
        cd.rounded_rectangle(_at(0.20 + dx, 0.54 + dy, 0.80 + dx, 0.74 + dy), radius=round(0.10 * S), fill=fill)
        for cx, cy, r in [(0.36, 0.54, 0.13), (0.53, 0.47, 0.165), (0.68, 0.57, 0.11)]:
            cd.ellipse(_at(cx + dx - r, cy + dy - r, cx + dx + r, cy + dy + r), fill=fill)
        icon.alpha_composite(c)

    cloud(0.0, 0.018, (40, 90, 150, 60))  # a faint shadow beneath
    cloud(0.0, 0.0, (255, 255, 255, 255))
    return _finish(icon)


def draw_persona_icon() -> Image.Image:
    """Three cream cards in a fan; the front one shows a gold bust and a small four-point star."""
    icon = _tile((72, 58, 96), (40, 33, 60))
    pivot = tuple(_at(0.50, 0.86))
    card_box = _at(0.30, 0.22, 0.70, 0.76)
    radius = round(0.05 * S)

    def card(angle: float, fill: tuple[int, int, int]) -> Image.Image:
        c = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        cd = ImageDraw.Draw(c)
        shadow = [card_box[0] + round(0.012 * S), card_box[1] + round(0.016 * S), card_box[2] + round(0.012 * S), card_box[3] + round(0.016 * S)]
        cd.rounded_rectangle(shadow, radius=radius, fill=(10, 6, 20, 90))
        cd.rounded_rectangle(card_box, radius=radius, fill=fill + (255,))
        return c.rotate(angle, resample=Image.BICUBIC, center=pivot)

    icon.alpha_composite(card(16, (226, 218, 204)))
    icon.alpha_composite(card(-16, (226, 218, 204)))
    front = card(0, (250, 244, 232))
    fd = ImageDraw.Draw(front)
    gold = (230, 186, 96, 255)
    fd.ellipse(_at(0.50 - 0.08, 0.44 - 0.08, 0.50 + 0.08, 0.44 + 0.08), fill=gold)
    fd.pieslice(_at(0.36, 0.555, 0.64, 0.795), 180, 360, fill=gold)
    fd.rounded_rectangle(_at(0.40, 0.695, 0.60, 0.712), radius=round(0.009 * S), fill=(222, 206, 178, 255))
    fd.rounded_rectangle(_at(0.43, 0.728, 0.57, 0.745), radius=round(0.009 * S), fill=(222, 206, 178, 255))
    cx, cy, r = 0.635, 0.29, 0.038
    k = 0.3 * r
    star = [(cx, cy - r), (cx + k, cy - k), (cx + r, cy), (cx + k, cy + k), (cx, cy + r), (cx - k, cy + k), (cx - r, cy), (cx - k, cy - k)]
    fd.polygon([tuple(_at(x, y)) for x, y in star], fill=gold)
    icon.alpha_composite(front)
    return _finish(icon)


ICONS: dict[str, Callable[[], Image.Image]] = {
    'environment-context': draw_environment_icon,
    'persona-hub': draw_persona_icon,
}


def write_icons(repo_root: str) -> list[str]:
    paths = []
    for name, draw in ICONS.items():
        path = os.path.join(repo_root, 'plugins', name, '.claude-plugin', 'icon.png')
        draw().save(path, 'PNG', optimize=True)
        paths.append(path)
    return paths


def self_test() -> None:
    r0, g0, b0 = CLAUDE_TERRACOTTA
    for name, draw in ICONS.items():
        img = draw()
        assert img.size == (SIDE, SIDE) and img.mode == 'RGBA', name
        _check_tile_edge(name, img)
        buf = io.BytesIO()
        img.save(buf, 'PNG')
        assert len(buf.getvalue()) < MAX_BYTES, name
        assert draw().tobytes() == img.tobytes(), name
        px = img.tobytes()
        near = sum(1 for i in range(0, len(px), 4) if px[i + 3] > 0 and abs(px[i] - r0) + abs(px[i + 1] - g0) + abs(px[i + 2] - b0) < 60)
        assert near < SIDE * SIDE // 1000, (name, near)
    assert ICONS['environment-context']().tobytes() != ICONS['persona-hub']().tobytes()
    # Without Pillow the script says what it needs instead of a traceback.
    blocked = subprocess.run(
        [sys.executable, '-c', "import runpy, sys; sys.modules['PIL'] = None; sys.argv = sys.argv[1:]; runpy.run_path(sys.argv[0], run_name='__main__')",
         os.path.abspath(__file__), '--self-test'],
        capture_output=True, text=True, encoding='utf-8', env={**os.environ, 'PYTHONIOENCODING': 'utf-8'})
    assert blocked.returncode == 1 and '需要 Pillow' in blocked.stdout and 'Traceback' not in blocked.stderr, (blocked.returncode, blocked.stdout, blocked.stderr)
    # Only no argument writes the icons: --help or a typo must not rewrite committed files.
    assert command([]) == 'write'
    assert command(['--self-test']) == 'self-test'
    for other in (['--help'], ['-h'], ['--selftest'], ['--self-test', 'extra']):
        assert command(other) == 'usage', other


def _check_tile_edge(name: str, img: Image.Image) -> None:
    """Nothing outside the tile, all of it opaque inside, and its corners rounded."""
    alpha = img.getchannel('A').tobytes()
    edge = round(MARGIN * S) / SCALE  # where the tile begins, in icon pixels (20.5)
    outside = {i for i in range(SIDE) if i + 1 <= edge or i >= SIDE - edge}
    for y in range(SIDE):
        for x in range(SIDE):
            if x in outside or y in outside:
                assert alpha[y * SIDE + x] == 0, (name, 'fringe outside the tile', (x, y), alpha[y * SIDE + x])
    first, last = math.ceil(edge), SIDE - 1 - math.ceil(edge)  # the outermost pixels wholly inside the tile's square
    for i in range(first, last + 1):
        for x, y in ((i, SIDE // 2), (SIDE // 2, i)):
            assert alpha[y * SIDE + x] == 255, (name, 'not opaque inside the tile', (x, y), alpha[y * SIDE + x])
    for x, y in ((first, first), (last, first), (first, last), (last, last)):
        assert alpha[y * SIDE + x] == 0, (name, 'corner not rounded', (x, y))


def command(argv: list[str]) -> str:
    """'write' with no argument, 'self-test' for --self-test alone, 'usage' for anything else."""
    if not argv:
        return 'write'
    return 'self-test' if argv == ['--self-test'] else 'usage'


def main() -> int:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for path in write_icons(root):
        print(f'{os.path.relpath(path, root)}  {SIDE}x{SIDE}  {round(os.path.getsize(path) / 1024)} KB')
    return 0


if __name__ == '__main__':
    sys.stdout.reconfigure(errors='backslashreplace')
    what = command(sys.argv[1:])
    if what != 'usage' and Image is None:
        print('需要 Pillow：pip install pillow')
        sys.exit(1)
    if what == 'self-test':
        self_test()
        sys.exit(0)
    if what == 'usage':
        print(__doc__)
        sys.exit(2)
    sys.exit(main())
