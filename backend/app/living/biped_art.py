"""Small, non-reversible appearance cues from a finished character illustration."""
from functools import lru_cache
from pathlib import Path
import re

import numpy as np
from PIL import Image

from app.core.config import get_settings

SWATCHES = ("crown", "cheek", "core", "limb")
FAMILIES = {"小龙宝宝": "dragon", "小兽": "cub", "小精灵": "sprite", "元素小怪": "element"}


def validate_art(value):
    if not isinstance(value, dict) or value.get("family") not in (*FAMILIES.values(), "neutral"):
        return None
    if not all(isinstance(value.get(k), str) and re.fullmatch("#[0-9a-f]{6}", value[k]) for k in SWATCHES):
        return None
    if not all(type(value.get(k)) is int and 76 <= value[k] <= 122 for k in ("width", "head")):
        return None
    result = {k: value[k] for k in (*SWATCHES, "width", "head", "family")}
    if (type(value.get("eyes")) is int and 76 <= value["eyes"] <= 122
            and isinstance(value.get("iris"), str) and re.fullmatch("#[0-9a-f]{6}", value["iris"])):
        result.update(eyes=value["eyes"], iris=value["iris"])
    return result


def _eyes(rgb, top, height, center):
    """Use paired, compact dark marks only when surrounded by a lighter face."""
    h, w = rgb.shape[:2]
    gray = rgb.mean(axis=2)
    dark = gray < 120
    dark[:top] = False
    dark[top+int(height*.32):] = False
    points = set(zip(*np.nonzero(dark)))
    candidates = []
    while points:
        blob = [points.pop()]
        for y, x in blob:
            for p in ((y-1, x), (y+1, x), (y, x-1), (y, x+1)):
                if p in points:
                    points.remove(p)
                    blob.append(p)
        if not 3 <= len(blob) <= height**2 * .004:
            continue
        ys, xs = np.array(blob).T
        y, x = ys.mean(), xs.mean()
        if not .07 < (y-top)/height < .26 or abs(x-center) > .14*height:
            continue
        width, depth = np.ptp(xs)+1, np.ptp(ys)+1
        if not .42 < width/depth < 1.55 or min(width, depth) < 2:
            continue
        patch = gray[max(0, ys.min()-2):min(h, ys.max()+3), max(0, xs.min()-2):min(w, xs.max()+3)]
        if np.median(patch) < 147 or gray[ys, xs].min() > 95:
            continue
        candidates.append((x, y, len(blob), rgb[ys, xs]))
    pairs = []
    for x, y, n, color in candidates:
        for u, v, m, other in candidates:
            gap = (u-x)/height
            if .056 < gap < .155 and abs(y-v) < height*.024 and .35 < n/m < 2.85:
                pairs.append((abs(y-v) + abs(x+u-2*center)*.3, gap, color, other))
    if not pairs:
        return {}
    _, gap, left, right = min(pairs, key=lambda pair: pair[0])
    pigment = np.percentile(np.concatenate((left, right)), 25, axis=0)
    return {"eyes": int(np.clip(round(gap*1200), 76, 122)), "iris": "#" + bytes(pigment.astype(np.uint8)).hex()}


def _measure(image):
    # The generation prompt requests one upright, centred subject with a clear
    # margin. Reject cluttered, flat or cropped samples rather than fitting them.
    image.thumbnail((160, 160))
    rgba = np.asarray(image.convert("RGBA"), dtype=np.float32)
    rgb = rgba[:, :, :3]
    alpha = rgba[:, :, 3]
    h, w = alpha.shape
    if min(w, h) < 64:
        return None
    border = np.concatenate([rgb[:, :5], rgb[:, -5:]], axis=1)
    background = np.median(border, axis=1, keepdims=True)
    mask = alpha > 150
    if np.median(alpha[:, :5]) > 100:
        mask &= np.linalg.norm(rgb - background, axis=2) > 49
    if not .055 < mask.mean() < .74 or mask[:, :5].mean() > .18 or mask[:, -5:].mean() > .18:
        return None
    rows = np.flatnonzero(mask.mean(axis=1) > .066)
    if len(rows) < .4 * h:
        return None
    top, bottom = int(rows[0]), int(rows[-1])
    height = bottom - top
    if height < h * .48:
        return None
    yy, xx = np.nonzero(mask)
    y = (yy - top) / height
    middle = xx[(y > .35) & (y < .61)]
    if middle.size < 42:
        return None
    center = np.median(middle)
    if not w * .25 < center < w * .75:
        return None
    x = np.abs(xx - center) / height

    def band(a, b):
        return (y > a) & (y < b)

    def sample(region):
        colors = rgb[yy[region], xx[region]]
        if len(colors) < 12:
            return None
        return "#" + bytes(np.median(colors, axis=0).astype(np.uint8)).hex()

    def width(region, reference):
        # The 70th percentile discounts outstretched arms and isolated sparks.
        return int(np.clip(round(np.percentile(x[region], 70) * 200 / (.7 * reference)), 76, 122))

    head = band(.075, .205) & (x < .255)
    body = band(.36, .57) & (x < .245)
    if min(head.sum(), body.sum()) < 42:
        return None
    core = sample(body & (x < .104))
    cheek = sample(head & (x < .078))
    if not core or not cheek:
        return None
    return dict(crown=sample(band(.025, .11) & (x < .125)) or cheek,
                cheek=cheek, core=core, limb=sample(band(.68, .86) & (x < .21)) or core,
                head=width(head, .31), width=width(body, .31), **_eyes(rgb, top, height, center))


@lru_cache(maxsize=96)
def _read(path, modified_ns, size):
    # Cache only scalar measurements. Never keep a decoded bitmap or text.
    with Image.open(path, formats=("PNG", "JPEG", "WEBP")) as image:
        if image.width * image.height > 4096**2 or image.is_animated:
            return None
        return _measure(image)


def illustration(path, archetype):
    if not isinstance(path, str) or not re.fullmatch(r"characters/[0-9a-f]{32}\.(?:png|jpg|webp)", path):
        return None
    try:
        parent = Path(get_settings().upload_dir).resolve()
        source = parent / path
        if source.resolve() != source:
            return None
        stat = source.stat()
        if stat.st_size > 16 * 1024**2:
            return None
        measures = _read(source, stat.st_mtime_ns, stat.st_size)
    except (OSError, ValueError, SyntaxError, EOFError, Image.DecompressionBombError):
        return None
    if not measures:
        return None
    return {**measures, "family": FAMILIES.get(archetype, "neutral") if isinstance(archetype, str) else "neutral"}
