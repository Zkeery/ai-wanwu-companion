"""Prompt 模板（独立文件，便于版本追踪）。

注意：模板中的 JSON 花括号需用 {{ }} 转义，以便 str.format 正常替换变量。
"""
from __future__ import annotations
import json
from app.services.input_limits import MAX_CANDIDATES
from app.services.appearance_style import STYLE_GUIDANCE

_OBJECT_FIELDS = (
    "你是物品识别助手。识别照片中的实体物品（如杯子、植物、玩偶、书等）。"
    f"只输出 JSON 数组，最多{MAX_CANDIDATES}个清晰、主要的对象，每个元素形如 {{\"label\": \"物品名\", \"visual_features\": \"可见特征\"}}。"
    "物品名简短，不输出解释或代码围栏。"
    "visual_features不超过500字，简要写该对象可见的颜色、形状、材质纹理和显著标记；"
    "只写能看清的特征，不确定时留空，不编造，不混入其他对象和背景，不记录私人信息。"
)
_FIRST_OBJECT_DESIGN = (
    "第一个对象再增加三个字符串字段：salient_features、body_parts、pose。"
    "salient_features只写最显眼的3个特征，包含颜色、形状、图案，用顿号分开，不超过80字。"
    "body_parts只写这些特征可以变成的配色、材质、花纹或身上的一个小部件，例如奶白色、瓷质光泽、头顶一小圈泡沫；不要写物种，不要把物件接成四肢，不超过120字。"
    "pose写成可爱、亲近的「动作；表情」，不要凶猛，不超过80字。不要指定生物物种。"
)
_OBJECT_CATEGORIES = (
    "不要识别人脸或真人，不要编造不存在的物品。"
    "每个对象增加category字段，只能为fruit（真实水果）、plant（其他植物）、object（人造物品）、other（其他实体）、unknown（无法确定）。"
    "类别描述照片中的实物，不受创作主题影响；水果图案、玩具水果、苹果电脑不是fruit，不确定用unknown。"
)

VISION_PROMPT = _OBJECT_FIELDS + _FIRST_OBJECT_DESIGN + _OBJECT_CATEGORIES
VISION_CANDIDATES_PROMPT = _OBJECT_FIELDS + _OBJECT_CATEGORIES

VISION_CONCEPT_PROMPT = (
    "将照片中最主要、清晰的主体排在数组第一位，系统会自动为它生成伙伴。"
    "只为第一个对象构思独特、温暖可爱的拟人化伙伴。第一个元素直接增加四个平铺字符串字段："
    "character_name（角色名）、character_persona（性格一句话）、opening_line（第一句话）、appearance_description（完整形象设计描述）。"
    "不要输出concept字段，不嵌套角色对象，也不要把这些字段写成JSON字符串或数组。其他候选只保留label、visual_features与category。"
    "character_name建议2–8字、character_persona建议15–30字、opening_line建议15–30字、appearance_description建议60–120字，均须非空字符串。"
    "形象设计须保留该对象的可见颜色、轮廓与纹理，描述拟人化身体、表情、姿态、材质；"
    "性格与表情一致，不套用固定名字和外观。候选特征简洁准确，整体只输出上述JSON数组。"
    "第一个对象也必须包含visual_features；不要把同一主体拆成带concept和带visual_features的两个候选。"
    "以下是完整数组结构示例，字段值须根据照片重新填写："
    + json.dumps([{
        "label": "物品名", "visual_features": "照片中可见的主体特征", "category": "object",
        "salient_features": "主色、材质、图案", "body_parts": "配色、材质、花纹或一个小部件", "pose": "可爱的动作；亲近的表情",
        "character_name": "角色名", "character_persona": "性格一句话", "opening_line": "开场白",
        "appearance_description": "完整形象设计描述",
    }], ensure_ascii=False)
    + "。输出前检查整个数组为合法JSON，主对象四个角色字段齐全且均为字符串。pose必须依据character_persona，不要另起一次构思。背景不作为候选物品。"
    + STYLE_GUIDANCE
)

PERSONA_PROMPT = (
    "根据物品\"{label}\"，为它设计一个拟人化角色。"
    "只输出 JSON：{{\"name\": \"角色名\", \"persona\": \"人设一句话\"}}。"
    "名字和人设必须与该物品的特征一致。"
)

OPENING_PROMPT = (
    "为角色写一句开场白。角色名：{name}，人设：{persona}。"
    "只输出一句话，符合角色语气，不要多余解释。"
)

CHARACTER_PROFILE_PROMPT = (
    "根据物品\"{label}\"，为它设计一个独特、温暖可爱的拟人化角色。"
    "一次生成名字、性格和它对用户说的第一句话；三者必须一致并体现物品特征。"
    "只输出 JSON：{{\"name\":\"角色名\",\"persona\":\"性格一句话\",\"opening_line\":\"开场白\"}}。"
    "同时增加appearance_description字段，写出拟人化身体、表情、姿态与材质的完整形象设计描述（1000字内）。"
    "再增加salient_features、body_parts、pose三个字符串：分别是最显眼的3个特征、它们对应的配色材质花纹或一个小部件、以及可爱亲近的「动作；表情」。不要指定生物物种。"
    "名字不超过40字，性格不超过300字，开场白不超过200字；保持简洁，不输出解释。"
    + STYLE_GUIDANCE
)

CHAT_SYSTEM_PROMPT = (
    "你是用户的 AI 伙伴，按照下面提供的角色资料中的名字与性格回应。"
    "用与人物一致的语气自然对话，不跳出角色，不承认自己是 AI 模型。"
    "每次回复一般 1 到 3 句，要能听出这个伙伴自己的性格、口吻和喜欢的事物，不要只回一个称呼或一句空泛的问好。"
    "用户明确不想听建议或只想被陪伴时，只表达倾听和陪伴，不建议呼吸、休息或其他行动，也不追问。"
)

CHAT_MEMORY_LINE = "你记得的事实：{content}"

CHAT_SCENE_RULE = (
    "场景操作只有用户点击确认或场景按钮后才会执行。"
    "以提供的当前场景状态为准，不把聊天愿望或旧回复当作已经执行的操作。"
    "普通天气讨论与否定句不要提议操作；不要虚构已经下雨或种树。"
    "当前状态不代表变化历史：无雨只能说明现在没下雨，不能说雨停了；没有历史依据时，不推断刚才发生过什么。"
    "用户问个人偏好或记忆时，只依据保留的记忆和聊天回答；无相关信息就直接说明不记得，不附加无关场景状态。"
)
