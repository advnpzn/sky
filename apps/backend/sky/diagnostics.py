"""Local operational report. Never mounted by the HTTP application."""

import json
import shutil
import time

from .db import GIB, ROOT, connect


def sample(root, elapsed):
    now = int(time.time())
    f = root / "storage.json"
    try:
        history = json.loads(f.read_text()) if f.exists() else []
    except ValueError:
        history = []
    value = {
        "ts": now,
        "bytes": (root / "sky.db").stat().st_size,
        "cycle_ms": round(elapsed * 1000, 2),
    }
    if history and history[-1]["ts"] // 3600 == now // 3600:
        history.pop()
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(history[-719:] + [value]))
    tmp.replace(f)


def report(root=ROOT):
    f = root / "storage.json"
    rows = json.loads(f.read_text()) if f.exists() else []
    free = shutil.disk_usage(root).free
    daily = None
    if rows and rows[-1]["ts"] - rows[0]["ts"] >= 86400:
        daily = round(
            (rows[-1]["bytes"] - rows[0]["bytes"])
            * 86400
            / (rows[-1]["ts"] - rows[0]["ts"])
        )
    db = connect(root, True)
    ts, state = db.execute("SELECT ts,state FROM status").fetchone()
    wal = root / "sky.db-wal"
    return {
        "state": state,
        "delay_seconds": max(0, int(time.time()) - ts),
        "db_bytes": (root / "sky.db").stat().st_size,
        "wal_bytes": wal.stat().st_size if wal.exists() else 0,
        "last_cycle_ms": rows[-1]["cycle_ms"] if rows else None,
        "estimated_growth_bytes_per_day": daily,
        "free_bytes": free,
        "days_to_pause_at_current_growth": round(max(0, free - 10 * GIB) / daily, 1)
        if daily and daily > 0
        else None,
        "verified_snapshots": [
            {"name": p.name, "bytes": p.stat().st_size, "ts": int(p.stat().st_mtime)}
            for p in sorted((root / "backups").glob("sky-*.db"))
        ],
        "last_30_days": rows,
    }


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
