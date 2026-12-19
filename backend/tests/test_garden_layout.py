"""The 3D shared courtyard uses the existing layout and tree actions."""

from uuid import uuid4

import pytest
from sqlalchemy import create_engine

from app.living.rules import LivingError
from app.living.store import LivingStore


def test_shared_courtyard_survives_reopening_and_rejects_stale_writes(tmp_path):
    url = f"sqlite:///{tmp_path / 'courtyard.db'}"
    clock = [1234]
    engine = create_engine(url)
    store = LivingStore(engine, lambda: clock[0])
    store.initialize()
    sid = store.create_space("alice", str(uuid4()), "home", "shared")["id"]

    def save(revision, action, **fields):
        return store.execute("alice", sid, str(uuid4()), revision, dict(action=action, **fields))

    try:
        tree = save(0, "place", kind="tree", x=.6, y=.15)["items"][0]["id"]
        save(1, "care", item_id=tree)
        bench = save(2, "place", kind="bench", x=.25, y=.16)["items"][1]["id"]
        save(3, "move", item_id=bench, x=.89, y=.54)
        with pytest.raises(LivingError) as stale:
            save(3, "place", kind="tree", x=.25, y=.16)
        assert stale.value.code == "conflict"
        save(4, "store", item_id=bench)
        save(5, "restore", item_id=bench, x=.25, y=.16)
        assert save(6, "undo")["items"][1]["stored"] is True
        save(7, "restore", item_id=bench, x=.25, y=.16)
    finally:
        engine.dispose()

    clock[0] += 3600
    engine = create_engine(url)
    try:
        store = LivingStore(engine, lambda: clock[0])
        store.initialize()
        snapshot = store.read_space("alice", sid)
        assert snapshot["revision"] == 8
        sapling, seat = snapshot["items"]
        assert sapling["id"] == tree and sapling["growth_seconds"] == 3600
        assert seat["id"] == bench and not seat["stored"]
        assert (seat["x"], seat["y"]) == (.25, .16)
        with pytest.raises(LivingError) as denied:
            store.read_space("bob", sid)
        assert denied.value.code == "not_found"
    finally:
        engine.dispose()


def test_free_lawn_coordinates_survive_restore_and_database_reopen(tmp_path):
    url = f"sqlite:///{tmp_path / 'free-lawn.db'}"
    engine = create_engine(url)
    try:
        store = LivingStore(engine, lambda: 1000)
        store.initialize()
        sid = store.create_space("alice", str(uuid4()), "home", "shared")["id"]

        def save(revision, action, **fields):
            return store.execute("alice", sid, str(uuid4()), revision, dict(action=action, **fields))

        seat = save(0, "place", kind="bench", x=.6847, y=.1918)["items"][0]["id"]
        save(1, "move", item_id=seat, x=.6698, y=.1771)
        save(2, "store", item_id=seat)
        save(3, "restore", item_id=seat, x=.6982, y=.1876)
    finally:
        engine.dispose()
    engine = create_engine(url)
    try:
        store = LivingStore(engine, lambda: 1050)
        store.initialize()
        item = store.read_space("alice", sid)["items"][0]
        assert (item["id"], item["x"], item["y"], item["stored"]) == (seat, .6982, .1876, False)
    finally:
        engine.dispose()


def test_crowded_home_keeps_every_tree_and_atmosphere_by_id(tmp_path):
    url = f"sqlite:///{tmp_path / 'shared-yard.db'}"
    engine = create_engine(url)
    try:
        store = LivingStore(engine, lambda: 1200)
        store.initialize()
        sid = store.create_space("alice", str(uuid4()), "home", "shared")["id"]

        def save(revision, action, **fields):
            return store.execute("alice", sid, str(uuid4()), revision, dict(action=action, **fields))

        for i in range(13):
            result = save(i, "place", kind="tree", x=.6, y=.15)
        ids = [item["id"] for item in result["items"]]
        save(13, "care", item_id=ids[11])
        save(14, "store", item_id=ids[12])
        save(15, "atmosphere", weather="rain")
        save(16, "atmosphere", weather="quiet")
    finally:
        engine.dispose()
    engine = create_engine(url)
    try:
        store = LivingStore(engine, lambda: 4800)
        store.initialize()
        state = store.read_space("alice", sid)
        assert state["revision"] == 17
        assert [item["id"] for item in state["items"]] == ids
        assert state["items"][11]["growth_seconds"] == 3600
        assert state["items"][12]["stored"]
        assert state["atmosphere"] == {"rain": True, "sound": False}
        restored = store.execute("alice", sid, str(uuid4()), 17, {"action": "undo"})
        assert restored["atmosphere"] == {"rain": True, "sound": True}
    finally:
        engine.dispose()
