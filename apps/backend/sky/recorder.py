import json
import logging
import re
import shutil
import time

import apsw

from . import indexes
from .db import FEED, GIB, ROOT, connect

log = logging.getLogger(__name__)


def record(db, ts, a):
    code = str(a.get("hex", "")).lower()
    if not re.fullmatch("~?[a-f0-9]{6}", code) or (a.get("seen") or 0) > 10:
        return
    callsign = (a.get("flight") or "").strip().upper() or None
    op = a.get("ownOp") or a.get("operator")
    reg = a.get("r") or a.get("reg")
    kind = a.get("t")
    model = a.get("desc") or a.get("model")
    flags = a.get("dbFlags")
    mil = (flags & 1) if isinstance(flags, int) else None
    prev = db.execute(
        """SELECT s.id,s.last,a.reg,a.type,a.model,a.operator,a.military
        FROM sessions s JOIN aircraft a USING(hex) WHERE s.hex=? ORDER BY s.id DESC LIMIT 1""",
        (code,),
    ).fetchone()
    fresh = not prev or ts - prev[1] >= 900
    metadata = (reg, kind, model, op, mil)
    if not fresh and all(v is None or v == old for v, old in zip(metadata, prev[2:])):
        db.execute("UPDATE aircraft SET last=? WHERE hex=?", (ts, code))
    else:
        db.execute(
            """INSERT INTO aircraft VALUES(?,?,?,?,?,?,?,?,?)
            ON CONFLICT(hex) DO UPDATE SET last=excluded.last,sightings=sightings+excluded.sightings,
            reg=coalesce(excluded.reg,reg), type=coalesce(excluded.type,type),model=coalesce(excluded.model,model),
            operator=coalesce(excluded.operator,operator),military=coalesce(excluded.military,military)""",
            (code, ts, ts, int(fresh), reg, kind, model, op, mil),
        )
    if fresh:
        db.execute("INSERT INTO sessions(hex,first,last) VALUES(?,?,?)", (code, ts, ts))
        sid = db.last_insert_rowid()
    else:
        sid = prev[0]

    def event(kind, detail=None):
        db.execute("INSERT INTO events VALUES(?,?,?,?)", (sid, ts, kind, detail))

    if fresh:
        event("Detected")
    elif ts - prev[1] > 60:
        db.execute(
            "INSERT INTO events VALUES(?,?,?,NULL)", (sid, prev[1] + 60, "Signal lost")
        )
        event("Reacquired")
    alt = a.get("alt_baro", a.get("altitude", a.get("alt_geom")))
    gs = a.get("gs")
    numeric = alt if isinstance(alt, (int, float)) else None
    lat, lon = a.get("lat"), a.get("lon")
    if (
        lat is None
        or lon is None
        or not (-90 <= lat <= 90 and -180 <= lon <= 180)
        or (a.get("seen_pos") or 0) > 15
    ):
        lat = lon = None
    source = (
        "mlat"
        if "lat" in (a.get("mlat") or [])
        else "tisb"
        if "lat" in (a.get("tisb") or [])
        else a.get("type") or "adsb"
    )
    values = (
        lat,
        lon,
        alt,
        gs,
        a.get("track"),
        a.get("baro_rate", a.get("geom_rate")),
        a.get("squawk"),
    )
    last = db.execute(
        "SELECT lat,lon,alt,gs,track,rate,squawk,ts FROM points WHERE session=? ORDER BY ts DESC LIMIT 1",
        (sid,),
    ).fetchone()
    changed = not last or last[:7] != values
    db.execute(
        """UPDATE sessions SET last=?,flight=coalesce(?,flight),operator=coalesce(?,operator),
      highest=CASE WHEN highest IS NULL OR ?>highest THEN ? ELSE highest END,
      fastest=CASE WHEN fastest IS NULL OR ?>fastest THEN ? ELSE fastest END,
      positions=positions+? WHERE id=?""",
        (
            ts,
            callsign,
            op,
            numeric,
            numeric,
            gs,
            gs,
            int(changed and lat is not None),
            sid,
        ),
    )
    if not changed:
        return
    if (
        last
        and last[2] is not None
        and alt is not None
        and (last[2] == "ground") != (alt == "ground")
    ):
        event("Ground" if alt == "ground" else "Airborne")
    if values[6] in ("7500", "7600", "7700") and (not last or last[6] != values[6]):
        event("Squawk", values[6])
    db.execute(
        "INSERT INTO points VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        (sid, ts, *values, a.get("rssi"), source),
    )
    if lat is not None:
        db.execute(
            """INSERT INTO coverage VALUES(?,?,1) ON CONFLICT DO UPDATE SET hits=hits+1""",
            (round(lat * 20), round(lon * 20)),
        )


def ingest(db, frame):
    ts = int(frame["now"])
    last = db.execute("SELECT ts FROM status").get
    if ts <= last:
        return
    if last and ts - last > 20:
        db.execute("INSERT INTO gaps VALUES(?,?)", (last, ts))
    active = 0
    for item in frame["aircraft"]:
        if not isinstance(item, dict):
            continue
        record(db, ts, item)
        if (item.get("seen") or 0) < 60:
            active += 1
    if ts // 10 > last // 10:
        try:
            stats = json.loads((FEED / "stats.json").read_bytes())["last1min"]
            rate = stats["messages"] / max(1, stats["end"] - stats["start"])
            # Network-only readsb counts messages without local SDR power data.
            local = stats.get("local") or {}
        except (OSError, ValueError, KeyError):
            rate, local = None, {}
        db.execute(
            "INSERT INTO samples VALUES(?,?,?,?,?)",
            (ts, active, rate, local.get("signal"), local.get("noise")),
        )
        for period in [3600, 86400]:
            db.execute(
                """INSERT INTO rollups VALUES(?,?,?,1,?,?) ON CONFLICT DO UPDATE SET peak=max(peak,excluded.peak),
             samples=samples+1,rates=rates+excluded.rates,readings=readings+excluded.readings""",
                (period, ts - ts % period, active, rate or 0, int(rate is not None)),
            )
    db.execute("UPDATE status SET ts=?, state='recording'", (ts,))


def pause(free, paused):
    return free < (20 if paused else 10) * GIB


def run():
    fresh = not (ROOT / "sky.db").exists()
    db = connect()
    if fresh:
        indexes.install(db)
        indexes.advance(db)
    last_report = 0
    paused = db.execute("SELECT state FROM status").get == "paused"
    while True:
        start = time.monotonic()
        free = shutil.disk_usage(ROOT).free
        if free < 50 * GIB and int(time.time()) % 300 == 0:
            log.warning("Low archive space: %d GiB", free // GIB)
        if pause(free, paused):
            if not paused:
                db.execute("UPDATE status SET state='paused'")
            paused = True
            time.sleep(60)
            continue
        paused = False
        try:
            frame = json.loads((FEED / "aircraft.json").read_bytes())
            with db:
                ingest(db, frame)
        except (OSError, ValueError, KeyError, TypeError):
            log.exception("Decoder observation unavailable")
        try:
            # Yield to the next observation even during a large rebuild.
            while time.monotonic() - start < 0.35 and indexes.advance(db):
                pass
            if time.time() - last_report >= 60:
                from .diagnostics import sample

                sample(ROOT, time.monotonic() - start)
                last_report = time.time()
        except (apsw.Error, OSError, RuntimeError):
            log.exception("Archive maintenance deferred")
        time.sleep(max(0.05, 1 - time.monotonic() + start))


if __name__ == "__main__":
    run()
