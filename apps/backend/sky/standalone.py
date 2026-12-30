"""Serve the built Sky client, live data and archive on one local port."""

import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles


def mount_web(app: FastAPI, dist: Path, feed: Path):
    # Serve the specific live snapshot only. Decoder directories may also
    # contain station coordinates, configuration and unrelated receiver files.
    @app.get("/data/aircraft.json")
    def aircraft():
        path = feed / "aircraft.json"
        if not path.is_file():
            raise HTTPException(503, "Waiting for the decoder")
        return FileResponse(path, media_type="application/json")

    @app.get("/data/receiver.json")
    def receiver():
        return {"refresh": 1000}

    # Register the catch-all last so API and data routes take precedence.
    app.mount("/", StaticFiles(directory=dist, html=True))


if __name__ == "__main__":
    import uvicorn

    from .api import app
    from .db import FEED

    web = Path(__file__).resolve().parents[2] / "sky" / "dist"
    mount_web(app, Path(os.getenv("SKY_WEB", web)), FEED)
    uvicorn.run(
        app,
        host=os.getenv("SKY_HOST", "127.0.0.1"),
        port=int(os.getenv("SKY_PORT", "8787")),
        limit_concurrency=24,
        access_log=False,
    )
