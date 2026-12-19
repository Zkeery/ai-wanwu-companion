"""Versioned, bounded appearance parameters. No private text in scene payloads."""
from __future__ import annotations

import hashlib
import json
import re

from app.living.avatar3d import _COLORS
from app.living.biped_art import illustration, validate_art

# Label has priority over incidental objects mentioned in the description.
_FORMS = {
    "camera": r"相机|摄影机|拍立得|camera",
    "clock": r"时钟|闹钟|手表|怀表|钟表|clock|watch",
    "headphones": r"耳机|耳麦|headphones?|headset",
    "lamp": r"灯|lamp|lantern",
    "screen": r"笔记本电脑|电脑|笔电|电视|手机|平板|显示器|屏幕|laptop|phone|monitor|tablet",
    "bag": r"书包|背包|挎包|箱子|行李箱|手提包|backpack|\bbag\b",
    "pages": r"书|日记|笔记本|本子|册|字典|杂志|book|diary",
    "cup": r"杯|咖啡|马克|mug|cup|coffee",
    "bottle": r"瓶|水壶|bottle|flask",
    "speaker": r"音箱|音响|喇叭|收音机|speaker|radio",
    "flower": r"花束|花卉|鲜花|玫瑰|向日葵|郁金香|绣球|flower|rose|bouquet",
    "plant": r"植物|绿植|盆栽|多肉|叶片|绿萝|仙人掌|树|花草|藤蔓|plant|succulent|tree",
    "fruit": r"水果|苹果|橘子|橙子|香蕉|梨|柠檬|桃子|草莓|西瓜|fruit|apple|lemon|pear|oranges\b",
    "coat": r"衣|围巾|裙|衫|外套|sweater|shirt|dress|coat",
    "ears": r"毛绒|玩偶|猫|狗|兔|熊|plush|cat\b|dog\b|bear|bunny",
}
_PALETTE = {
    "camera": ("#247475", "#e46a32"), "plant": ("#46815c", "#b1cc64"),
    "flower": ("#e38a91", "#eebe42"), "fruit": ("#d9593d", "#8bab43"),
    "cup": ("#e4d3b7", "#298496"), "clock": ("#d96f41", "#ffd575"),
    "pages": ("#415796", "#dfae52"), "ears": ("#c5875c", "#f4ce9b"),
}
_MATERIALS = {"metal": "金属|不锈钢|铝|铜|铁|metal|steel", "soft": "毛绒|织|布|棉|皮革|绒|fabric|plush",
              "gloss": "陶瓷|瓷|玻璃|光滑|亮面|glass|ceramic", "wood": "木|竹|wood"}
_PATTERNS = {"stripe": "条纹|条带|横纹|stripe", "dot": "圆点|斑点|波点|dots?", "heart": "爱心|心形|heart",
             "star": "星星|星形|五角星|star", "check": "格纹|格子|格布|plaid|checkered"}
_SHAPES = {"round": "圆形|球形|圆润|椭圆|球|round|oval", "tall": "细长|高挑|圆柱|长筒|竖长|tall|cylinder",
           "flat": "扁平|宽扁|横向|flat|wide", "box": "矩形|方|棱角|长方|square|rectangle"}
_COLORS_V1 = _COLORS + (
    ("青绿|蓝绿|湖绿|青色|teal", "#287d80"), ("深蓝|藏蓝|海军蓝|navy", "#324877"),
    ("深绿|墨绿", "#235748"), ("天蓝", "#69adde"), ("浅粉", "#f1acba"),
    ("金色|黄铜|金黄|gold", "#d9a245"), ("银色|silver", "#b9c5ca"),
    ("原木|木色|棕黄", "#ba8353"), ("珊瑚红|朱红", "#ce5349"),
    ("红", "#ce5349"), ("黄", "#e4ba44"), ("紫", "#9266b5"), ("蓝", "#497fc0"),
    ("绿", "#53945f"), ("白", "#f1ece0"), ("黑", "#343b45"), ("粉", "#ec99a9"),
)


def _match(text, choices, default):
    return next((key for key, pattern in choices.items() if re.search(pattern, text)), default)


def design(label: str, features: str) -> dict:
    label = label[:255].casefold()
    features = (features or "")[:500].casefold()
    text = features + " " + label
    form = _match(label, _FORMS, None) or _match(features, _FORMS, "other")
    matches = [(m.start(), -m.end(), color) for pattern, color in _COLORS_V1
               if (m := re.search(pattern, text))]
    palette, end = [], 0
    for start, negative_end, color in sorted(matches):
        if start >= end:
            end = -negative_end
            if color not in palette:
                palette.append(color)
    default, trim = _PALETTE.get(form, ("#397b85", "#e4a044"))
    body = palette[0] if palette else default
    accent = palette[1] if len(palette) > 1 else (trim if trim != body else "#568cb3")
    variant = hashlib.sha256(text.encode()).digest()[0]
    return dict(version=1, form=form, body=body, accent=accent, variant=variant,
                material=_match(text, _MATERIALS, "satin"), pattern=_match(text, _PATTERNS, "plain"),
                shape=_match(text, _SHAPES, "natural"))


def _bottle_body(spec, label, features):
    if spec["form"] != "bottle" or not isinstance(features, str) or not isinstance(label, str):
        return spec
    # A cylindrical metal cap does not make the vessel metal or cylindrical.
    body = re.split(r"瓶盖|盖子|盖为|顶部|cap|lid", features[:500].casefold())[0]
    if re.search(r"香水|perfume", label.casefold()) or (
        re.search(r"方形|矩形|方瓶|square|rectang", body) and re.search(r"玻璃|glass", body)
    ):
        return {**spec, "shape": "round" if re.search("球形|圆形|圆瓶|round", body) else "box",
                "material": "gloss"}
    return spec


def illustrated_design(label, features, image_path, archetype):
    spec = _bottle_body(design(label, features), label, features)
    art = illustration(image_path, archetype)
    return {**spec, "art": art} if art else spec


def saved_design(brief: str | None, image_path: str | None = None) -> dict | None:
    if not brief:
        return None
    try:
        value = json.loads(brief)
    except (ValueError, TypeError, RecursionError):
        return None
    spec = value.get("biped") if isinstance(value, dict) else None
    if not isinstance(spec, dict) or type(spec.get("version")) is not int or spec["version"] != 1:
        return None
    if type(spec.get("variant")) is not int or not 0 <= spec["variant"] <= 255:
        return None
    for key, options, fallback in (("form", _FORMS, "other"), ("material", _MATERIALS, "satin"),
                                   ("shape", _SHAPES, "natural"), ("pattern", _PATTERNS, "plain")):
        if not isinstance(spec.get(key), str) or (spec[key] != fallback and spec[key] not in options):
            return None
    for key in ("body", "accent"):
        if not isinstance(spec.get(key), str) or not re.fullmatch(r"#[0-9a-f]{6}", spec[key]):
            return None
    result = {k: spec[k] for k in ("version", "form", "body", "accent", "variant", "material", "shape", "pattern")}
    result = _bottle_body(result, value.get("object_label"), value.get("visual_features"))
    # Read-only upgrade for existing articulated characters. No database migration.
    art = validate_art(spec.get("art")) or illustration(image_path, value.get("creature_archetype"))
    return {**result, "art": art} if art else result
