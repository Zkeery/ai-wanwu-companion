from app.services.appearance import CREATURE_ACTIONS, CREATURE_ARCHETYPES, image_prompt
from app.services.appearance_style import STYLE_GUIDANCE


def test_each_new_design_has_a_complete_walkable_body_in_the_final_prompt():
    for design in CREATURE_ARCHETYPES:
        for motion in CREATURE_ACTIONS:
            prompt = image_prompt("相机", "快门", salient_features="青绿色、黄铜、镜头",
                                  archetype=design, action=motion)
            for required in (design, motion, "直立双足", "两条手臂、两只手、两条腿、两只脚",
                             "腕接手掌", "踝接脚掌", "不能代替手脚", "至少一只脚平稳着地",
                             "青绿色、黄铜、镜头"):
                assert required in prompt
            assert not any(word in motion for word in ("飞", "跳", "趴", "跑"))
    assert "双臂双手和双腿双脚完整" in STYLE_GUIDANCE
