import json
from types import SimpleNamespace

from PIL import Image, ImageDraw

from app.core.database import SessionLocal
from app.living.biped import design, saved_design
from app.living import biped_art
from app.models.models import Character
from app.services.model_client import ModelClient
from app.services.parsers import RecognizedObject


def sample(tmp_path, monkeypatch, color="#ee91ae"):
    monkeypatch.setattr(biped_art, "get_settings", lambda: SimpleNamespace(upload_dir=tmp_path))
    path = "characters/" + "a"*32 + ".png"
    (tmp_path / "characters").mkdir(exist_ok=True)
    image = Image.new("RGB", (160, 160), "#383746")
    draw = ImageDraw.Draw(image)
    draw.ellipse((60, 15, 100, 51), "#f4c7ac")
    draw.rectangle((52, 51, 108, 99), color)
    for x in (65, 95):
        draw.rectangle((x-4, 100, x+4, 146), "#ab8691")
    image.save(tmp_path / path)
    return path


def test_generated_illustration_reaches_character_and_world(tmp_path, monkeypatch, client, png_header, parse_sse):
    path = sample(tmp_path, monkeypatch)
    monkeypatch.setattr(ModelClient, "recognize", lambda *_: [
        RecognizedObject("香水瓶", "淡粉色方形玻璃瓶身，顶部银色金属圆柱瓶盖")])
    monkeypatch.setattr(ModelClient, "generate_image", lambda *args, **kwargs: path)
    response = client.post("/api/v1/photos", files={"file": ("new.png", png_header, "image/png")})
    result = client.post("/api/v1/characters", json={"object_id": response.json()["objects"][0]["id"]})
    character = next(value for event, value in parse_sse(result.text) if event == "done")
    spec = character["biped"]
    assert (spec["form"], spec["shape"], spec["material"]) == ("bottle", "box", "gloss")
    assert spec["art"]["core"] == "#ee91ae" and spec["art"]["limb"] == "#ab8691"
    assert path not in json.dumps(spec)
    with SessionLocal() as session:
        row = session.get(Character, character["id"])
        assert json.loads(row.generation_brief_json)["biped"] == spec
        assert row.image_path == path
    assert client.get(f"/api/v1/characters/{character['id']}").json()["biped"] == spec
    space = client.post("/api/v1/living/spaces", json={
        "scene_type": "home", "mode": "private", "companion_id": str(character["id"])})
    assert space.json()["avatar3d"]["biped"] == spec


def test_same_prompt_distinct_illustrations_and_old_record(tmp_path, monkeypatch):
    path = sample(tmp_path, monkeypatch)
    original = design("香水瓶", "粉色方形玻璃瓶身，顶部金属圆柱瓶盖")
    brief = json.dumps(dict(biped=original, object_label="香水瓶", visual_features="粉色方形玻璃瓶身，顶部金属圆柱瓶盖"))
    before = (tmp_path/path).read_bytes()
    adapted = saved_design(brief, path)
    assert adapted["art"]["core"] == "#ee91ae" and adapted["shape"] == "box"
    assert json.loads(brief)["biped"] == original and (tmp_path/path).read_bytes() == before
    sample(tmp_path, monkeypatch, "#5588ab")
    assert saved_design(brief, path)["art"]["core"] == "#5588ab"
    assert saved_design("{}", path) is None


def test_invalid_or_absent_reference_keeps_valid_rig(tmp_path, monkeypatch):
    path = sample(tmp_path, monkeypatch)
    source = tmp_path / path
    spec = design("书", "蓝色")
    invalid = json.dumps({"biped": {**spec, "art": {"family": "cub", "head": 999, "cheek": "url(x)"}}})
    for ref in (None, "../" + path, str(source), "characters/bad.png"):
        assert saved_design(invalid, ref) == spec
    source.write_bytes(b"bad")
    assert saved_design(invalid, path) == spec
    Image.new("RGB", (160, 160), "white").save(source)
    assert saved_design(invalid, path) == spec
    assert biped_art.validate_art({"family": []}) is None

def test_eye_cues_require_two_marks_and_are_bounded(tmp_path, monkeypatch):
    path = sample(tmp_path, monkeypatch)
    source = tmp_path / path
    assert "eyes" not in biped_art.illustration(path, "小兽")
    with Image.open(source) as original:
        drawing = original.copy()
    for x in (73, 87):
        ImageDraw.Draw(drawing).ellipse((x-2, 30, x+2, 35), "#442923")
    drawing.save(source)
    art = biped_art.illustration(path, "小兽")
    assert 76 <= art["eyes"] <= 122 and art["iris"] == "#442923"
    assert "eyes" not in biped_art.validate_art({**art, "iris": "bad"})
    assert biped_art.validate_art({**art, "secret": "private"}) == art
