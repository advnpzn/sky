import apsw
import pytest
from fastapi.testclient import TestClient

from sky import alerts, api, diagnostics, indexes, recorder
from sky.db import GIB, connect
from sky.standalone import mount_web


def setup(tmp_path, monkeypatch):
    db = connect(tmp_path)
    monkeypatch.setattr(recorder, "FEED", tmp_path)
    monkeypatch.setattr(api, "connect", lambda readonly: connect(tmp_path, readonly))
    monkeypatch.setattr(
        "sky.db.shutil.disk_usage", lambda root: type("Usage", (), {"free": 60 * GIB})
    )
    return db, TestClient(api.app)


def add(db, ts, **attrs):
    a = {
        "hex": "abcdef",
        "lat": 12.5,
        "lon": 79.5,
        "flight": "SKY_123",
        "ownOp": "Example",
        "r": "VT-%Q",
        "t": "A320",
        "alt_baro": 34000,
        "gs": 420,
        **attrs,
    }
    with db:
        recorder.ingest(db, {"now": ts, "aircraft": [a]})


def test_migration_and_search(tmp_path, monkeypatch):
    db, c = setup(tmp_path, monkeypatch)
    add(db, 100)
    add(db, 102, hex="ab1234", lat=0, lon=-179)
    add(db, 1000, alt_baro=15000)
    add(db, 90000, lat=13, flight="QAZ")

    def get(path, **kw):
        r = c.get("/api/v1/" + path, params=kw)
        assert r.status_code == 200, r.text
        return r.json()

    def compare():
        api._summaries.clear()
        return [
            get(p, q=q, limit=1)
            for p in ["flights", "aircraft"]
            for q in [
                "ab",
                "%",
                "_",
                "T-%",
                "_123",
                "VT-",
                "example",
                "320",
                "ZZZZ",
                'A"B',
                "abCDef",
            ]
        ] + [
            get("statistics/summary"),
            get("statistics/coverage", start=1, end=91000),
            get("statistics/summary", start=99, end=250),
        ]

    before = compare()
    snapshot = indexes.manage("prepare", tmp_path)
    assert (
        apsw.Connection(snapshot, flags=apsw.SQLITE_OPEN_READONLY).pragma(
            "integrity_check"
        )
        == "ok"
    )
    assert indexes.advance(db, 1)
    db.close()
    db = connect(tmp_path)
    assert before == compare()
    while indexes.advance(db, 1):
        pass
    assert indexes.ready(db)
    assert before == compare()
    assert len(get("flights", bounds="179,-1,-178,1")["items"]) == 1
    assert not get("flights", bounds="1,2,3,4")["items"]
    assert c.get("/api/v1/flights?bounds=nan,0,0,1").status_code == 422
    assert get("history/days", start=0, end=100000)[1]["sessions"] == 1
    assert get("statistics/outages", start=0, end=100000)["gaps"] == 2
    add(db, 90001, flight="New123", r="VX-NEW", alt_baro=42000, gs=450, ownOp="Other")
    add(db, 93000, hex="000001", flight="NEW456", r="VX-NEW")
    assert len(get("flights", q="new")["items"]) == 4
    assert get("flights", q="NEW123")["items"][0]["flight"] == "NEW123"
    assert get("aircraft", q="VX-")["items"]
    after = compare()
    assert after[-3]["highest"] == 42000
    n = db.execute("select count(*) from points").get
    indexes.manage("rebuild", tmp_path)
    while indexes.advance(db, 2):
        pass
    assert after == compare()
    indexes.manage("remove", tmp_path)
    assert db.pragma("user_version") == 1 and not indexes.enabled(db)
    assert after == compare()
    assert db.execute("select count(*) from points").get == n
    assert db.pragma("integrity_check") == "ok"
    diagnostics.sample(tmp_path, 0.1)
    assert diagnostics.report(tmp_path)["last_cycle_ms"] == 100


def test_safeguards(tmp_path, monkeypatch):
    db, c = setup(tmp_path, monkeypatch)
    monkeypatch.setattr(
        "sky.db.shutil.disk_usage", lambda root: type("Usage", (), {"free": GIB})
    )
    with pytest.raises(RuntimeError):
        indexes.manage("prepare", tmp_path)
    assert not indexes.enabled(db)
    assert c.get("/api/v1/diagnostics").status_code == 404
    add(db, 100)
    seen = {}
    for t, expect in [(100, True), (101, False), (180, False), (300, True)]:
        add(db, t)
        assert bool(alerts.scan(db, {"VT-%Q"}, seen, t, 120)) == expect


def test_cache_headers(tmp_path, monkeypatch):
    _db, c = setup(tmp_path, monkeypatch)
    from fastapi import FastAPI

    server = FastAPI()
    server.middleware("http")(api.fresh)
    (tmp_path / "sky-assets").mkdir()
    for name in (
        "sky-assets/index-12345678.js",
        "index.html",
        "sky-worker.js",
        "sky-config.json",
    ):
        (tmp_path / name).write_text("test")
    mount_web(server, tmp_path, tmp_path)
    with TestClient(server) as client:
        assert (
            "immutable"
            in client.get("/sky-assets/index-12345678.js").headers["cache-control"]
        )
        for path in [
            "/",
            "/sky-worker.js",
            "/sky-config.json",
            "/sky-assets/missing.js",
        ]:
            assert client.get(path).headers["cache-control"] == "no-store"
    assert c.get("/api/v1/health").headers["cache-control"] == "no-store"


def test_recording_continues_during_coverage_backfill(tmp_path, monkeypatch):
    db, _ = setup(tmp_path, monkeypatch)
    for ts in range(1000, 1101):
        add(db, ts, lat=12 + ts / 100000)
    indexes.manage("prepare", tmp_path)
    extra = 0
    while indexes.advance(db, 4):
        extra += 1
        add(db, 1101 + extra, lat=13 + extra / 100000)
        if extra == 2:
            db.close()
            db = connect(tmp_path)
    assert indexes.ready(db)
    assert db.execute("select sum(hits) from sky_cells").get == 101 + extra
    indexes.manage("remove", tmp_path)
    assert db.execute("select count(*) from points").get == 101 + extra


def test_webhook_exhaustion_without_network(tmp_path, monkeypatch):
    import json
    from types import SimpleNamespace

    db, _ = setup(tmp_path, monkeypatch)
    add(db, 1000)
    attempts = []
    now = 1000

    class Stop(Exception):
        pass

    def sleep(n):
        nonlocal now
        now += n
        if now > 1190:
            raise Stop

    def fail(url, item):
        attempts.append((now, item["id"]))
        return False

    monkeypatch.setattr(alerts, "ROOT", tmp_path)
    monkeypatch.setattr(alerts, "deliver", fail)
    monkeypatch.setattr(alerts, "time", SimpleNamespace(time=lambda: now, sleep=sleep))
    monkeypatch.setenv("SKY_WEBHOOK", "https://example.invalid/test")
    monkeypatch.setenv("SKY_WATCH", "SKY_123")
    with pytest.raises(Stop):
        alerts.run()
    assert [n for n, _ in attempts] == [1000, 1005, 1035, 1155]
    assert len({i for _, i in attempts}) == 1
    assert json.loads((tmp_path / "alerts.json").read_text())["queue"] == []
