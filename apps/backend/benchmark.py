"""Reproducible read and concurrent ASGI benchmarks. No receiver or disk archive."""

import argparse
import asyncio
import json
import queue
import time
from pathlib import Path

import apsw
import httpx

from sky import api, indexes

parser = argparse.ArgumentParser()
parser.add_argument(
    "--sessions", type=int, choices=[10000, 200000, 1000000], default=10000
)
args = parser.parse_args()
db = apsw.Connection(":memory:")
db.pragma("temp_store", "memory")
db.execute(Path("sky/schema.sql").read_text())
db.execute(f"""
WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<{min(args.sessions, 45000)})
INSERT INTO aircraft SELECT printf('%06x',i),1600000000,1700000000,15,'VT-'||i,'A320','Airbus A320','Sky air',0 FROM seq;
WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<{args.sessions})
INSERT INTO sessions SELECT i,printf('%06x',1+i%{min(args.sessions, 45000)}),'TST'||(i%5000),'Sky air',1600000000+60*i,1600000000+60*i+165,34550,435,101 FROM seq;
WITH RECURSIVE seq(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM seq WHERE i<35999)
INSERT INTO points SELECT 1+i%50,1600000000+i/50,12.12345+i*0.000001,79.12345,30000,400,95,100,'4221',-24.1,'adsb' FROM seq;
""")


def rows(c, v):
    return dict(zip((r[0] for r in c.get_description()), v))


result = {"sessions": args.sessions}


def timeit(label, fn):
    t = time.perf_counter()
    value = fn()
    result[label + "_ms"] = round(1000 * (time.perf_counter() - t), 2)
    return value


def query(label):
    db.row_trace = rows
    timeit(label + "_recent", lambda: api.flights(db, limit=30))
    timeit(
        label + "_old_day", lambda: api.flights(db, start=1600000100, end=1600086500)
    )
    missing = timeit(label + "_missing", lambda: api.flights(db, "nomatch"))
    summary = timeit(label + "_summary", lambda: api._summary(db, 0, 4102444800))
    db.row_trace = None
    return missing, summary


before = query("original")
indexes.install(db)
while indexes.advance(db):
    pass
after = query("derived")
assert before == after and after[1]["sessions"] == args.sessions
if args.sessions == 10000:
    pool = queue.LifoQueue()
    for i in range(8):
        conn = apsw.Connection(":memory:")
        conn.deserialize("main", db.serialize("main"))
        conn.row_trace = rows
        pool.put(conn)

    def dep():
        conn = pool.get()
        try:
            yield conn
        finally:
            pool.put(conn)

    api.app.dependency_overrides[api.connection] = dep

    async def run():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=api.app),
            base_url="http://test",
            headers={"Accept-Encoding": "gzip"},
        ) as client:
            url = "/api/v1/playback?start=1600000000&end=1600000720"

            async def replay():
                start = time.perf_counter()
                response = await client.get(url)
                response.raise_for_status()
                return round(1000 * (time.perf_counter() - start))

            result["page_ms"] = sorted([await replay() for _ in range(3)])[1]
            start = time.perf_counter()

            async def health(t):
                await asyncio.sleep(t)
                h = await client.get("/api/v1/health")
                h.raise_for_status()
                return round(1000 * (time.perf_counter() - start - t))

            out = await asyncio.gather(
                *[health(t * 0.05) for t in range(1, 18)], *[replay() for _ in range(4)]
            )
            result["concurrent_ms"] = out[-4:]
            result["max_health_delay_ms"] = max(out[:-4])

    asyncio.run(run())
print(json.dumps(result))
