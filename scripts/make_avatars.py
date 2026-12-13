"""Avatar files for the persona panel, made from a persona package's reference images.

The persona-hub mod cannot decode JPEG or PNG, so this script writes, for the
main image and the second image of each persona folder given:

  avatar/realistic.ppm, avatar/secondary.ppm   binary PPM (P6, 8-bit RGB), long side 96 px: the pixel avatar
  avatar/realistic.png, avatar/secondary.png   PNG, long side 384 px, at most 300 KB: the picture where one can be drawn

Usage:  python scripts/make_avatars.py <persona folder> [<persona folder> ...]
        python scripts/make_avatars.py --self-test
Needs:  Pillow (pip install pillow)
"""

import io
import os
import re
import sys

try:
    from PIL import Image
except ImportError:  # --self-test runs without it
    Image = None

IMAGE_RE = re.compile(r'\.(?:png|jpe?g|webp|gif)$', re.IGNORECASE)
PPM_SIDE = 96
PNG_SIDE = 384
PNG_STEP = 32
PNG_MAX_BYTES = 300 * 1024


def pick_images(names: list[str]) -> tuple[str | None, str | None]:
    """The main and second reference images, by persona-hub's pickImages rules."""
    images = [n for n in names if IMAGE_RE.search(n)]

    def find(stems: list[str]) -> str | None:
        return next((n for n in images if any(n.lower().startswith(f'{s}.') for s in stems)), None)

    others = [n for n in images if not n.lower().startswith('logo.') and 'original' not in n.lower()]
    realistic = find(['realistic']) or (others[0] if others else None)
    secondary = find(['anime', 'secondary']) or next((n for n in others if n != realistic), None)
    return realistic, secondary


def package_images(folder: str) -> dict[str, str]:
    """File name → path, as the mod scans a package: assets/ first, a same-named root file winning."""
    found: dict[str, str] = {}
    assets = os.path.join(folder, 'assets')
    for base in (assets, folder):
        if not os.path.isdir(base):
            continue
        for name in sorted(os.listdir(base), key=str.lower):
            path = os.path.join(base, name)
            if os.path.isfile(path):
                found[name] = path
    return found


def write_ppm(img, path: str) -> tuple[int, int]:
    small = img.copy()
    small.thumbnail((PPM_SIDE, PPM_SIDE), Image.LANCZOS)
    with open(path, 'wb') as out:
        out.write(b'P6\n%d %d\n255\n' % small.size)
        out.write(small.tobytes())
    return small.size


def write_png(img, path: str) -> tuple[int, int]:
    side = PNG_SIDE
    while True:
        small = img.copy()
        small.thumbnail((side, side), Image.LANCZOS)
        buffer = io.BytesIO()
        small.save(buffer, 'PNG', optimize=True)
        if buffer.tell() <= PNG_MAX_BYTES or side <= PNG_STEP:
            break
        side -= PNG_STEP
    with open(path, 'wb') as out:
        out.write(buffer.getvalue())
    return small.size


def make_avatars(folder: str) -> None:
    label = os.path.basename(os.path.normpath(folder))
    images = package_images(folder)
    realistic, secondary = pick_images(list(images))
    if not realistic:
        print(f'{label}: 没有参考图，跳过')
        return
    target = os.path.join(folder, 'avatar')
    os.makedirs(target, exist_ok=True)
    for role, name in (('realistic', realistic), ('secondary', secondary)):
        if not name:
            continue
        with Image.open(images[name]) as source:
            img = source.convert('RGB')
        for ext, write in (('ppm', write_ppm), ('png', write_png)):
            path = os.path.join(target, f'{role}.{ext}')
            width, height = write(img, path)
            print(f'{label}/avatar/{role}.{ext}  {width}x{height}  {round(os.path.getsize(path) / 1024)} KB')


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    if Image is None:
        print('需要 Pillow：pip install pillow')
        return 1
    code = 0
    for folder in argv:
        if not os.path.isdir(folder):
            print(f'{folder}: 不是文件夹')
            code = 2
            continue
        make_avatars(folder)
    return code


def self_test() -> None:
    assert pick_images(['logo.jpg', 'realistic.jpg', 'anime.jpg']) == ('realistic.jpg', 'anime.jpg')
    assert pick_images(['secondary.jpg', 'realistic.jpg']) == ('realistic.jpg', 'secondary.jpg')
    assert pick_images(['a.png', 'logo.png', 'original-b.png', 'c.webp']) == ('a.png', 'c.webp')
    assert pick_images(['logo.jpg']) == (None, None)
    assert pick_images(['notes.txt', 'realistic.JPG']) == ('realistic.JPG', None)


if __name__ == '__main__':
    sys.stdout.reconfigure(errors='backslashreplace')
    if sys.argv[1:] == ['--self-test']:
        self_test()
        sys.exit(0)
    sys.exit(main(sys.argv[1:]))
