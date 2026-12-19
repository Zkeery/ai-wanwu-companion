"""A reproducible appearance brief, separate from an editable display name."""
import random

from app.core.config import get_settings
from app.living.biped import illustrated_design
from app.services.appearance_style import STYLE_ID

BRIEF_VERSION = "photo-features-concept-v3"
# The image model does not choose the species. Code picks one so the same object can be reborn differently.
CREATURE_ARCHETYPES = ("小龙宝宝", "小兽", "小精灵", "元素小怪")
CREATURE_ACTIONS = ("双臂自然微张，双脚站稳", "抬起一只手向外招呼", "迈出小步，双手前后轻摆", "摊开双手打招呼")


def generation_brief(label: str, name: str, persona: str, visual_features: str, appearance_description: str = "",
                     creature_archetype: str = "", *, image_path: str | None = None) -> dict:
    brief = {"version": BRIEF_VERSION, "style_id": STYLE_ID, "object_label": label, "visual_features": visual_features,
             "persona": persona, "original_name": name, "appearance_description": appearance_description}
    if creature_archetype:
        brief["creature_archetype"] = creature_archetype
    brief["biped"] = illustrated_design(label, visual_features, image_path, creature_archetype)
    return brief


def _pick(options: tuple[str, ...], exclude: str | None = None) -> str:
    banned = (exclude or "").strip()
    pool = [item for item in options if item != banned]
    return random.choice(pool or options)


def pick_creature_archetype(exclude: str | None = None) -> str:
    return _pick(CREATURE_ARCHETYPES, exclude)


def pick_creature_action(exclude: str | None = None) -> str:
    return _pick(CREATURE_ACTIONS, exclude)


def image_prompt(label: str, name: str, persona: str = "", visual_features: str = "", appearance_description: str = "",
                 salient_features: str = "", body_parts: str = "", pose: str = "", archetype: str = "", action: str = "") -> str:
    del name, persona, appearance_description, body_parts, pose
    features = salient_features.strip() or visual_features.strip() or label
    body = archetype.strip() or pick_creature_archetype()
    motion = action.strip() or pick_creature_action()
    style = get_settings().image_style_prompt.strip()
    return (
        f"从「{label}」里诞生一只可爱、亲近、能站立的小生物。"
        f"身体必须是一只直立双足行走的小生物，造型是一只{body}，有四肢，全身入镜，近正面略侧身，正在{motion}。"
        "恰好两条手臂、两只手、两条腿、两只脚，左右成对、等长。两肩接上臂，肘接前臂，腕接手掌；髋接大腿，膝接小腿，踝接脚掌。"
        "肘膝自然微弯，手掌在躯干两侧清楚可见，腿间有空隙，至少一只脚平稳着地。不要缺肢、多肢、反关节、粘连或相互遮挡。"
        "无论原型如何，翅膀、尾巴、叶片、把手和装饰不能代替手脚，不采用四足趴行、悬空或无腿造型。"
        "不要静态坐着、躺着或趴着，不要只画半身。"
        "四周留出空隙，双脚轮廓彼此分开且清晰可见，身体边缘与背景颜色有明显区别，光效和粒子避开外轮廓，脚下无大片投影。"
        f"原物带来的特征：{features}。"
        f"「{label}」必须拆开，长成这只生物身体的一部分，和身体连在一起。"
        "保留物品的配色、材质和标记，融入躯干或头部，例如陶土甲壳、书页状耳朵。不能改变完整的四肢结构。"
        f"不能把「{label}」当成帽子、耳机、手里的东西或鞋子，不能拿着、戴着、背着，也不能坐在里面。不要给物件加五官。"
        f"性格可爱、亲近，不要凶猛。{style}"
        "反向要求：不要写实照片感，不要白底，不要文字，不要尖牙，不要攻击姿态。"
    )
