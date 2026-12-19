import json

import pytest

from app.core.database import SessionLocal
from app.living.biped import design, saved_design
from app.models.models import Character, CharacterCourtyardMesh
from app.services.model_client import ModelClient
from app.services.parsers import RecognizedObject


@pytest.mark.parametrize("label,features,form", [
    ("旅行相机", "金属青绿机身，橙色快门", "camera"),
    ("马克杯", "天蓝色陶瓷，白色圆点", "cup"),
    ("日记本", "紫色封皮，黄色星星", "pages"),
    ("台灯", "绿条纹灯罩", "lamp"),
    ("书包", "蓝色格纹布", "bag"),
    ("薄荷盆栽", "绿色叶片", "plant"),
    ("红苹果", "红色", "fruit"),
    ("星云仪", "银色金属，球形", "other"),
])
def test_create_reread_and_rename(client, png_header, monkeypatch, parse_sse, label, features, form):
    monkeypatch.setattr(ModelClient, "recognize", lambda *_: [RecognizedObject(label, "初始颜色")])
    photo = client.post("/api/v1/photos", files={"file": ("new.png", png_header, "image/png")}).json()
    req = {"object_id": photo["objects"][0]["id"], "visual_features": features}
    events = parse_sse(client.post("/api/v1/characters", json=req).text)
    result = next(data for event, data in events if event == "done")
    shape = result["biped"]
    assert shape["form"] == form and shape == design(label, features)
    with SessionLocal() as session:
        row = session.get(Character, result["id"])
        assert row.biped == shape
        assert session.get(CharacterCourtyardMesh, row.id) is None
    url = f"/api/v1/characters/{result['id']}"
    assert client.get(url).json()["biped"] == shape
    assert client.patch(url, json={"name": "新名字"}).json()["biped"] == shape
    assert "generation_brief_json" not in result
    space = client.post("/api/v1/living/spaces", json={
        "scene_type": "home", "mode": "private", "companion_id": str(result["id"])})
    assert space.status_code == 201
    assert space.json()["avatar3d"]["biped"] == shape


def test_legacy_and_malformed_design_never_leak_extra_fields():
    spec = design("杯子", "天蓝色，白色圆点，瓷质")
    assert (spec["body"], spec["accent"], spec["pattern"], spec["material"]) == (
        "#69adde", "#eee9df", "dot", "gloss")
    assert saved_design(json.dumps({"biped": {**spec, "private": "secret"}})) == spec
    for bad in (None, "[]", "not-json", '{"version":"photo-features-concept-v3"}',
                json.dumps({"biped": {**spec, "body": "url(private)"}}),
                json.dumps({"biped": {**spec, "form": []}})):
        assert saved_design(bad) is None


def test_local_preview_examples_are_current_designs():
    from pathlib import Path

    path = Path(__file__).resolve().parents[2] / "frontend/app/local-biped/examples.json"
    if not path.is_file():
        pytest.skip("local preview not in backend-only checkout")
    for item in json.loads(path.read_text(encoding="utf-8")):
        assert design(item["name"], item["features"]) == item["design"]
