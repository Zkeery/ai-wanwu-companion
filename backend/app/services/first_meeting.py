"""Ground the first question in the final object, never in an invented backstory."""
import re


# Match the saved question, not the latest object label: corrections can create a new companion.
LAMP_LABELS = ("台灯", "阅读灯", "书桌灯")
CUP_LABELS = ("水杯", "杯子", "马克杯", "保温杯", "茶杯", "咖啡杯", "玻璃杯", "陶瓷杯")
_USES = (
    (LAMP_LABELS, "今天这圈光，留给书还是画纸？", ("书", "画纸")),
    (CUP_LABELS,
     "今天想让我装热的，还是冰的？", ("热的", "冰的")),
    (("绿植", "植物", "盆栽", "绿萝"), "想陪我晒晒太阳，还是看看新叶子？", ("晒太阳", "看新叶子")),
    (("书", "书本", "绘本"), "想先听个故事，还是翻到喜欢的那一页？", ("听故事", "翻一页")),
    (("铅笔", "钢笔", "圆珠笔", "画笔"), "今天想写几个字，还是画一笔？", ("写字", "画一笔")),
    (("玩偶", "毛绒玩具", "公仔"), "想抱抱我，还是和我击个掌？", ("抱抱", "击掌")),
)
_COLOR = "你喜欢我的颜色，还是我的造型？"
_GENERAL = "你更喜欢我的样子，还是我的用处？"
_REPLIES = {question: pair for _, question, pair in _USES}
_REPLIES[_COLOR] = ("颜色", "造型")
_REPLIES[_GENERAL] = ("样子", "用处")


def first_question(label: str, features: str) -> str:
    name = label.strip()
    # Only quote an unambiguous whole-object colour. Avoid free-form notes or background colours.
    color = re.fullmatch(r"(?:整体|通体|主体)?(?:是|为)?(白|黑|红|橙|黄|绿|蓝|紫|粉|浅蓝|浅绿|米白)色", features.strip())
    prefix = f"我穿了一身{color[1]}色。" if color else ""
    for endings, question, _ in _USES:
        if name.endswith(endings):
            return prefix + question
    if color:
        return prefix + _COLOR
    # Unknown items: ask about their purpose without guessing what they do.
    intro = f"我是{name}。" if re.fullmatch(r"[\u4e00-\u9fffA-Za-z0-9]{1,16}", name) else ""
    return intro + _GENERAL


def short_replies(opening: str) -> list[str]:
    return next((list(pair) for question, pair in _REPLIES.items() if opening.endswith(question)), [])
