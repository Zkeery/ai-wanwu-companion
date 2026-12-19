"""Local, deterministic casting for the real-time yard trial. No preference writes."""
import json
from dataclasses import dataclass

from sqlalchemy import select

from app.models.models import Character, CharacterPersonality
from app.services.voice import preferences

# IDs in the qwen3-tts-flash-realtime system voice catalog. The descriptions
# are short UI cues, not additional instructions to either model.
STYLES = {
    'Serena': ('温柔细腻', '温柔 安静 细腻 温和 内向 含蓄 害羞 低调', '淡粉 香水 玻璃 花瓣 柔软 丝绒'),
    'Ethan': ('温暖爽朗', '阳光 可靠 热心 温暖 运动 友善', '木质 暖黄 相机 球鞋'),
    'Cherry': ('明快亲切', '活泼 开朗 好奇 轻快 热情 乐观', '橙色 鲜艳 柠檬 糖果'),
    'Kai': ('舒缓醇厚', '冷静 沉稳 理性 耐心 稳重 内敛', '深色 陶瓷 皮革 咖啡 棕色'),
    'Moon': ('清朗利落', '率性 干脆 果断 独立 冷酷 干练', '机械 银色 硬朗 金属 黑色'),
    'Momo': ('俏皮灵动', '俏皮 调皮 幽默 搞怪 淘气 鬼马', '玩具 毛绒 圆滚 小巧'),
    'Seren': ('轻柔舒缓', '慢热 轻声 治愈 慵懒 悠闲', '枕头 毛毯 月亮 睡衣 台灯'),
    'Ryan': ('生动有力', '外向 戏剧 豪爽 直爽 勇敢', '音箱 吉他 亮红 鼓'),
    'Katerina': ('成熟从容', '优雅 知性 自信 从容 成熟', '丝绸 珍珠 紫色 复古'),
    'Vivian': ('灵巧直率', '直率 傲娇 毒舌 泼辣 机灵', '亮粉 潮流 彩色'),
}
# Prefer a close alternative if friends share the same first choice.
ALTERNATES = {
    'Serena': ('Seren', 'Katerina'), 'Seren': ('Serena', 'Kai'),
    'Ethan': ('Ryan', 'Moon'), 'Cherry': ('Momo', 'Vivian'),
    'Kai': ('Moon', 'Seren'), 'Moon': ('Kai', 'Ryan'),
    'Momo': ('Cherry', 'Vivian'), 'Ryan': ('Ethan', 'Moon'),
    'Katerina': ('Serena', 'Seren'), 'Vivian': ('Momo', 'Cherry'),
}
FIXED = {'xiaoq':'Ethan', 'tao':'Cherry', 'coffee':'Kai'}


@dataclass(frozen=True)
class Profile:
    original: str
    appearance: str
    saved: str | None = None


def load_profile(db, uid, cid):
    person = db.query(Character).filter_by(id=cid, owner_id=uid, status='ready').one()
    identity = db.get(CharacterPersonality, cid)
    try:
        brief = json.loads(person.generation_brief_json or '{}')
    except (ValueError, TypeError):
        brief = {}
    if not isinstance(brief, dict):
        brief = {}
    original = identity.original_persona if identity else brief.get('persona')
    shape = ' '.join(str(brief.get(k) or '')[:320] for k in
                     ('object_label', 'visual_features', 'appearance_description', 'creature_archetype'))
    if not shape.strip() and person.object:
        shape = f'{person.object.label} {person.object.visual_features}'
    # VoiceService.settings() would create a row on read. Only honor existing,
    # compatible settings here; local system voice identifiers stay untouched.
    saved = db.execute(select(preferences.c.voice).where(
        preferences.c.character_id == cid, preferences.c.owner_id == uid)).scalar()
    voice = saved[5:] if saved and saved.startswith('qwen:') else None
    return Profile(str(original or person.persona), shape, voice if voice in STYLES else None)


def cast(profiles):
    """Stable across speaker order. Only collisions use a per-call alternate."""
    result = {}
    def priority(key):
        profile = profiles[key]
        if key in FIXED:
            return (1, key)
        return (0 if profile.saved else 2, key)

    for key in sorted(profiles, key=priority):
        profile = profiles[key]
        preferred = FIXED[key] if key in FIXED else profile.saved

        def score(voice):
            _, traits, textures = STYLES[voice]
            points = 4 * sum(t in profile.original for t in traits.split())
            points += min(3, sum(t in profile.appearance for t in textures.split()))
            return (voice == preferred, points, voice not in FIXED.values())

        first = max(STYLES, key=score)
        choices = (first, *ALTERNATES[first])
        result[key] = next(v for v in choices if v not in result.values())
    return result


def lineup(members, uid, session_factory, friends):
    with session_factory() as db:
        profiles = {k: Profile(friends[k][1], '') if k in FIXED else load_profile(db, uid, k)
                    for k in members}
    voices = cast(profiles)
    return [dict(id=k, voice=voices[k], style=STYLES[voices[k]][0]) for k in members]
