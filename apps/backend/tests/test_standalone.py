from fastapi import FastAPI
from fastapi.testclient import TestClient

from sky.standalone import mount_web


def test_standalone_routes(tmp_path):
    feed = tmp_path / "feed"
    feed.mkdir()
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("Sky")
    (feed / "receiver.json").write_text('{"lat":12,"lon":78}')
    (feed / "private.json").write_text("private")
    app = FastAPI()

    @app.get("/api/v1/health")
    def health():
        return {"state": "recording"}

    mount_web(app, dist, feed)
    with TestClient(app) as client:
        assert client.get("/").text == "Sky"
        assert client.get("/api/v1/health").json()["state"] == "recording"
        assert client.get("/data/aircraft.json").status_code == 503
        (feed / "aircraft.json").write_text('{"aircraft":[]}')
        assert client.get("/data/aircraft.json").json()["aircraft"] == []
        assert client.get("/data/receiver.json").json() == {"refresh": 1000}
        assert client.get("/data/private.json").status_code == 404
        assert client.get("/sky.db").status_code == 404
