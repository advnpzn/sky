import time
from collections import OrderedDict
from functools import wraps
from threading import BoundedSemaphore, Lock
from typing import Annotated

import apsw
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Path, Query
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from . import indexes
from .db import connect

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6)
api = APIRouter(prefix="/api/v1")


@app.middleware("http")
async def fresh(request, call_next):
    response = await call_next(request)
    immutable = request.url.path.startswith(
        "/sky-assets/"
    ) and response.status_code in (200, 206, 304)
    response.headers["Cache-Control"] = (
        "public, max-age=31536000, immutable" if immutable else "no-store"
    )
    return response


@app.exception_handler(apsw.Error)
async def unavailable(request, exc):
    return JSONResponse({"detail": "Archive unavailable or query too broad"}, 503)


expensive = BoundedSemaphore(2)


def bulk(fn):
    """Encode primitive rows in the synchronous handler, off the event loop."""

    @wraps(fn)
    def render(*args, **kwargs):
        if not expensive.acquire(timeout=0.4):
            raise HTTPException(503, "Archive busy", headers={"Retry-After": "1"})
        try:
            return JSONResponse(fn(*args, **kwargs))
        finally:
            expensive.release()

    return render


def connection():
    db = connect(readonly=True)
    deadline = time.monotonic() + 5
    db.set_progress_handler(lambda: time.monotonic() > deadline, 10000)
    db.row_trace = lambda cursor, values: dict(
        zip((c[0] for c in cursor.get_description()), values)
    )
    try:
        yield db
    finally:
        db.close()


DB = Annotated[apsw.Connection, Depends(connection)]
Hex = Annotated[str, Path(pattern="^~?[a-fA-F0-9]{6}$")]
Timestamp = Annotated[int, Query(ge=0, le=4102444800)]
Limit = Annotated[int, Query(ge=1, le=500)]
Search = Annotated[str, Query(max_length=64)]
SessionId = Annotated[int, Path(ge=1, le=9223372036854775807)]
Cursor = Annotated[int, Query(ge=0, le=9223372036854775807)]


def one(db, sql, args=()):
    row = db.execute(sql, args).fetchone()
    if not row:
        raise HTTPException(404, "No record")
    return row


def page(cursor, limit):
    rows = list(cursor)
    return {"items": rows[:limit], "more": len(rows) > limit}


@api.get("/health")
def health(db: DB):
    row = one(db, "SELECT ts,state FROM status")
    if row["state"] == "recording" and time.time() - row["ts"] > 20:
        row["state"] = "delayed"
    return row


@api.get("/history/availability")
def availability(db: DB, start: Timestamp = 0, end: Timestamp = 4102444800):
    return {
        **one(
            db,
            "SELECT (SELECT min(first) FROM sessions) AS first, ts AS last FROM status",
        ),
        "gaps": list(
            db.execute(
                "SELECT * FROM gaps WHERE start<? AND end>? ORDER BY start DESC LIMIT 500",
                (end, start),
            )
        ),
    }


def candidates(db, q, sessions=False):
    token = q.strip()
    if (
        len(token) < 3
        or not token.isascii()
        or "\0" in token
        or not indexes.ready(db, True)
    ):
        return "", []
    phrase = '"' + token.replace('"', '""') + '"'
    addresses = "SELECT rowid FROM sky_aircraft_fts WHERE sky_aircraft_fts MATCH ?"
    if not sessions:
        return f" AND rowid IN ({addresses})", [phrase]
    return (
        f""" AND s.id IN (SELECT rowid FROM sky_sessions_fts WHERE sky_sessions_fts MATCH ?
       UNION ALL SELECT b.id FROM aircraft c JOIN sessions b ON b.hex=c.hex
       WHERE c.rowid IN ({addresses}))""",
        [phrase, phrase],
    )


def search(q, fields):
    token = (
        "%" + q.strip().replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%"
    )
    return (
        (
            " AND (" + " OR ".join(f"{f} LIKE ? ESCAPE '!'" for f in fields) + ")",
            [token] * len(fields),
        )
        if q
        else ("", [])
    )


@api.get("/aircraft")
def aircraft(
    db: DB, q: Search = "", limit: Limit = 50, before: Cursor = 9223372036854775807
):
    where, params = search(q, ["hex", "type", "model", "reg", "operator"])
    extra, args = candidates(db, q)
    where += extra
    params += args
    return page(
        db.execute(
            f"SELECT rowid AS id,* FROM aircraft WHERE rowid<? {where} ORDER BY rowid DESC LIMIT ?",
            (before, *params, limit + 1),
        ),
        limit,
    )


@api.get("/aircraft/{code}")
def profile(db: DB, code: Hex):
    key = (code.lower(),)
    return {
        **one(db, "SELECT * FROM aircraft WHERE hex=?", key),
        **one(
            db,
            "SELECT max(highest) highest,max(fastest) fastest,max(last-first) longest FROM sessions WHERE hex=?",
            key,
        ),
        "frequency": list(
            db.execute(
                "SELECT first/86400*86400 ts,count(*) count FROM sessions WHERE hex=? GROUP BY 1 ORDER BY 1 DESC LIMIT 365",
                key,
            )
        ),
    }


FIELDS = "s.*,a.reg,a.type,a.model,a.military"
JOIN = "sessions s JOIN aircraft a USING(hex)"


@api.get("/flights")
def flights(
    db: DB,
    q: Search = "",
    start: Timestamp = 0,
    end: Timestamp = 4102444800,
    bounds: Annotated[str, Query(max_length=100)] = "",
    limit: Limit = 50,
    before: Cursor = 9223372036854775807,
):
    where, params = search(
        q, ["s.hex", "s.flight", "a.type", "a.reg", "s.operator", "a.model"]
    )
    extra, args = candidates(db, q, True)
    where += extra
    params += args
    if bounds:
        try:
            w, y, e, z = map(float, bounds.split(","))
            if not (-180 <= w <= 180 and -180 <= e <= 180 and -90 <= y <= z <= 90):
                raise ValueError
        except ValueError:
            raise HTTPException(422, "Expected west,south,east,north") from None
        lon = "p.lon BETWEEN ? AND ?" if w <= e else "(p.lon>=? OR p.lon<=?)"
        where += f""" AND EXISTS(SELECT 1 FROM points p WHERE p.session=s.id AND p.ts>=?
         AND p.ts<? AND p.lat BETWEEN ? AND ? AND {lon})"""
        params.extend([start, end, y, z, w, e])
    if end < 4102444800:
        # IDs are allocated by the chronological recorder. Keep the exact
        # overlap predicate for sessions that cross the requested start.
        last = db.execute(
            "SELECT id FROM sessions WHERE first<? ORDER BY first DESC,id DESC LIMIT 1",
            (end,),
        ).fetchone()
        if last:
            before = min(before, last["id"] + 1)
        else:
            return {"items": [], "more": False}
    return page(
        db.execute(
            f"""SELECT {FIELDS} FROM {JOIN} WHERE s.id<? AND s.last>=? AND s.first<? {where}
        ORDER BY s.id DESC LIMIT ?""",
            (before, start, end, *params, limit + 1),
        ),
        limit,
    )


@api.get("/aircraft/{code}/sessions")
def sightings(
    db: DB, code: Hex, before: Cursor = 9223372036854775807, limit: Limit = 50
):
    return page(
        db.execute(
            f"SELECT {FIELDS} FROM {JOIN} WHERE s.hex=? AND s.id<? ORDER BY s.id DESC LIMIT ?",
            (code.lower(), before, limit + 1),
        ),
        limit,
    )


@api.get("/flights/{sid}")
def session(db: DB, sid: SessionId):
    return {
        **one(db, f"SELECT {FIELDS} FROM {JOIN} WHERE s.id=?", (sid,)),
        "events": list(
            db.execute(
                "SELECT * FROM events WHERE session=? ORDER BY ts LIMIT 500", (sid,)
            )
        ),
    }


@api.get("/flights/{sid}/track")
@bulk
def track(db: DB, sid: SessionId, after: Timestamp = 0):
    return page(
        db.execute(
            "SELECT * FROM points WHERE session=? AND ts>? ORDER BY ts LIMIT 5001",
            (sid, after),
        ),
        5000,
    )


@api.get("/playback")
@bulk
def playback(
    db: DB, start: Timestamp, end: Timestamp, after: Timestamp = 0, sid: Cursor = 0
):
    if not 0 < end - start <= 900:
        raise HTTPException(422, "Choose up to 15 minutes")
    return page(
        db.execute(
            """SELECT p.*,s.hex,s.flight,a.type,a.reg,s.operator,a.military FROM points p
      JOIN sessions s ON s.id=p.session JOIN aircraft a USING(hex)
      WHERE p.ts>=? AND p.ts<? AND (p.ts,p.session)>(?,?) ORDER BY p.ts,p.session LIMIT 10001""",
            (start, end, after, sid),
        ),
        10000,
    )


_summaries = OrderedDict()
_summary_lock = Lock()


@api.get("/statistics/summary")
@bulk
def summary(db: DB, start: Timestamp = 0, end: Timestamp = 4102444800):
    key = (db.filename, start, end)
    with _summary_lock:
        hit = _summaries.get(key)
        if hit and hit[0] > time.monotonic():
            return hit[1]
        with db:
            result = _summary(db, start, end)
        if db.filename:
            _summaries[key] = (time.monotonic() + 15, result)
            if len(_summaries) > 32:
                _summaries.popitem(last=False)
        return result


def _summary(db, start, end):
    if (
        start == 0
        and indexes.ready(db)
        and not db.execute(
            "SELECT 1 FROM sessions WHERE first>=? LIMIT 1", (end,)
        ).fetchone()
    ):
        result = one(
            db,
            """SELECT coalesce(sum(n),0) sessions,count(*) aircraft,max(highest) highest,
                    max(fastest) fastest,max(longest) longest FROM sky_counts""",
        )
        for key, col in [("types", "type"), ("registrations", "reg")]:
            result[key] = list(
                db.execute(f"""SELECT {col} name,sum(n) count FROM sky_counts JOIN aircraft USING(hex)
              WHERE {col} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC,1 DESC LIMIT 10""")
            )
        for key in ("operators", "altitudes"):
            result[key] = list(
                db.execute(
                    "SELECT name,n count FROM sky_ranks WHERE kind=? AND n>0 ORDER BY n DESC,name DESC LIMIT 10",
                    (key,),
                )
            )
        return result
    args = (start, end)
    result = one(
        db,
        """SELECT count(*) sessions,count(distinct hex) aircraft,max(highest) highest,
       max(fastest) fastest,max(last-first) longest FROM sessions WHERE first>=? AND first<?""",
        args,
    )
    for key, col in [
        ("types", "a.type"),
        ("operators", "s.operator"),
        ("registrations", "a.reg"),
        ("altitudes", "cast(s.highest/5000 as integer)*5000"),
    ]:
        result[key] = list(
            db.execute(
                f"""SELECT {col} name,count(*) count FROM {JOIN}
        WHERE s.first>=? AND s.first<? AND {col} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC,1 DESC LIMIT 10""",
                args,
            )
        )
    return result


@api.get("/statistics/traffic")
def traffic(db: DB, start: Timestamp = 0, end: Timestamp = 4102444800):
    period = 3600 if end - start <= 31 * 86400 else 86400
    return list(
        db.execute(
            """SELECT ts,peak,round(rates/nullif(readings,0),1) rate,samples FROM rollups
        WHERE period=? AND ts>=? AND ts<? ORDER BY ts DESC LIMIT 5000""",
            (period, start - start % period, end),
        )
    )


@api.get("/statistics/receiver")
def receiver(db: DB, start: Timestamp = 0, end: Timestamp = 4102444800):
    return list(
        db.execute(
            "SELECT * FROM samples WHERE ts>=? AND ts<? ORDER BY ts DESC LIMIT 360",
            (start, end),
        )
    )


@api.get("/statistics/coverage")
@bulk
def coverage(db: DB, start: Timestamp = 0, end: Timestamp = 4102444800):
    if start or end != 4102444800:
        with db:
            return _coverage(db, start, end)
    return list(
        db.execute(
            "SELECT cell_lat/20.0 lat,cell_lon/20.0 lon,hits FROM coverage ORDER BY hits DESC LIMIT 20000"
        )
    )


def _coverage(db, start, end):
    from collections import Counter

    counts = Counter()
    first = (start + 86399) // 86400 * 86400
    last = end // 86400 * 86400
    if indexes.ready(db):
        progress = one(db, "SELECT point_ts FROM sky_derived")
        last = min(last, progress["point_ts"] // 86400 * 86400)
    else:
        last = 0
    ranges = [(start, end)]
    if first < last:
        for r in db.execute(
            "SELECT y,x,sum(hits) hits FROM sky_cells WHERE day>=? AND day<? GROUP BY y,x",
            (first, last),
        ):
            counts[(r["y"], r["x"])] = r["hits"]
        ranges = [(start, first), (last, end)]
    for a, b in ranges:
        for r in db.execute(
            "SELECT lat,lon FROM points WHERE ts>=? AND ts<? AND lat IS NOT NULL AND lon IS NOT NULL",
            (a, b),
        ):
            counts[(round(r["lat"] * 20), round(r["lon"] * 20))] += 1
    return [
        {"lat": y / 20, "lon": x / 20, "hits": n}
        for (y, x), n in counts.most_common(20000)
    ]


@api.get("/history/days")
def days(db: DB, start: Timestamp, end: Timestamp):
    if not 0 < end - start <= 366 * 86400:
        raise HTTPException(422, "Choose up to 366 days")
    return list(
        db.execute(
            """SELECT first/86400*86400 ts,count(*) sessions FROM sessions
        WHERE first>=? AND first<? GROUP BY 1 ORDER BY 1""",
            (start, end),
        )
    )


@api.get("/statistics/outages")
def outages(db: DB, start: Timestamp, end: Timestamp):
    period = one(db, "SELECT (SELECT min(ts) FROM samples) first,ts last FROM status")
    start = max(start, period["first"] or start)
    end = min(end, period["last"])
    if start >= end:
        return {"seconds": 0, "span": 0, "gaps": 0, "recent": []}
    stats = one(
        db,
        """SELECT count(*) gaps,coalesce(sum(min(end,?)-max(start,?)),0) seconds
        FROM gaps WHERE start<? AND end>?""",
        (end, start, end, start),
    )

    stats["span"] = end - start
    stats["recent"] = list(
        db.execute(
            "SELECT max(start,?) start,min(end,?) end FROM gaps WHERE start<? AND end>? ORDER BY start DESC LIMIT 20",
            (start, end, end, start),
        )
    )
    return stats


@api.get("/aircraft/{code}/photo")
def aircraft_photo(db: DB, code: Hex):
    from .photos import photo

    one(db, "SELECT hex FROM aircraft WHERE hex=?", (code.lower(),))
    try:
        item = (
            photo(code.upper(), int(time.time() // 3600))
            if not code.startswith("~")
            else None
        )
    except BlockingIOError:
        raise HTTPException(429, "Try again later") from None
    return {"photos": [item] if item else []}


@api.get("/history/next")
def next_point(db: DB, after: Timestamp):
    return one(db, "SELECT min(ts) ts FROM points WHERE ts>?", (after,))


app.include_router(api)
